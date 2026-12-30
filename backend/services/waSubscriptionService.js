const QRCode = require('qrcode');
const crypto = require('crypto');
const { pool } = require('../db');
const { normalizePhone } = require('./geo');

const OFFICIAL_UPI_MOBILE = process.env.OFFICIAL_UPI_MOBILE || '9486335870';
const OFFICIAL_UPI_VPA = process.env.OFFICIAL_UPI_VPA || `${OFFICIAL_UPI_MOBILE}@upi`;
const OFFICIAL_UPI_MERCHANT = process.env.OFFICIAL_UPI_MERCHANT || 'Aishlee Technology AISOLOGY';
const MONTHLY_PRICE_INR = 99;
const TRIAL_PROMO_CODE = 'AISHLEE';
const TRIAL_DAYS = 30;
const PUBLIC_API_BASE = (process.env.PUBLIC_API_BASE || 'https://api.aisology.win').replace(/\/+$/, '');

const SERVICE_CATALOG = {
  TUITION_SCHOOL: {
    code: 'TUITION_SCHOOL',
    name: 'School Tuition (300 Days × 8 Sessions: Samacheer, CBSE, International)',
    price_inr: MONTHLY_PRICE_INR,
    description: 'Classes 1–12 daily 8-hour structured tuition, Tamil & English medium, photo/voice doubt solver.',
  },
  COACHING_COMPETITIVE: {
    code: 'COACHING_COMPETITIVE',
    name: 'Competitive & College Coaching (IAS, TNPSC, NEET, JEE, NDA, College)',
    price_inr: MONTHLY_PRICE_INR,
    description: '300-day × 8-hour intensive coaching, daily current affairs, PYQs & timed mocks.',
  },
  FAMILY_PLANNER_DIET: {
    code: 'FAMILY_PLANNER_DIET',
    name: 'Family AI Planner & Tamil Diet Maintenance',
    price_inr: MONTHLY_PRICE_INR,
    description: 'Household schedules for students, parents & elders + Tamil nutrition & local farm produce sync.',
  },
  FARMER_MARKETPLACE: {
    code: 'FARMER_MARKETPLACE',
    name: 'Farmer Produce AI Listing & Pin-Code Discovery',
    price_inr: MONTHLY_PRICE_INR,
    description: 'Voice/Photo produce + rate listing per pincode with direct buyer contact display.',
  },
  SHOP_VENDOR_SUPPORT: {
    code: 'SHOP_VENDOR_SUPPORT',
    name: 'Shop Vendor Business Support & Customer Orders',
    price_inr: MONTHLY_PRICE_INR,
    description: 'Verified local shop storefront, pincode search, WhatsApp order routing & GST/UPI billing.',
  },
};

const SERVICE_ALIASES = {
  TUITION: 'TUITION_SCHOOL',
  TUITION_SCHOOL: 'TUITION_SCHOOL',
  SCHOOL: 'TUITION_SCHOOL',
  COACHING: 'COACHING_COMPETITIVE',
  COACHING_COMPETITIVE: 'COACHING_COMPETITIVE',
  NEET: 'COACHING_COMPETITIVE',
  JEE: 'COACHING_COMPETITIVE',
  TNPSC: 'COACHING_COMPETITIVE',
  IAS: 'COACHING_COMPETITIVE',
  NDA: 'COACHING_COMPETITIVE',
  DIET: 'FAMILY_PLANNER_DIET',
  PLANNER: 'FAMILY_PLANNER_DIET',
  FAMILY_PLANNER_DIET: 'FAMILY_PLANNER_DIET',
  FARMER: 'FARMER_MARKETPLACE',
  FARMER_MARKETPLACE: 'FARMER_MARKETPLACE',
  SHOP: 'SHOP_VENDOR_SUPPORT',
  VENDOR: 'SHOP_VENDOR_SUPPORT',
  SHOP_VENDOR_SUPPORT: 'SHOP_VENDOR_SUPPORT',
};

function resolveServiceCode(input = '') {
  const key = String(input || '').trim().toUpperCase();
  return SERVICE_ALIASES[key] || (SERVICE_CATALOG[key] ? key : null);
}

