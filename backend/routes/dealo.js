const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { createShopOrderAndPayLinks, dispatchWhatsAppOrderPaymentOptions, listOrdersForUser } = require('../services/waUpiPayService');

// 1. Get Listings
router.get('/listings', async (req, res) => {
  const { pincode, category, limit = 50 } = req.query;
  try {
    let query = `SELECT * FROM market_listings WHERE 1=1`;
    const params = [];
    if (pincode) { params.push(pincode); query += ` AND pincode = $${params.length}`; }
    if (category) { params.push(category); query += ` AND category = $${params.length}`; }
    query += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);
    
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Create Listing
router.post('/listings', async (req, res) => {
  const {
    seller_name, seller_phone, seller_whatsapp, seller_upi,
    title, category, price, unit, quantity, description,
    image_url, pincode, district, location_name, latitude, longitude
  } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO market_listings (
        seller_name, seller_phone, seller_whatsapp, seller_upi,
        title, category, price, unit, quantity, description,
        image_url, pincode, district, location_name, latitude, longitude
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING *`,
      [
        seller_name, seller_phone, seller_whatsapp, seller_upi,
        title, category, price, unit, quantity, description,
        image_url, pincode, district, location_name, latitude, longitude
      ]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Update Listing Fields / Status (e.g., mark as sold)
router.patch('/listings/:id', async (req, res) => {
  const { status, title, price, quantity, description } = req.body || {};
  try {
    const updates = ['updated_at = NOW()'];
    const params = [];
    if (status !== undefined) { params.push(status); updates.push(`status = $${params.length}`); }
    if (title !== undefined) { params.push(title); updates.push(`title = $${params.length}`); }
    if (price !== undefined) { params.push(Number(price)); updates.push(`price = $${params.length}`); }
    if (quantity !== undefined) { params.push(Number(quantity)); updates.push(`quantity = $${params.length}`); }
    if (description !== undefined) { params.push(description); updates.push(`description = $${params.length}`); }
    params.push(req.params.id);

    const result = await pool.query(
      `UPDATE market_listings SET ${updates.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3b. Delete Listing
router.delete('/listings/:id', async (req, res) => {
  try {
    const result = await pool.query(`DELETE FROM market_listings WHERE id = $1 RETURNING id`, [req.params.id]);
    res.json({ status: 'success', deleted: result.rowCount > 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. List Orders for Buyer / Seller (from public.shop_orders)
router.get('/orders', async (req, res) => {
  const cleanPhone = String(req.query.phone || '').replace(/\D/g, '').slice(-10);
  if (!cleanPhone) return res.json({ status: 'success', orders: [] });
  try {
    const data = await listOrdersForUser(cleanPhone);
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 4. Order a Product / Local Service with Shop Cell + UPI QR Pay Options
router.post('/order', async (req, res) => {
  const { listing_id, buyer_phone, buyer_name, qty = 1, send_whatsapp = true } = req.body || {};
  try {
    let item = null;
    if (listing_id) {
      const lr = await pool.query(`SELECT * FROM market_listings WHERE id = $1 LIMIT 1`, [listing_id]);
      item = lr.rows[0];
    }
    if (!item) return res.status(404).json({ status: 'error', error: 'Listing not found' });

    const order = await createShopOrderAndPayLinks({
      order_type: 'product',
      item_id: item.id,
      item_title: item.title,
      qty: Math.max(1, Number(qty) || 1),
      unit_price: Number(item.price || 0),
      buyer_phone,
      buyer_name,
      seller_phone: item.seller_whatsapp || item.seller_phone,
      seller_name: item.seller_name,
      seller_upi: item.seller_upi,
      notes: item.location_name || item.pincode || '',
    });

    if (send_whatsapp && order.buyer_phone) {
      dispatchWhatsAppOrderPaymentOptions({ buyerTo: `91${order.buyer_phone}`, order, notifySeller: true }).catch(() => {});
    }
    res.status(201).json({ status: 'success', order });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

module.exports = router;
