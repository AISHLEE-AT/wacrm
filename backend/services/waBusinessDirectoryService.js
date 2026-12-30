const { pool } = require('../db');
const { normalizePhone, resolvePincode } = require('./geo');
const { quickSetupUserAndFamily } = require('./familyService');

const BUSINESS_CATEGORIES = [
  { id: 'kirana_grocery', label: '🛒 Kirana & Groceries', short: 'Kirana & Grocery' },
  { id: 'farm_fresh', label: '🌾 Farm Fresh & Dairy', short: 'Farm Fresh & Dairy' },
  { id: 'services_repair', label: '🔧 Repairs & Services', short: 'Repairs & Services' },
  { id: 'machinery_rento', label: '🚜 Tractor & Transport', short: 'Tractors & Autos' },
  { id: 'tuition_education', label: '🎓 Tuition & Coaching', short: 'Tuition & Coaching' },
  { id: 'healthcare', label: '🩺 Clinic & Pharmacy', short: 'Clinic & Pharmacy' },
  { id: 'textiles_shg', label: '🧵 SHG & Tailoring', short: 'SHG & Tailoring' },
  { id: 'food_catering', label: '🍲 Home Food & Tiffin', short: 'Food & Tiffin' },
  { id: 'startup_tech', label: '🚀 Startup & Digital', short: 'Startup & Tech' },
];

function normalizeBizCategory(input = '') {
  const s = String(input || '').trim().toLowerCase();
  if (!s) return 'kirana_grocery';
  if (/farm|dairy|milk|agri|veg|organic|rice|honey/.test(s)) return 'farm_fresh';
  if (/repair|elect|plumb|mech|ac|service|carpenter/.test(s)) return 'services_repair';
  if (/tractor|rento|auto|cab|transport|logistics/.test(s)) return 'machinery_rento';
  if (/tuit|coach|school|study|computer|exam/.test(s)) return 'tuition_education';
  if (/clinic|med|pharm|doc|health|lab/.test(s)) return 'healthcare';
  if (/shg|tailor|boutique|textile|garment|saree/.test(s)) return 'textiles_shg';
  if (/food|tiffin|hotel|bakery|sweet|cater/.test(s)) return 'food_catering';
  if (/tech|startup|digital|design|print|csc|esevai/.test(s)) return 'startup_tech';
  const exact = BUSINESS_CATEGORIES.find((c) => c.id === s);
  return exact ? exact.id : 'kirana_grocery';
}

function getCategoryMeta(catId) {
  return BUSINESS_CATEGORIES.find((c) => c.id === catId) || BUSINESS_CATEGORIES[0];
}

/**
 * Registers or updates an entrepreneur's business profile & links it cleanly to their Family CRM + Pincode Geo + DealO/UPI!
 */