function formatDateDdMmYyyy(d) {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}${mm}${yyyy}`;
}

function buildOfficialUpiBundle(sub, { enableAutopay = true, payerUpiId = '' } = {}) {
  const amount = Number(sub.monthly_price_inr || MONTHLY_PRICE_INR).toFixed(2);
  const shortId = String(sub.id).slice(0, 8).toUpperCase();
  const note = `AISOLOGY ${sub.service_code} Sub ${shortId}`;
  const trRef = `SUPRO${shortId}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const upiPayLink =
    `upi://pay?pa=${encodeURIComponent(OFFICIAL_UPI_VPA)}` +
    `&pn=${encodeURIComponent(OFFICIAL_UPI_MERCHANT)}` +
    `&am=${amount}&cu=INR&tn=${encodeURIComponent(note)}&tr=${encodeURIComponent(trRef)}`;

  const now = new Date();
  const end = new Date(now.getTime() + 365 * 3 * 24 * 3600 * 1000);
  const mandateRef = `MND-${shortId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const autopayLink =
    `upi://mandate?pa=${encodeURIComponent(OFFICIAL_UPI_VPA)}` +
    `&pn=${encodeURIComponent(OFFICIAL_UPI_MERCHANT)}` +
    `&am=${amount}&cu=INR&recur=MONTHLY&recurtype=ON` +
    `&validitystart=${formatDateDdMmYyyy(now)}&validityend=${formatDateDdMmYyyy(end)}` +
    `&tn=${encodeURIComponent(note + ' AutoPay')}&tr=${encodeURIComponent(mandateRef)}`;

  const qrPayload = enableAutopay ? autopayLink : upiPayLink;
  return {
    subscription_id: sub.id,
    service_code: sub.service_code,
    amount_inr: Number(sub.monthly_price_inr || MONTHLY_PRICE_INR),
    official_upi_mobile: OFFICIAL_UPI_MOBILE,
    official_upi_vpa: OFFICIAL_UPI_VPA,
    upi_pay_link: upiPayLink,
    autopay_enabled_requested: Boolean(enableAutopay),
    autopay_mandate_link: autopayLink,
    autopay_mandate_ref: mandateRef,
    payer_upi_id: payerUpiId || sub.autopay_upi_id || '',
    qr_payload: qrPayload,
    qr_url: `${PUBLIC_API_BASE}/api/pay/sub/${encodeURIComponent(sub.id)}/qr.png`,
  };
}

async function generateUpiQrDataUri(payload) {
  return QRCode.toDataURL(payload, { width: 320, margin: 2 });
}

async function generateUpiQrBuffer(payload) {
  return QRCode.toBuffer(payload, { width: 360, margin: 2 });
}

async function listSubscriptionsForPhone(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return { subscriptions: [], payments: [] };

  const [subRes, payRes] = await Promise.all([
    pool.query(
      `SELECT * FROM public.service_subscriptions WHERE phone = $1 ORDER BY created_at DESC`,
      [clean10]
    ),
    pool.query(
      `SELECT * FROM public.subscription_payments WHERE phone = $1 ORDER BY created_at DESC LIMIT 20`,
      [clean10]
    ),
  ]);
  return {
    phone: clean10,
    monthly_price_inr: MONTHLY_PRICE_INR,
    trial_promo_code: TRIAL_PROMO_CODE,
    official_upi_mobile: OFFICIAL_UPI_MOBILE,
    official_upi_vpa: OFFICIAL_UPI_VPA,
    subscriptions: subRes.rows || [],
    payments: payRes.rows || [],
  };
}

