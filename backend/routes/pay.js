const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { normalizePhone } = require('../services/geo');
const {
  createShopOrderAndPayLinks,
  renderOrderQrPngBuffer,
  confirmOrderPayment,
  dispatchWhatsAppOrderPaymentOptions,
  listOrdersForUser,
  buildUpiUri,
} = require('../services/waUpiPayService');
const {
  OFFICIAL_UPI_MOBILE,
  OFFICIAL_UPI_VPA,
  MONTHLY_PRICE_INR,
  TRIAL_PROMO_CODE,
  SERVICE_CATALOG,
  buildOfficialUpiBundle,
  generateUpiQrDataUri,
  generateUpiQrBuffer,
  listSubscriptionsForPhone,
  subscribeSeparateService,
  applyTrialPromo,
  confirmSubscriptionPayment,
} = require('../services/waSubscriptionService');
const { sendWhatsAppMessage } = require('../services/whatsapp');

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 1. List Buyer Orders & Seller Incoming Shop Orders
router.get('/orders', async (req, res) => {
  try {
    const data = await listOrdersForUser(req.query.phone || '');
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 2. Create Order + UPI QR + Direct Shop Cell Pay Options (+ optional WhatsApp push)
router.post('/order', async (req, res) => {
  try {
    const b = req.body || {};
    const order = await createShopOrderAndPayLinks(b);
    if (b.send_whatsapp && order.buyer_phone) {
      dispatchWhatsAppOrderPaymentOptions({
        buyerTo: `91${order.buyer_phone}`,
        order,
        notifySeller: true,
      }).catch(() => {});
    }
    res.status(201).json({ status: 'success', order });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 3. Generate Scannable PNG QR Code for any Order
router.get('/:orderNo/qr.png', async (req, res) => {
  try {
    const buf = await renderOrderQrPngBuffer(req.params.orderNo);
    if (!buf) return res.status(404).send('Order QR not found');
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buf);
  } catch (err) {
    res.status(500).send('QR error');
  }
});

// 4. Confirm / Mark Payment Paid or COD
router.post('/:orderNo/confirm', async (req, res) => {
  try {
    const updated = await confirmOrderPayment({
      orderNo: req.params.orderNo,
      actorPhone: req.body?.phone || '',
      utrRef: req.body?.utr_ref || '',
      mode: req.body?.mode || 'submitted',
    });
    if (!updated) return res.status(404).json({ status: 'error', error: 'Order not found' });

    // Notify Shop / Buyer over WhatsApp cleanly
    if (updated.payment_status === 'submitted' && updated.seller_whatsapp) {
      sendWhatsAppMessage(
        updated.seller_whatsapp,
        `💳 *Buyer Payment Alert (${updated.order_no})*\n📦 ${updated.item_title} — *₹${Number(updated.total_amount).toFixed(2)}*\n👤 Buyer: +91 ${updated.buyer_phone}\n🧾 UTR/Ref: *${updated.utr_ref || 'Marked Paid'}*\n\nSend \`PAID ${updated.order_no}\` or check AISOLOGY Web OS to verify & settle Khata.`
      ).catch(() => {});
    } else if (updated.payment_status === 'paid' && updated.buyer_phone) {
      sendWhatsAppMessage(
        `91${updated.buyer_phone}`,
        `✅ *Payment Confirmed by ${updated.seller_name}!*\n🧾 Order: *${updated.order_no}* — ₹${Number(updated.total_amount).toFixed(2)}\n💰 Synced to your AISOLOGY 360° Family Ledger.`
      ).catch(() => {});
    }

    res.json({ status: 'success', order: updated });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 5. Update Shop / Farmer / Driver's Custom Receiving UPI ID
router.post('/shop-upi', async (req, res) => {
  try {
    const { clean10 } = normalizePhone(req.body?.phone || '');
    const upi = String(req.body?.upi_id || '').trim();
    if (!clean10 || !upi.includes('@')) {
      return res.status(400).json({ status: 'error', error: 'Valid phone and UPI ID (e.g. name@okaxis) required' });
    }
    await Promise.all([
      pool.query(`UPDATE profiles SET upi_id = $2, updated_at = NOW() WHERE phone = $1 OR whatsapp = $1`, [clean10, upi]),
      pool.query(`UPDATE market_listings SET seller_upi = $2 WHERE seller_phone = $1 OR seller_whatsapp = $1`, [clean10, upi]),
      pool.query(`UPDATE rento_machinery SET upi_id = $2 WHERE phone = $1 OR whatsapp_number = $1`, [clean10, upi]),
    ]);
    res.json({ status: 'success', phone: clean10, upi_id: upi });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 5B. Separate ₹99/mo Service Subscriptions, AISHLEE 1-Month Trial & 9486335870 UPI QR + AutoPay
router.get('/subscriptions/catalog', (req, res) => {
  res.json({
    status: 'success',
    monthly_price_inr: MONTHLY_PRICE_INR,
    trial_promo_code: TRIAL_PROMO_CODE,
    trial_duration_days: 30,
    official_upi_mobile: OFFICIAL_UPI_MOBILE,
    official_upi_vpa: OFFICIAL_UPI_VPA,
    autopay_supported: true,
    services: Object.values(SERVICE_CATALOG),
  });
});

router.get('/subscriptions', async (req, res) => {
  try {
    const data = await listSubscriptionsForPhone(req.query.phone || '');
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/subscriptions/subscribe', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await subscribeSeparateService({
      phone: b.phone,
      serviceCode: b.service_code,
      familyId: b.family_id || null,
      memberId: b.member_id || null,
      promoCode: b.promo_code || '',
      enableAutopay: b.enable_autopay !== false,
      payerUpiId: b.payer_upi_id || '',
    });
    res.status(201).json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/subscriptions/:id/apply-promo', async (req, res) => {
  try {
    const sub = await applyTrialPromo(req.params.id, req.body?.promo_code || '', req.body?.phone || '');
    const bundle = buildOfficialUpiBundle(sub, { enableAutopay: true });
    bundle.qr_data_uri = await generateUpiQrDataUri(bundle.qr_payload);
    res.json({ status: 'success', subscription: sub, upi_payment: bundle });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/sub/:id/qr.png', async (req, res) => {
  try {
    const r = await pool.query(`SELECT * FROM public.service_subscriptions WHERE id = $1 LIMIT 1`, [req.params.id]);
    const sub = r.rows[0];
    if (!sub) return res.status(404).send('Subscription QR not found');
    const bundle = buildOfficialUpiBundle(sub, { enableAutopay: req.query.autopay !== 'false' });
    const buf = await generateUpiQrBuffer(bundle.qr_payload);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buf);
  } catch (err) {
    res.status(500).send('QR error');
  }
});

router.get('/sub/:id/upi-bundle', async (req, res) => {
  try {
    const r = await pool.query(`SELECT * FROM public.service_subscriptions WHERE id = $1 LIMIT 1`, [req.params.id]);
    const sub = r.rows[0];
    if (!sub) return res.status(404).json({ status: 'error', error: 'Subscription not found' });
    const bundle = buildOfficialUpiBundle(sub, {
      enableAutopay: req.query.autopay !== 'false',
      payerUpiId: String(req.query.payer_upi_id || ''),
    });
    bundle.qr_data_uri = await generateUpiQrDataUri(bundle.qr_payload);
    res.json({ status: 'success', subscription: sub, upi_payment: bundle });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/sub/:id/confirm', async (req, res) => {
  try {
    const out = await confirmSubscriptionPayment({
      subscriptionId: req.params.id,
      utrOrRef: req.body?.utr_or_ref || '',
      enableAutopay: req.body?.enable_autopay !== false,
      payerUpiId: req.body?.payer_upi_id || '',
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 6. Apple-Clean Mobile UPI Direct Payment Launcher & QR Bridge (`GET /api/pay/:orderNo`)
router.get('/:orderNo', async (req, res) => {
  try {
    const r = await pool.query(`SELECT * FROM public.shop_orders WHERE order_no = $1 LIMIT 1`, [req.params.orderNo]);
    const o = r.rows[0];
    if (!o) {
      return res.status(404).send('<h2 style="font-family:sans-serif;text-align:center;margin-top:40px;">Order not found</h2>');
    }
    const upiUri = o.upi_link || buildUpiUri({ upiId: o.seller_upi, shopName: o.seller_name, amount: o.total_amount, orderNo: o.order_no });
    const gpayUri = upiUri.replace(/^upi:\/\/pay/, 'tez://upi/pay');
    const phonepeUri = upiUri.replace(/^upi:\/\/pay/, 'phonepe://pay');
    const paytmUri = upiUri.replace(/^upi:\/\/pay/, 'paytmmp://pay');
    const amt = Number(o.total_amount || 0).toFixed(2);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Pay ${escHtml(o.seller_name)} • ₹${amt} | AISOLOGY Direct</title>
  <style>
    body{margin:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;padding:18px;}
    .card{max-width:440px;margin:0 auto;background:#fff;border-radius:20px;padding:22px;box-shadow:0 12px 30px rgba(15,23,42,.08);border:1px solid #e2e8f0;}
    .pill{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:#dcfce7;color:#166534;}
    .amt{font-size:34px;font-weight:800;margin:10px 0 4px;color:#0f172a;}
    .meta{font-size:13px;color:#475569;line-height:1.5;}
    .qr{display:block;width:220px;height:220px;margin:14px auto;border-radius:14px;border:1px solid #cbd5e1;padding:6px;background:#fff;}
    .box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:12px;margin:12px 0;font-size:13px;}
    .btn{display:block;width:100%;box-sizing:border-box;text-align:center;text-decoration:none;border:0;border-radius:12px;padding:12px 14px;font-weight:700;font-size:14px;cursor:pointer;margin-top:8px;}
    .btn-primary{background:#16a34a;color:#fff;}
    .btn-app{background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;}
    .row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:8px;}
    input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1;font-size:14px;margin-top:8px;}
  </style>
</head>
<body>
  <div class="card">
    <span class="pill">⚡ AISOLOGY Direct Shop Pay • 0% Fee</span>
    <div class="amt">₹${amt}</div>
    <div class="meta">
      <strong>Order:</strong> ${escHtml(o.order_no)}<br/>
      <strong>Item:</strong> ${escHtml(o.item_title)} × ${escHtml(o.qty)}<br/>
      <strong>Pay To Shop:</strong> ${escHtml(o.seller_name)}<br/>
      <strong>Status:</strong> <span id="stText">${escHtml(o.payment_status).toUpperCase()}</span>
    </div>

    <img class="qr" src="/api/pay/${encodeURIComponent(o.order_no)}/qr.png" alt="Shop UPI QR Code" />

    <div class="box">
      <div><strong>📱 Shop Cell (GPay / PhonePe / Paytm):</strong><br/>
        <span style="font-size:16px;font-weight:800;">+91 ${escHtml(o.seller_phone)}</span>
        <button onclick="navigator.clipboard?.writeText('${escHtml(o.seller_phone)}');alert('Copied Shop Cell: ${escHtml(o.seller_phone)}')" style="margin-left:6px;padding:3px 8px;border-radius:8px;border:1px solid #cbd5e1;cursor:pointer;">Copy</button>
        <a href="tel:+91${escHtml(o.seller_phone)}" style="margin-left:4px;font-weight:700;color:#2563eb;text-decoration:none;">Call</a>
      </div>
      <div style="margin-top:8px;"><strong>🆔 Shop UPI VPA:</strong> <code>${escHtml(o.seller_upi)}</code>
        <button onclick="navigator.clipboard?.writeText('${escHtml(o.seller_upi)}');alert('Copied UPI: ${escHtml(o.seller_upi)}')" style="margin-left:6px;padding:3px 8px;border-radius:8px;border:1px solid #cbd5e1;cursor:pointer;">Copy</button>
      </div>
    </div>

    <a class="btn btn-primary" href="${escHtml(upiUri)}">💳 Pay ₹${amt} in Default UPI App</a>
    <div class="row">
      <a class="btn btn-app" style="margin:0;padding:10px 6px;" href="${escHtml(gpayUri)}">GPay</a>
      <a class="btn btn-app" style="margin:0;padding:10px 6px;" href="${escHtml(phonepeUri)}">PhonePe</a>
      <a class="btn btn-app" style="margin:0;padding:10px 6px;" href="${escHtml(paytmUri)}">Paytm</a>
    </div>

    <div class="box" style="margin-top:14px;">
      <strong>Already Paid? Submit UTR / Ref No:</strong>
      <input id="utrInp" placeholder="Enter 12-digit UPI UTR (optional)" value="${escHtml(o.utr_ref || '')}" />
      <button class="btn btn-primary" style="background:#0f172a;" onclick="confirmPay('submitted')">✅ Notify Shop I Paid</button>
      <button class="btn btn-app" onclick="confirmPay('cod')">💵 Choose Cash on Delivery</button>
    </div>
  </div>
  <script>
    async function confirmPay(mode) {
      const utr = document.getElementById('utrInp').value.trim();
      const res = await fetch('/api/pay/${encodeURIComponent(o.order_no)}/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, utr_ref: utr, phone: '${escHtml(o.buyer_phone)}' })
      });
      const j = await res.json();
      if (j.status === 'success') {
        document.getElementById('stText').textContent = j.order.payment_status.toUpperCase();
        alert('Updated! Shop notified on WhatsApp.');
      }
    }
  </script>
</body>
</html>`);
  } catch (err) {
    res.status(500).send('Unable to load payment page');
  }
});

module.exports = router;
