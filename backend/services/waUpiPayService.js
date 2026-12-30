const QRCode = require('qrcode');
const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { recordLedgerEntry } = require('./autoBotEngine');
const {
  sendWhatsAppMessage,
  sendInteractiveButtons,
  sendCtaUrlButton,
  sendOrderDetailsPayment,
} = require('./whatsapp');

const PUBLIC_API_BASE = (process.env.PUBLIC_API_BASE || 'https://api.aisology.win').replace(/\/+$/, '');

function buildUpiUri({ upiId, shopName, amount, orderNo, note } = {}) {
  const cleanUpi = String(upiId || '').trim();
  const cleanName = String(shopName || 'AISOLOGY Shop').trim().slice(0, 60);
  const amt = Math.max(0, Number(amount) || 0).toFixed(2);
  const tn = String(note || orderNo || 'AISOLOGY Order').trim().slice(0, 60);
  return `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(cleanName)}&am=${amt}&cu=INR&tn=${encodeURIComponent(tn)}`;
}

/**
 * Resolves the actual shop / farmer / driver's UPI VPA & cell number across DealO, RentO, Drivers & Profiles.
 */
async function resolveShopPaymentDetails({ sellerPhone, sellerName, explicitUpi } = {}) {
  const { clean10 } = normalizePhone(sellerPhone || '');
  let upi = String(explicitUpi || '').trim();
  let name = String(sellerName || '').trim();
  let waNumber = clean10 ? `91${clean10}` : '';

  if (clean10) {
    const [bizRes, profRes, dealRes, rentoRes, drvRes] = await Promise.all([
      pool.query(`SELECT shop_name, upi_id, owner_phone FROM public.business_profiles WHERE owner_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(`SELECT full_name, upi_id, whatsapp FROM profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(`SELECT seller_name, seller_upi, seller_whatsapp FROM market_listings WHERE (seller_phone = $1 OR seller_whatsapp = $1) AND seller_upi IS NOT NULL AND seller_upi <> '' ORDER BY created_at DESC LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(`SELECT operator_name, upi_id, whatsapp_number FROM rento_machinery WHERE phone = $1 OR whatsapp_number = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(`SELECT name, upi_id FROM drivers WHERE phone_number LIKE $1 LIMIT 1`, [`%${clean10}%`]).catch(() => ({ rows: [] })),
    ]);

    const biz = bizRes.rows[0];
    const prof = profRes.rows[0];
    const deal = dealRes.rows[0];
    const rento = rentoRes.rows[0];
    const drv = drvRes.rows[0];

    if (!upi) upi = biz?.upi_id || deal?.seller_upi || prof?.upi_id || rento?.upi_id || drv?.upi_id || '';
    if (!name) name = biz?.shop_name || deal?.seller_name || prof?.full_name || rento?.operator_name || drv?.name || 'Local Shop';
    if (deal?.seller_whatsapp || prof?.whatsapp || rento?.whatsapp_number) {
      const rawWa = deal?.seller_whatsapp || prof?.whatsapp || rento?.whatsapp_number;
      const d = normalizePhone(rawWa).clean10;
      if (d) waNumber = `91${d}`;
    }
  }

  const hasVerifiedUpi = Boolean(upi && upi.includes('@'));
  const resolvedUpi = hasVerifiedUpi ? upi : clean10 ? `${clean10}@upi` : '6381029380@upi';

  return {
    seller_phone: clean10 || '6381029380',
    seller_whatsapp: waNumber || `91${clean10 || '6381029380'}`,
    seller_name: name || 'AISOLOGY Partner Shop',
    seller_upi: resolvedUpi,
    has_verified_upi: hasVerifiedUpi,
  };
}

/**
 * Generates an Order ID, stores it in `shop_orders`, and constructs shop-specific UPI QR + Mobile Pay Bridge URLs.
 */
async function createShopOrderAndPayLinks({
  order_type = 'product',
  item_id = null,
  item_title,
  qty = 1,
  unit_price = 0,
  gst_pct = 0,
  buyer_phone,
  buyer_name = '',
  seller_phone,
  seller_name = '',
  seller_upi = '',
  notes = '',
} = {}) {
  const { clean10: buyer10 } = normalizePhone(buyer_phone || '');
  if (!buyer10) throw new Error('Valid 10-digit buyer phone is required');

  const cleanQty = Math.max(1, Number(qty) || 1);
  const cleanUnit = Math.max(0, Number(unit_price) || 0);
  const cleanGst = Math.max(0, Math.min(28, Number(gst_pct) || 0));
  const totalAmount = Math.round(cleanQty * cleanUnit * (1 + cleanGst / 100) * 100) / 100;

  const shop = await resolveShopPaymentDetails({
    sellerPhone: seller_phone || buyer10,
    sellerName: seller_name,
    explicitUpi: seller_upi,
  });

  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const orderNo = `ORD-${stamp}-${Math.floor(1000 + Math.random() * 8999)}`;
  const upiLink = buildUpiUri({
    upiId: shop.seller_upi,
    shopName: shop.seller_name,
    amount: totalAmount,
    orderNo,
    note: `${cleanQty}x ${item_title}`.slice(0, 45),
  });
  const qrUrl = `${PUBLIC_API_BASE}/api/pay/${encodeURIComponent(orderNo)}/qr.png`;
  const payPageUrl = `${PUBLIC_API_BASE}/api/pay/${encodeURIComponent(orderNo)}`;

  const ins = await pool.query(
    `INSERT INTO public.shop_orders (
       order_no, order_type, buyer_phone, buyer_name, seller_phone, seller_whatsapp,
       seller_name, seller_upi, has_verified_upi, item_id, item_title, qty, unit_price,
       gst_pct, total_amount, upi_link, qr_url, pay_page_url, payment_method, payment_status, notes
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'pending','pending',$19)
     RETURNING *`,
    [
      orderNo,
      ['product', 'service', 'rento', 'ride', 'invoice'].includes(order_type) ? order_type : 'product',
      buyer10,
      buyer_name || null,
      shop.seller_phone,
      shop.seller_whatsapp,
      shop.seller_name,
      shop.seller_upi,
      shop.has_verified_upi,
      item_id ? String(item_id) : null,
      String(item_title || 'AISOLOGY Item').slice(0, 120),
      cleanQty,
      cleanUnit,
      cleanGst,
      totalAmount,
      upiLink,
      qrUrl,
      payPageUrl,
      notes ? String(notes).slice(0, 240) : null,
    ]
  );

  await pool.query(
    `UPDATE public.business_profiles SET total_orders = COALESCE(total_orders, 0) + 1, updated_at = NOW() WHERE owner_phone = $1`,
    [shop.seller_phone]
  ).catch(() => {});

  return ins.rows[0];
}

async function renderOrderQrPngBuffer(orderNo) {
  const res = await pool.query(`SELECT * FROM public.shop_orders WHERE order_no = $1 LIMIT 1`, [orderNo]);
  const order = res.rows[0];
  if (!order) return null;
  const uri = order.upi_link || buildUpiUri({
    upiId: order.seller_upi,
    shopName: order.seller_name,
    amount: order.total_amount,
    orderNo: order.order_no,
  });
  return QRCode.toBuffer(uri, {
    type: 'png',
    width: 420,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
}

/**
 * Facilitates full WhatsApp Shop Direct Payment:
 * 1) Shop Scannable UPI QR Code PNG image right inside WhatsApp
 * 2) Optional Meta native WhatsApp Payments (`order_details`) if WABA pay is configured
 * 3) 1-Tap Pay CTA Link (GPay / PhonePe / Paytm Intent + Shop Cell Number Copy)
 * 4) Interactive Buttons (Paid / COD / Orders) + Instant Seller Notification
 */
async function dispatchWhatsAppOrderPaymentOptions({ buyerTo, order, notifySeller = true } = {}) {
  if (!order || !buyerTo) return { success: false };

  const upiModeNote = order.has_verified_upi
    ? `🆔 *Shop UPI ID:* \`${order.seller_upi}\``
    : `🆔 *UPI Fallback:* \`${order.seller_upi}\`\n💡 _Or Pay Directly by Shop Mobile Number (+91 ${order.seller_phone}) on GPay / PhonePe / Paytm!_`;

  const qrCaption =
    `🛒 *Order Confirmed: ${order.order_no}*\n` +
    `📦 *Item:* ${order.item_title} × ${order.qty}\n` +
    `💰 *Total Payable:* *₹${Number(order.total_amount).toFixed(2)}*\n\n` +
    `🏪 *Shop / Provider:* ${order.seller_name}\n` +
    `📱 *Shop Cell (GPay / PhonePe / Call):* +91 ${order.seller_phone}\n` +
    `${upiModeNote}\n\n` +
    `📷 *Scan this QR Code directly with GPay, PhonePe, Paytm or BHIM (0% AISOLOGY fee)!*`;

  // 1. Send live Shop UPI QR Image inside WhatsApp chat
  const qrRes = await sendWhatsAppMessage(buyerTo, qrCaption, {
    mediaKind: 'image',
    mediaUrl: order.qr_url,
  }).catch(() => ({ success: false }));

  // 2. If Meta WABA native UPI Payments (`order_details`) is configured, also trigger native in-app Pay button
  await sendOrderDetailsPayment(buyerTo, {
    referenceId: order.order_no,
    itemTitle: order.item_title,
    qty: order.qty,
    amountInr: order.total_amount,
    bodyText: `💳 Official WhatsApp Pay for *${order.item_title}* (${order.seller_name})`,
    footerText: `Shop Cell: +91 ${order.seller_phone}`,
  }).catch(() => {});

  // 3. Send 1-Tap Pay Bridge CTA (opens GPay/PhonePe/Paytm app intent + Shop Cell copy on mobile)
  const ctaRes = await sendCtaUrlButton(
    buyerTo,
    `💳 *Choose Any UPI App or Pay to Shop Cell (+91 ${order.seller_phone})*\nTap *Pay ₹${Number(order.total_amount)} ↗* below to open GPay / PhonePe / Paytm with amount pre-filled for *${order.seller_name}*!`,
    {
      displayText: `💳 Pay ₹${Math.round(Number(order.total_amount))} ↗`,
      url: order.pay_page_url,
      headerText: `${order.seller_name} • Direct Pay`,
      footerText: `Order ${order.order_no} • Zero Gateway Fee`,
    }
  ).catch(() => ({ success: false }));

  // 4. Interactive Confirmation / COD Buttons
  const btnRes = await sendInteractiveButtons(
    buyerTo,
    `Already transferred to *+91 ${order.seller_phone}* or want Cash on Delivery? Tap below:`,
    [
      { id: `pay_done_${order.order_no}`, title: '✅ Paid (Send UTR)' },
      { id: `pay_cod_${order.order_no}`, title: '💵 Cash on Delivery' },
      { id: 'pay_myorders', title: '📦 My Orders' },
    ]
  ).catch(() => ({ success: false }));

  // 5. Alert the Shop / Service Provider on their WhatsApp Cell
  if (notifySeller && order.seller_whatsapp) {
    const cleanBuyer10 = normalizePhone(buyerTo).clean10;
    if (order.seller_phone !== cleanBuyer10 || process.env.ALLOW_SELF_SELLER_PING === 'true') {
      const sellerMsg =
        `🔔 *New AISOLOGY Order Received!*\n\n` +
        `🧾 *Order:* ${order.order_no}\n` +
        `📦 *Item:* ${order.item_title} × ${order.qty}\n` +
        `💰 *Amount:* *₹${Number(order.total_amount).toFixed(2)}*\n` +
        `👤 *Buyer:* ${order.buyer_name || 'Customer'} (+91 ${order.buyer_phone})\n` +
        `💳 *Your Receiving Cell / UPI:* +91 ${order.seller_phone} / \`${order.seller_upi}\`\n\n` +
        (!order.has_verified_upi ? `💡 _Tip: Send \`SET UPI yourid@okaxis\` once to embed your custom VPA QR!_\n\n` : '') +
        `Tap below once payment is received:`;
      await sendInteractiveButtons(order.seller_whatsapp, sellerMsg, [
        { id: `shop_paid_${order.order_no}`, title: '✅ Confirm Paid' },
        { id: 'pay_myorders', title: '📦 Shop Orders' },
      ]).catch(() => {});
    }
  }

  return {
    success: Boolean(qrRes?.success || ctaRes?.success || btnRes?.success),
    qr_sent: Boolean(qrRes?.success),
    cta_sent: Boolean(ctaRes?.success),
  };
}

async function confirmOrderPayment({ orderNo, actorPhone = '', utrRef = '', mode = 'submitted' } = {}) {
  const existing = await pool.query(`SELECT * FROM public.shop_orders WHERE order_no = $1 LIMIT 1`, [orderNo]);
  const order = existing.rows[0];
  if (!order) return null;

  const { clean10: actor10 } = normalizePhone(actorPhone || '');
  const isSellerOrVerified = actor10 && actor10 === order.seller_phone;
  let newStatus = 'submitted';
  let newMethod = order.payment_method;

  if (mode === 'cod') {
    newStatus = 'cod';
    newMethod = 'cod';
  } else if (mode === 'paid' || isSellerOrVerified) {
    newStatus = 'paid';
    newMethod = utrRef ? 'upi_qr' : 'upi_cell';
  } else {
    newStatus = 'submitted';
    newMethod = 'upi_qr';
  }

  const upd = await pool.query(
    `UPDATE public.shop_orders
     SET payment_status = $2,
         payment_method = $3,
         utr_ref = COALESCE(NULLIF($4, ''), utr_ref),
         updated_at = NOW()
     WHERE order_no = $1
     RETURNING *`,
    [orderNo, newStatus, newMethod, String(utrRef || '').trim()]
  );
  const updated = upd.rows[0];

  // Auto-sync confirmed payments into Buyer Family Expense & Seller Business Khata!
  if (newStatus === 'paid' && order.payment_status !== 'paid' && Number(order.total_amount) > 0) {
    await Promise.all([
      recordLedgerEntry({
        phone: order.buyer_phone,
        hub_scope: 'family',
        entry_type: 'expense',
        category: order.item_title.slice(0, 40),
        party_name: order.seller_name,
        amount: Number(order.total_amount),
        note: `${order.order_no}${utrRef ? ` UTR:${utrRef}` : ''}`,
      }).catch(() => {}),
      order.seller_phone && order.seller_phone !== order.buyer_phone
        ? recordLedgerEntry({
            phone: order.seller_phone,
            hub_scope: 'entrepreneur',
            entry_type: 'income',
            category: order.item_title.slice(0, 40),
            party_name: order.buyer_name || order.buyer_phone,
            amount: Number(order.total_amount),
            note: `${order.order_no}${utrRef ? ` UTR:${utrRef}` : ''}`,
          }).catch(() => {})
        : Promise.resolve(),
    ]);
  }

  return updated;
}

async function listOrdersForUser(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return { bought: [], shop_received: [] };
  const [bRes, sRes] = await Promise.all([
    pool.query(`SELECT * FROM public.shop_orders WHERE buyer_phone = $1 ORDER BY created_at DESC LIMIT 10`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT * FROM public.shop_orders WHERE seller_phone = $1 ORDER BY created_at DESC LIMIT 10`, [clean10]).catch(() => ({ rows: [] })),
  ]);
  return { bought: bRes.rows || [], shop_received: sRes.rows || [] };
}

async function findOrderableCatalogForUser({ pincode, district, query = '' } = {}) {
  const term = String(query || '').trim().toLowerCase();
  const [dealRes, rentoRes] = await Promise.all([
    pool.query(
      `SELECT id, 'product'::text AS order_type, title, price, unit, seller_name, seller_phone, seller_whatsapp, seller_upi, pincode, district, location_name
       FROM market_listings
       WHERE status = 'active'
         AND ($1 = '' OR LOWER(title) LIKE $2 OR LOWER(COALESCE(category,'')) LIKE $2)
       ORDER BY (pincode = $3) DESC, (LOWER(COALESCE(district,'')) = LOWER($4)) DESC, created_at DESC
       LIMIT 6`,
      [term, `%${term}%`, pincode || '', district || '']
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT id, 'rento'::text AS order_type, name AS title, rate AS price, unit, operator_name AS seller_name, phone AS seller_phone, whatsapp_number AS seller_whatsapp, upi_id AS seller_upi, pincode, district, specifications AS location_name
       FROM rento_machinery
       WHERE ($1 = '' OR LOWER(name) LIKE $2 OR LOWER(COALESCE(tamil_name,'')) LIKE $2 OR LOWER(category) LIKE $2)
       ORDER BY (pincode = $3) DESC, created_at DESC
       LIMIT 4`,
      [term, `%${term}%`, pincode || '']
    ).catch(() => ({ rows: [] })),
  ]);
  return [...(dealRes.rows || []), ...(rentoRes.rows || [])];
}

module.exports = {
  PUBLIC_API_BASE,
  buildUpiUri,
  resolveShopPaymentDetails,
  createShopOrderAndPayLinks,
  renderOrderQrPngBuffer,
  dispatchWhatsAppOrderPaymentOptions,
  confirmOrderPayment,
  listOrdersForUser,
  findOrderableCatalogForUser,
};