async function applyTrialPromo(subId, promoCode, rawPhone = '') {
  const code = String(promoCode || '').trim().toUpperCase();
  if (code !== TRIAL_PROMO_CODE) {
    throw new Error(`Invalid promo code '${promoCode}'. Use ${TRIAL_PROMO_CODE} for 1-month free trial.`);
  }

  const subRes = await pool.query(`SELECT * FROM public.service_subscriptions WHERE id = $1 LIMIT 1`, [subId]);
  const sub = subRes.rows[0];
  if (!sub) throw new Error('Subscription not found');
  if (rawPhone) {
    const { clean10 } = normalizePhone(rawPhone);
    if (clean10 && sub.phone !== clean10) throw new Error('Subscription belongs to another account');
  }

  const priorRes = await pool.query(
    `SELECT id FROM public.service_subscriptions
     WHERE phone = $1 AND service_code = $2 AND promo_code_used = $3 AND id <> $4 LIMIT 1`,
    [sub.phone, sub.service_code, TRIAL_PROMO_CODE, sub.id]
  );
  if (priorRes.rows.length > 0) {
    throw new Error(`Promo ${TRIAL_PROMO_CODE} was already used by ${sub.phone} for ${sub.service_code}.`);
  }

  if (sub.promo_code_used === TRIAL_PROMO_CODE) return sub;

  const upd = await pool.query(
    `UPDATE public.service_subscriptions
     SET status = 'trial_active',
         promo_code_used = $2,
         trial_started_at = NOW(),
         trial_ends_at = NOW() + INTERVAL '30 days',
         current_period_start = NOW(),
         current_period_end = NOW() + INTERVAL '30 days',
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [sub.id, TRIAL_PROMO_CODE]
  );

  await pool.query(
    `INSERT INTO public.subscription_payments (subscription_id, phone, amount_inr, payment_mode, official_upi_target, utr_or_ref, status)
     VALUES ($1, $2, 0, 'PROMO_AISHLEE', $3, $4, 'success')`,
    [sub.id, sub.phone, OFFICIAL_UPI_MOBILE, `TRIAL-${TRIAL_PROMO_CODE}-${String(sub.id).slice(0, 8).toUpperCase()}`]
  );

  return upd.rows[0];
}

async function subscribeSeparateService({
  phone,
  serviceCode,
  familyId = null,
  memberId = null,
  promoCode = '',
  enableAutopay = true,
  payerUpiId = '',
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone number is required');

  const resolvedCode = resolveServiceCode(serviceCode);
  if (!resolvedCode) throw new Error(`Unknown service_code: ${serviceCode}`);
  const meta = SERVICE_CATALOG[resolvedCode];

  if (!familyId) {
    const famRes = await pool.query(`SELECT id FROM public.families WHERE head_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] }));
    familyId = famRes.rows[0]?.id || null;
  }

  const existingRes = await pool.query(
    `SELECT * FROM public.service_subscriptions
     WHERE phone = $1 AND service_code = $2 AND COALESCE(member_id::text, 'HOUSEHOLD') = COALESCE($3::text, 'HOUSEHOLD')
     LIMIT 1`,
    [clean10, resolvedCode, memberId || null]
  );

  let sub = existingRes.rows[0];
  if (!sub) {
    const ins = await pool.query(
      `INSERT INTO public.service_subscriptions (
         phone, family_id, member_id, service_code, service_name, monthly_price_inr,
         status, official_upi_mobile, official_upi_vpa, autopay_upi_id
       ) VALUES ($1, $2, $3, $4, $5, $6, 'pending_payment', $7, $8, $9)
       RETURNING *`,
      [clean10, familyId, memberId, resolvedCode, meta.name, MONTHLY_PRICE_INR, OFFICIAL_UPI_MOBILE, OFFICIAL_UPI_VPA, payerUpiId || null]
    );
    sub = ins.rows[0];
  }

  if (promoCode && String(promoCode).trim().toUpperCase() === TRIAL_PROMO_CODE && !sub.promo_code_used && sub.status !== 'active_paid') {
    sub = await applyTrialPromo(sub.id, promoCode, clean10);
  }

  const upiBundle = buildOfficialUpiBundle(sub, { enableAutopay, payerUpiId });
  upiBundle.qr_data_uri = await generateUpiQrDataUri(upiBundle.qr_payload);
  return { subscription: sub, upi_payment: upiBundle };
}

async function confirmSubscriptionPayment({
  subscriptionId,
  utrOrRef,
  enableAutopay = true,
  payerUpiId = '',
} = {}) {
  const subRes = await pool.query(`SELECT * FROM public.service_subscriptions WHERE id = $1 LIMIT 1`, [subscriptionId]);
  const sub = subRes.rows[0];
  if (!sub) throw new Error('Subscription not found');

  const cleanUtr = String(utrOrRef || '').trim();
  if (cleanUtr.length < 4) throw new Error('Valid UTR / transaction reference is required');

  const bundle = buildOfficialUpiBundle(sub, { enableAutopay, payerUpiId });
  const upd = await pool.query(
    `UPDATE public.service_subscriptions
     SET status = 'active_paid',
         current_period_start = NOW(),
         current_period_end = NOW() + INTERVAL '30 days',
         autopay_enabled = CASE WHEN $2 THEN TRUE ELSE autopay_enabled END,
         autopay_mandate_ref = CASE WHEN $2 THEN $3 ELSE autopay_mandate_ref END,
         autopay_upi_id = COALESCE(NULLIF($4, ''), autopay_upi_id),
         last_payment_ref = $5,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [sub.id, Boolean(enableAutopay), bundle.autopay_mandate_ref, payerUpiId || '', cleanUtr]
  );

  const tx = await pool.query(
    `INSERT INTO public.subscription_payments (
       subscription_id, phone, amount_inr, payment_mode, official_upi_target, upi_link, utr_or_ref, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'success')
     RETURNING *`,
    [
      sub.id,
      sub.phone,
      sub.monthly_price_inr || MONTHLY_PRICE_INR,
      enableAutopay ? 'UPI_AUTOPAY_9486335870' : 'UPI_QR_9486335870',
      OFFICIAL_UPI_MOBILE,
      bundle.qr_payload,
      cleanUtr,
    ]
  );

  return { subscription: upd.rows[0], transaction: tx.rows[0], upi_payment: bundle };
}

module.exports = {
  OFFICIAL_UPI_MOBILE,
  OFFICIAL_UPI_VPA,
  MONTHLY_PRICE_INR,
  TRIAL_PROMO_CODE,
  TRIAL_DAYS,
  SERVICE_CATALOG,
  resolveServiceCode,
  buildOfficialUpiBundle,
  generateUpiQrDataUri,
  generateUpiQrBuffer,
  listSubscriptionsForPhone,
  subscribeSeparateService,
  applyTrialPromo,
  confirmSubscriptionPayment,
};