async function registerOrUpdateBusiness({
  phone,
  owner_name,
  shop_name,
  category = 'kirana_grocery',
  services_offered = '',
  upi_id = '',
  pincode = '',
  address_landmark = '',
  udyam_no = '',
  gst_no = '',
  open_hours = '07:00 AM - 09:00 PM',
  home_delivery = true,
  starter_item_title = '',
  starter_price = 0,
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit owner phone is required');
  const cleanShop = String(shop_name || '').trim().slice(0, 100);
  if (!cleanShop) throw new Error('Shop / Business name is required');

  const cleanCat = normalizeBizCategory(category);

  // Ensure owner exists in Family Hub + resolve location geography
  const hub = await quickSetupUserAndFamily({
    phone: clean10,
    full_name: owner_name || cleanShop,
    pincode: pincode || undefined,
    upi_id: upi_id && upi_id.includes('@') ? upi_id : undefined,
    hub_category: 'entrepreneur',
    markWhatsappInbound: true,
  }).catch(() => null);

  let pinGeo = null;
  if (pincode && /^\d{6}$/.test(String(pincode).trim())) {
    pinGeo = await resolvePincode(String(pincode).trim()).catch(() => null);
  }

  const finalPin = pinGeo?.pincode || hub?.geo?.pincode || hub?.profile?.pincode || null;
  const finalDistrict = pinGeo?.district || hub?.geo?.district || hub?.profile?.district || 'Tamil Nadu';
  const finalTaluk = pinGeo?.taluk || hub?.geo?.taluk || hub?.profile?.taluk || null;
  const finalVillage = pinGeo?.village || hub?.geo?.village || hub?.profile?.village || finalDistrict;
  const finalFamilyId = hub?.family?.id || null;
  const cleanOwner = String(owner_name || hub?.profile?.full_name || cleanShop).trim().slice(0, 80);
  const cleanUpi = upi_id && upi_id.includes('@') ? upi_id.trim() : (hub?.profile?.upi_id || `${clean10}@upi`);

  const ins = await pool.query(
    `INSERT INTO public.business_profiles (
       owner_phone, family_id, owner_name, shop_name, category, services_offered,
       upi_id, udyam_no, gst_no, pincode, district, taluk, village,
       address_landmark, open_hours, home_delivery, active, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,TRUE,NOW())
     ON CONFLICT (owner_phone) DO UPDATE SET
       family_id = COALESCE(EXCLUDED.family_id, public.business_profiles.family_id),
       owner_name = COALESCE(NULLIF(EXCLUDED.owner_name, ''), public.business_profiles.owner_name),
       shop_name = EXCLUDED.shop_name,
       category = EXCLUDED.category,
       services_offered = COALESCE(NULLIF(EXCLUDED.services_offered, ''), public.business_profiles.services_offered),
       upi_id = COALESCE(NULLIF(EXCLUDED.upi_id, ''), public.business_profiles.upi_id),
       udyam_no = COALESCE(NULLIF(EXCLUDED.udyam_no, ''), public.business_profiles.udyam_no),
       gst_no = COALESCE(NULLIF(EXCLUDED.gst_no, ''), public.business_profiles.gst_no),
       pincode = COALESCE(EXCLUDED.pincode, public.business_profiles.pincode),
       district = COALESCE(EXCLUDED.district, public.business_profiles.district),
       taluk = COALESCE(EXCLUDED.taluk, public.business_profiles.taluk),
       village = COALESCE(EXCLUDED.village, public.business_profiles.village),
       address_landmark = COALESCE(NULLIF(EXCLUDED.address_landmark, ''), public.business_profiles.address_landmark),
       open_hours = COALESCE(NULLIF(EXCLUDED.open_hours, ''), public.business_profiles.open_hours),
       home_delivery = EXCLUDED.home_delivery,
       active = TRUE,
       updated_at = NOW()
     RETURNING *`,
    [
      clean10,
      finalFamilyId,
      cleanOwner,
      cleanShop,
      cleanCat,
      String(services_offered || '').slice(0, 280),
      cleanUpi,
      udyam_no ? String(udyam_no).trim().slice(0, 40) : null,
      gst_no ? String(gst_no).trim().slice(0, 25) : null,
      finalPin,
      finalDistrict,
      finalTaluk,
      finalVillage,
      address_landmark ? String(address_landmark).slice(0, 140) : null,
      String(open_hours || '07:00 AM - 09:00 PM').slice(0, 60),
      home_delivery !== false,
    ]
  );

  // Also ensure Household CRM (`family_members`) records this Entrepreneur Unit
  if (finalFamilyId) {
    const existingMem = await pool.query(
      `SELECT id FROM public.family_members WHERE family_id = $1 AND hub_category = 'entrepreneur' LIMIT 1`,
      [finalFamilyId]
    ).catch(() => ({ rows: [] }));
    const tradeSummary = `${cleanShop} (${getCategoryMeta(cleanCat).short})`;
    if (existingMem.rows[0]?.id) {
      await pool.query(
        `UPDATE public.family_members SET crop_or_trade = $2, updated_at = NOW() WHERE id = $1`,
        [existingMem.rows[0].id, tradeSummary]
      ).catch(() => {});
    } else {
      await pool.query(
        `INSERT INTO public.family_members (family_id, member_name, phone, whatsapp, hub_category, relation, crop_or_trade, is_primary)
         VALUES ($1, $2, $3, $3, 'entrepreneur', 'founder', $4, FALSE)`,
        [finalFamilyId, cleanOwner, clean10, tradeSummary]
      ).catch(() => {});
    }
  }

  // Sync UPI VPA to existing listings / profile if custom VPA given
  if (upi_id && upi_id.includes('@')) {
    await Promise.all([
      pool.query(`UPDATE public.profiles SET upi_id = $2, updated_at = NOW() WHERE phone = $1 OR whatsapp = $1`, [clean10, upi_id.trim()]).catch(() => {}),
      pool.query(`UPDATE public.market_listings SET seller_upi = $2 WHERE seller_phone = $1 OR seller_whatsapp = $1`, [clean10, upi_id.trim()]).catch(() => {}),
    ]);
  }

  // Optional starter product listing in DealO so other families can buy in 1 tap immediately
  if (starter_item_title && Number(starter_price) > 0) {
    await pool.query(
      `INSERT INTO public.market_listings (seller_name, seller_phone, seller_whatsapp, seller_upi, title, category, price, pincode, district, location_name, status)
       VALUES ($1, $2, $2, $3, $4, 'local_business', $5, $6, $7, $8, 'active')`,
      [cleanShop, clean10, cleanUpi, String(starter_item_title).trim().slice(0, 80), Number(starter_price), finalPin, finalDistrict, finalVillage]
    ).catch(() => {});
  }

  return ins.rows[0];
}

async function discoverNearbyBusinesses({ pincode = '', district = '', query = '', category = '', viewerPhone = '', limit = 10 } = {}) {
  const cleanTerm = String(query || '').trim().toLowerCase();
  const cleanCat = category ? normalizeBizCategory(category) : '';
  const { clean10: viewer10 } = normalizePhone(viewerPhone || '');
  const lim = Math.min(25, Math.max(1, Number(limit) || 10));

  const res = await pool.query(
    `SELECT b.*,
       (SELECT COUNT(*) FROM public.market_listings ml WHERE (ml.seller_phone = b.owner_phone OR ml.seller_whatsapp = b.owner_phone) AND ml.status = 'active') AS catalog_count
     FROM public.business_profiles b
     WHERE b.active = TRUE
       AND ($1 = '' OR LOWER(b.shop_name) LIKE $2 OR LOWER(COALESCE(b.services_offered,'')) LIKE $2 OR LOWER(COALESCE(b.owner_name,'')) LIKE $2 OR LOWER(COALESCE(b.village,'')) LIKE $2 OR LOWER(b.category) LIKE $2)
       AND ($3 = '' OR b.category = $3)
     ORDER BY
       (b.owner_phone = $6) ASC,
       (COALESCE(b.pincode, '') = $4) DESC,
       (LOWER(COALESCE(b.district, '')) = LOWER($5)) DESC,
       b.rating_avg DESC,
       b.total_orders DESC,
       b.updated_at DESC
     LIMIT $7`,
    [cleanTerm, `%${cleanTerm}%`, cleanCat, pincode || '', district || '', viewer10 || '', lim]
  ).catch(() => ({ rows: [] }));

  return res.rows || [];
}

async function getBusinessStorefront(idOrPhone) {
  const raw = String(idOrPhone || '').trim();
  if (!raw) return null;
  const { clean10 } = normalizePhone(raw);

  const bRes = await pool.query(
    `SELECT * FROM public.business_profiles WHERE id::text = $1 OR owner_phone = $2 LIMIT 1`,
    [raw, clean10 || raw]
  ).catch(() => ({ rows: [] }));
  const business = bRes.rows[0];
  if (!business) return null;

  const [catRes, revRes] = await Promise.all([
    pool.query(
      `SELECT id, title, price, unit, location_name, pincode FROM public.market_listings
       WHERE (seller_phone = $1 OR seller_whatsapp = $1) AND status = 'active'
       ORDER BY created_at DESC LIMIT 8`,
      [business.owner_phone]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT reviewer_name, rating, review_text, created_at FROM public.business_reviews
       WHERE business_phone = $1 ORDER BY created_at DESC LIMIT 5`,
      [business.owner_phone]
    ).catch(() => ({ rows: [] })),
  ]);

  return {
    business,
    category_meta: getCategoryMeta(business.category),
    catalog_items: catRes.rows || [],
    recent_reviews: revRes.rows || [],
  };
}

async function incrementBusinessOrderCount(sellerPhone) {
  const { clean10 } = normalizePhone(sellerPhone || '');
  if (!clean10) return;
  await pool.query(
    `UPDATE public.business_profiles SET total_orders = COALESCE(total_orders, 0) + 1, updated_at = NOW() WHERE owner_phone = $1`,
    [clean10]
  ).catch(() => {});
}

async function submitBusinessReview({ businessPhone, reviewerPhone, reviewerName = '', rating = 5, reviewText = '' } = {}) {
  const { clean10: biz10 } = normalizePhone(businessPhone || '');
  const { clean10: rev10 } = normalizePhone(reviewerPhone || '');
  if (!biz10 || !rev10) throw new Error('Business and reviewer phone required');
  const cleanRating = Math.max(1, Math.min(5, Math.round(Number(rating) || 5)));

  await pool.query(
    `INSERT INTO public.business_reviews (business_phone, reviewer_phone, reviewer_name, rating, review_text)
     VALUES ($1, $2, $3, $4, $5)`,
    [biz10, rev10, reviewerName || `Family ${rev10.slice(-4)}`, cleanRating, String(reviewText || '').slice(0, 240)]
  );

  const agg = await pool.query(
    `SELECT COUNT(*) AS cnt, ROUND(AVG(rating)::numeric, 2) AS avg_r FROM public.business_reviews WHERE business_phone = $1`,
    [biz10]
  );
  const cnt = Number(agg.rows[0]?.cnt || 1);
  const avgR = Number(agg.rows[0]?.avg_r || cleanRating);

  await pool.query(
    `UPDATE public.business_profiles SET rating_avg = $2, rating_count = $3, updated_at = NOW() WHERE owner_phone = $1`,
    [biz10, avgR, cnt]
  ).catch(() => {});

  return { business_phone: biz10, rating_avg: avgR, rating_count: cnt };
}

module.exports = {
  BUSINESS_CATEGORIES,
  normalizeBizCategory,
  getCategoryMeta,
  registerOrUpdateBusiness,
  discoverNearbyBusinesses,
  getBusinessStorefront,
  incrementBusinessOrderCount,
  submitBusinessReview,
};
