const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { sendWhatsAppMessage } = require('../services/whatsapp');
const { createShopOrderAndPayLinks, dispatchWhatsAppOrderPaymentOptions } = require('../services/waUpiPayService');

let rentoColsReady = false;

async function ensureRentoColumns() {
  if (rentoColsReady) return;
  await pool.query(`ALTER TABLE rento_bookings ADD COLUMN IF NOT EXISTS booking_code TEXT`).catch(() => {});
  await pool.query(`ALTER TABLE rento_bookings ADD COLUMN IF NOT EXISTS machine_name TEXT`).catch(() => {});
  await pool.query(`ALTER TABLE rento_bookings ADD COLUMN IF NOT EXISTS total_fare NUMERIC DEFAULT 0`).catch(() => {});
  await pool.query(`ALTER TABLE rento_bookings ADD COLUMN IF NOT EXISTS booking_otp TEXT`).catch(() => {});
  await pool.query(`ALTER TABLE rento_bookings ADD COLUMN IF NOT EXISTS rating INTEGER`).catch(() => {});
  await pool.query(`ALTER TABLE rento_bookings ADD COLUMN IF NOT EXISTS payment_mode TEXT DEFAULT 'UPI'`).catch(() => {});
  rentoColsReady = true;
}

// 1. Get Machinery Fleet
router.get('/machinery', async (req, res) => {
  try {
    const category = String(req.query.category || '').trim();
    const params = [];
    let sql = `SELECT * FROM rento_machinery`;
    if (category && category !== 'all') {
      params.push(category);
      sql += ` WHERE category = $1`;
    }
    sql += ` ORDER BY created_at DESC`;
    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Get User's RentO Bookings
router.get('/bookings', async (req, res) => {
  const cleanPhone = String(req.query.phone || '').replace(/\D/g, '').slice(-10);
  if (!cleanPhone) return res.json([]);
  try {
    await ensureRentoColumns();
    const { rows } = await pool.query(
      `SELECT rb.*, rm.name AS fleet_name, rm.operator_name, rm.phone AS operator_phone, rm.whatsapp_number AS operator_whatsapp
       FROM rento_bookings rb
       LEFT JOIN rento_machinery rm ON rb.machinery_id = rm.id
       WHERE RIGHT(REGEXP_REPLACE(COALESCE(rb.customer_phone, ''), '\\D', '', 'g'), 10) = $1
       ORDER BY rb.created_at DESC LIMIT 30`,
      [cleanPhone]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Book Machinery (supports both DB UUIDs and catalog slug IDs + UPI Order)
router.post('/bookings', async (req, res) => {
  const {
    machinery_id,
    customer_name,
    customer_phone,
    booking_location,
    booking_date,
    booking_code,
    vehicle_type,
    quantity = 1,
    unit = 'per_hour',
    total_fare = 0,
    payment_mode = 'UPI',
  } = req.body || {};

  try {
    await ensureRentoColumns();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(machinery_id || ''));
    let machine = null;
    if (isUuid) {
      const machRes = await pool.query(`SELECT * FROM rento_machinery WHERE id = $1 LIMIT 1`, [machinery_id]);
      machine = machRes.rows[0] || null;
    } else if (vehicle_type || machinery_id) {
      const machRes = await pool.query(
        `SELECT * FROM rento_machinery WHERE LOWER(name) LIKE $1 LIMIT 1`,
        [`%${String(vehicle_type || machinery_id).split('(')[0].trim().toLowerCase()}%`]
      ).catch(() => ({ rows: [] }));
      machine = machRes.rows[0] || null;
    }

    const cleanPhone = String(customer_phone || '').replace(/\D/g, '').slice(-10);
    const code = booking_code || `RENTO-${Date.now().toString(36).slice(-5).toUpperCase()}`;
    const otp = Math.floor(1000 + Math.random() * 9000).toString();
    const resolvedTitle = machine?.name || vehicle_type || 'RentO Machinery';
    const resolvedRate = Number(total_fare || 0) > 0 ? Number(total_fare) : Number(machine?.rate || 0) * Math.max(1, Number(quantity) || 1);
    const dateVal = booking_date ? String(booking_date).slice(0, 10) : new Date().toISOString().slice(0, 10);

    const result = await pool.query(
      `INSERT INTO rento_bookings
         (machinery_id, customer_name, customer_phone, booking_location, booking_date, status, booking_code, machine_name, total_fare, booking_otp, payment_mode)
       VALUES ($1, $2, $3, $4, $5, 'searching', $6, $7, $8, $9, $10) RETURNING *`,
      [
        machine?.id || null,
        customer_name || 'AISOLOGY Customer',
        cleanPhone || customer_phone || '',
        booking_location || 'Tamil Nadu',
        dateVal,
        code,
        resolvedTitle,
        resolvedRate,
        otp,
        payment_mode,
      ]
    );
    const booking = result.rows[0];

    let order = null;
    if (resolvedRate > 0) {
      order = await createShopOrderAndPayLinks({
        order_type: 'rento',
        item_id: machine?.id || booking.id,
        item_title: `${resolvedTitle} (${unit})`,
        qty: 1,
        unit_price: resolvedRate,
        buyer_phone: cleanPhone || machine?.whatsapp_number || '6381029380',
        buyer_name: customer_name || 'AISOLOGY Customer',
        seller_phone: machine?.whatsapp_number || machine?.phone || '6381029380',
        seller_name: machine?.operator_name || 'AISOLOGY RentO Dispatch',
        seller_upi: machine?.upi_id || undefined,
        notes: `${booking_location || ''} • ${dateVal}`,
      }).catch(() => null);
    }

    const messageText = `🚜 *New RentO Booking (${code})*\n\n` +
      `*Machine:* ${resolvedTitle}\n` +
      `*Estimated Fare:* ₹${resolvedRate} (${quantity} × ${unit})\n` +
      `*Customer:* ${customer_name || 'N/A'} (+91 ${cleanPhone || customer_phone || 'N/A'})\n` +
      `*Location:* ${booking_location || 'Local'}\n` +
      `*Date:* ${dateVal}\n` +
      (order ? `*Order #:* ${order.order_no} • Pay: ${order.pay_page_url}\n` : '') +
      `*Start OTP:* ${otp}`;

    const targetPhone = machine?.whatsapp_number || '916381029380';
    sendWhatsAppMessage(targetPhone, messageText).catch(() => {});
    if (order && cleanPhone) {
      dispatchWhatsAppOrderPaymentOptions({ buyerTo: `91${cleanPhone}`, order, notifySeller: false }).catch(() => {});
    }

    res.status(201).json({
      ...booking,
      code,
      otp,
      operator_name: machine?.operator_name || 'Verified TN RentO Operator',
      operator_phone: machine?.whatsapp_number || machine?.phone || '6381029380',
      operator_upi: machine?.upi_id || null,
      order,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Update Booking Status / Rate Operator
router.patch('/bookings/:id', async (req, res) => {
  const { status, rating, otp } = req.body || {};
  try {
    await ensureRentoColumns();
    if (otp !== undefined) {
      const check = await pool.query(`SELECT booking_otp FROM rento_bookings WHERE id = $1 LIMIT 1`, [req.params.id]);
      if (check.rows[0]?.booking_otp && String(otp).trim() !== String(check.rows[0].booking_otp).trim()) {
        return res.status(400).json({ error: 'Invalid Job Start OTP' });
      }
    }
    const updates = [];
    const params = [];
    if (status !== undefined) { params.push(status); updates.push(`status = $${params.length}`); }
    if (rating !== undefined) { params.push(Number(rating)); updates.push(`rating = $${params.length}`); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE rento_bookings SET ${updates.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    res.json(rows[0] || { ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;