const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const { normalizePhone, getPhoneVariants, resolvePincode, resolveCoordinates, findDistrictInfo } = require('./geo');

const HUB_CONFIG = {
  family: {
    id: 'family',
    title_ta: 'குடும்பம் (Family)',
    title_en: 'Family Hub',
    icon: '👨‍👩‍👧',
    main_category: 'Family',
    default_module: '/sia',
  },
  student: {
    id: 'student',
    title_ta: 'மாணவர் (Student)',
    title_en: 'Student Hub',
    icon: '🎓',
    main_category: 'Student',
    default_module: '/tuto',
  },
  agriculture: {
    id: 'agriculture',
    title_ta: 'விவசாயம் (Agriculture)',
    title_en: 'Agriculture Hub',
    icon: '🌾',
    main_category: 'Farmer',
    default_module: '/agro',
  },
  entrepreneur: {
    id: 'entrepreneur',
    title_ta: 'தொழில் (Entrepreneur)',
    title_en: 'Entrepreneur Hub',
    icon: '💼',
    main_category: 'Partner',
    default_module: '/dealo',
  },
};

function normalizeHub(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'family';
  if (s.includes('stud') || s.includes('மாணவ') || s.includes('tuto') || s.includes('exam')) return 'student';
  if (s.includes('agri') || s.includes('farm') || s.includes('விவசாய') || s.includes('உழவ')) return 'agriculture';
  if (s.includes('entr') || s.includes('start') || s.includes('msme') || s.includes('found') || s.includes('biz') || s.includes('business') || s.includes('partner') || s.includes('shop') || s.includes('driver') || s.includes('தொழில்') || s.includes('வியாபார')) return 'entrepreneur';
  return 'family';
}

function sanitizeProfile(rawProfile, { includeGeminiKey = false } = {}) {
  if (!rawProfile || typeof rawProfile !== 'object') return rawProfile;
  const clean = { ...rawProfile };
  delete clean.pin_hash;
  if (!includeGeminiKey) {
    clean.gemini_api_key = '';
  }
  return clean;
}

let _cachedSiaProviders = null;
let _cachedQbankCount = 30145;
let _cachedQbankCountAt = 0;

function readSiaProvidersJson() {
  if (_cachedSiaProviders) return _cachedSiaProviders;
  try {
    const file = path.join(__dirname, '..', 'data', 'sia', 'sia_service_providers_registry.json');
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      _cachedSiaProviders = parsed.providers || (Array.isArray(parsed) ? parsed : []);
      return _cachedSiaProviders;
    }
  } catch (_) {}
  return [];
}

async function getCachedQbankCount() {
  const now = Date.now();
  if (_cachedQbankCountAt > 0 && now - _cachedQbankCountAt < 5 * 60 * 1000) {
    return _cachedQbankCount;
  }
  try {
    const res = await pool.query(`SELECT COUNT(*)::int AS total_questions FROM edu_question_bank`);
    const cnt = res.rows[0]?.total_questions;
    if (Number.isFinite(cnt) && cnt > 0) {
      _cachedQbankCount = cnt;
      _cachedQbankCountAt = now;
    }
  } catch (_) {}
  return _cachedQbankCount;
}

/**
 * Fetches local pincode-scoped services across RideO, RentO, DealO, GroupO, TutO, and SIA partners.
 */
async function getLocalPincodeServices(pincode, district) {
  const cleanPin = pincode ? String(pincode).replace(/\D/g, '').slice(0, 6) : null;
  const distPattern = district ? `%${district}%` : '%';

  const [driversRes, rentoRes, dealoRes, groupoRes, qbankTotal] = await Promise.allSettled([
    pool.query(
      `SELECT id, COALESCE(driver_name, name) AS name, COALESCE(phone_number, phone, mobile_number, whatsapp) AS phone,
              vehicle_type, vehicle_model, COALESCE(vehicle_registration, vehicle_number) AS vehicle_registration, pincode, status, rating,
              (($1::text IS NOT NULL AND pincode = $1) OR ($2::text != '%' AND COALESCE(driver_name, name, '') ILIKE $2)) AS is_local
       FROM drivers
       WHERE ($1::text IS NOT NULL AND pincode = $1)
          OR ($2::text != '%' AND COALESCE(driver_name, name, '') ILIKE $2)
          OR status = 'online' OR is_online = true
       ORDER BY (CASE WHEN $1::text IS NOT NULL AND pincode = $1 THEN 0 WHEN $2::text != '%' AND COALESCE(driver_name, name, '') ILIKE $2 THEN 1 ELSE 2 END), created_at DESC NULLS LAST
       LIMIT 6`,
      [cleanPin, distPattern]
    ),
    pool.query(
      `SELECT id, name, tamil_name, category, operator_name, phone, whatsapp_number, rate, unit, pincode, district, status, icon
       FROM rento_machinery
       ORDER BY (CASE WHEN pincode = $1 THEN 0 WHEN district ILIKE $2 THEN 1 ELSE 2 END), created_at DESC NULLS LAST
       LIMIT 6`,
      [cleanPin, distPattern]
    ),
    pool.query(
      `SELECT id, title, category, price, unit, seller_name, seller_phone, seller_whatsapp, pincode, district, location_name
       FROM market_listings
       ORDER BY (CASE WHEN pincode = $1 THEN 0 WHEN district ILIKE $2 THEN 1 ELSE 2 END), created_at DESC NULLS LAST
       LIMIT 6`,
      [cleanPin, distPattern]
    ),
    pool.query(
      `SELECT id, name, category, village, district, pincode, leader_name, leader_phone, monthly_savings_per_member
       FROM groupo_groups
       ORDER BY (CASE WHEN pincode = $1 THEN 0 WHEN district ILIKE $2 THEN 1 ELSE 2 END), created_at DESC NULLS LAST
       LIMIT 6`,
      [cleanPin, distPattern]
    ),
    getCachedQbankCount(),
  ]);

  const jsonProviders = readSiaProvidersJson();
  const matchedSiaProviders = jsonProviders
    .filter((p) => {
      if (cleanPin && String(p.pincode || '') === cleanPin) return true;
      if (district && String(p.district || '').toLowerCase().includes(district.toLowerCase())) return true;
      return false;
    })
    .slice(0, 8);

  return {
    pincode: cleanPin,
    district: district || null,
    drivers: driversRes.status === 'fulfilled' ? driversRes.value.rows : [],
    machinery: rentoRes.status === 'fulfilled' ? rentoRes.value.rows : [],
    deals: dealoRes.status === 'fulfilled' ? dealoRes.value.rows : [],
    groups: groupoRes.status === 'fulfilled' ? groupoRes.value.rows : [],
    sia_providers: matchedSiaProviders.length > 0 ? matchedSiaProviders : jsonProviders.slice(0, 4),
    student_portal: {
      testo_url: `${(process.env.CDN_PUBLIC_URL || 'https://cdn.aisology.win').replace(/\/+$/, '')}/testo/`,
      total_questions: qbankTotal.status === 'fulfilled' ? qbankTotal.value : 30145,
    },
  };
}

let _userColsReady = false;
async function ensureUnifiedUserProfileColumns() {
  if (_userColsReady) return;
  await Promise.allSettled([
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS username VARCHAR(32)`),
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS full_address TEXT`),
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS pin_lock_enabled BOOLEAN DEFAULT TRUE`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(32)`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pincode VARCHAR(10)`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS area TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS taluk TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS district TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS state TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS full_address TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS gemini_api_key TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_lock_enabled BOOLEAN DEFAULT TRUE`),
  ]);
  _userColsReady = true;
}

/**
 * Apple-simple 1-2 step onboarding & profile sync:
 * - Auto-sets cell === whatsapp (clean10)
 * - Auto-resolves full geo from GPS (lat/lng) or 6-digit pincode
 * - Creates/updates profiles, contacts, families, and primary family_member
 */
function isGenericDisplayName(name) {
  const s = String(name || '').trim();
  return !s || /^(?:User\s+\d+|WhatsApp User(?:\s+\d+)?|Aisology User|SuprO User|Partner|Guest|New WhatsApp Lead)$/i.test(s);
}

/**
 * Resolves and preserves or creates 1 canonical profile + user + family + primary head member per clean10.
 * Eliminates duplicate/split profile rows across WhatsApp, Web, React Native, and Flutter.
 */
async function quickSetupUserAndFamily(input) {
  await ensureUnifiedUserProfileColumns();
  const raw = input || {};
  const {
    phone,
    userId,
    pincode,
    latitude,
    longitude,
    upi_id,
    academic_class,
    crop_or_trade,
    ration_card_no,
    preferred_lang,
    avatar_url,
    role,
    default_module,
    selected_module,
  } = raw;
  const incomingFullAddress = raw.full_address !== undefined ? String(raw.full_address || '').trim() : null;
  const incomingPinLock = raw.pin_lock_enabled !== undefined ? Boolean(raw.pin_lock_enabled) : null;
  const incomingName = raw.full_name || raw.fullName || raw.name || null;
  const hub_category = raw.hub_category || raw.active_hub || raw.category || raw.main_category || null;
  const gemini_api_key = raw.gemini_api_key !== undefined ? String(raw.gemini_api_key || '').trim() : undefined;

  const { clean10, waPhone } = normalizePhone(phone);
  if (!clean10 || clean10.length !== 10) {
    throw new Error('Valid 10-digit mobile/WhatsApp number is required');
  }

  // Resolve geography automatically from GPS coordinates or Pincode
  let geo = null;
  if (latitude !== undefined && longitude !== undefined && latitude !== null && longitude !== null && latitude !== '' && longitude !== '') {
    geo = await resolveCoordinates(latitude, longitude);
  }
  if ((!geo || !geo.matched) && pincode) {
    const pinGeo = await resolvePincode(pincode);
    if (pinGeo) {
      geo = {
        ...pinGeo,
        latitude: latitude ?? pinGeo.latitude,
        longitude: longitude ?? pinGeo.longitude,
      };
    }
  } else if (geo && pincode && /^\d{6}$/.test(String(pincode).replace(/\D/g, ''))) {
    const pinGeo = await resolvePincode(pincode);
    if (pinGeo) {
      geo = {
        ...pinGeo,
        latitude: geo.latitude,
        longitude: geo.longitude,
        location_label: geo.location_label || pinGeo.location_label,
      };
    }
  }

  // 1. Find all matching profiles for this phone using exact indexed lookup first, LIKE fallback only if missing
  const phoneVariants = getPhoneVariants(phone);
  let profMatches = await pool.query(
    `SELECT * FROM profiles
     WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])
     ORDER BY (family_id IS NOT NULL) DESC, (pin_hash IS NOT NULL) DESC,
              (gemini_api_key IS NOT NULL AND gemini_api_key != '') DESC, updated_at DESC NULLS LAST`,
    [phoneVariants]
  );
  if (profMatches.rows.length === 0) {
    profMatches = await pool.query(
      `SELECT * FROM profiles
       WHERE phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2
       ORDER BY (family_id IS NOT NULL) DESC, (pin_hash IS NOT NULL) DESC,
                (gemini_api_key IS NOT NULL AND gemini_api_key != '') DESC, updated_at DESC NULLS LAST`,
      [`%${clean10}%`, `%91${clean10}%`]
    );
  }
  let existingProfile = profMatches.rows[0] || null;
  if (!existingProfile && userId && !String(userId).startsWith('user_')) {
    const r = await pool.query('SELECT * FROM profiles WHERE id = $1 LIMIT 1', [userId]).catch(() => ({ rows: [] }));
    if (r.rows.length > 0) existingProfile = r.rows[0];
  }

  // Merge non-empty values from any duplicate profile rows for the same phone and clean them up
  let mergedPinHash = existingProfile?.pin_hash || null;
  let mergedGemKey = existingProfile?.gemini_api_key || null;
  let mergedPin = existingProfile?.pincode || null;
  let mergedUpi = existingProfile?.upi_id || null;
  let mergedAvatar = existingProfile?.avatar_url || null;
  let mergedExistingName = existingProfile?.full_name || null;
  const dupIdsToDelete = [];
  for (let i = 1; i < profMatches.rows.length; i++) {
    const d = profMatches.rows[i];
    if (!mergedPinHash && d.pin_hash) mergedPinHash = d.pin_hash;
    if (!mergedGemKey && d.gemini_api_key) mergedGemKey = d.gemini_api_key;
    if (!mergedPin && d.pincode) mergedPin = d.pincode;
    if (!mergedUpi && d.upi_id) mergedUpi = d.upi_id;
    if (!mergedAvatar && d.avatar_url) mergedAvatar = d.avatar_url;
    if (isGenericDisplayName(mergedExistingName) && !isGenericDisplayName(d.full_name)) mergedExistingName = d.full_name;
    if (existingProfile && d.id !== existingProfile.id) dupIdsToDelete.push(d.id);
  }
  if (dupIdsToDelete.length > 0) {
    await pool.query(`DELETE FROM profiles WHERE id = ANY($1::text[])`, [dupIdsToDelete]).catch(() => {});
  }

  // Also check existing families row so we don't clobber active_hub
  const existingFamRes = await pool.query(`SELECT * FROM families WHERE head_phone = $1 LIMIT 1`, [clean10]);
  const existingFamily = existingFamRes.rows[0] || null;

  const hubId = hub_category
    ? normalizeHub(hub_category)
    : (existingProfile?.active_hub || existingFamily?.active_hub || 'family');
  const hubMeta = HUB_CONFIG[hubId] || HUB_CONFIG.family;

  let resolvedName;
  if (incomingName && !isGenericDisplayName(incomingName)) {
    resolvedName = String(incomingName).trim();
  } else if (mergedExistingName && !isGenericDisplayName(mergedExistingName)) {
    resolvedName = mergedExistingName;
  } else if (existingFamily?.family_name && !isGenericDisplayName(existingFamily.family_name)) {
    resolvedName = existingFamily.family_name;
  } else {
    resolvedName = (incomingName && String(incomingName).trim()) || mergedExistingName || `User ${clean10.slice(-4)}`;
  }

  const finalPin = geo?.pincode || mergedPin || existingFamily?.pincode || null;
  const finalDistrict = geo?.district || existingProfile?.district || existingFamily?.district || null;
  const finalTaluk = geo?.taluk || existingProfile?.taluk || existingFamily?.taluk || null;
  const finalVillage = geo?.village || existingProfile?.village || existingFamily?.village || null;
  const finalCity = geo?.city || existingProfile?.city || existingFamily?.city || finalDistrict || null;
  const finalState = geo?.state || existingProfile?.state || existingFamily?.state || 'Tamil Nadu';
  const finalCountry = geo?.country || existingProfile?.country || existingFamily?.country || 'India';
  const finalLat = geo?.latitude ?? existingProfile?.latitude ?? existingFamily?.latitude ?? null;
  const finalLng = geo?.longitude ?? existingProfile?.longitude ?? existingFamily?.longitude ?? null;
  const finalLocation = incomingFullAddress || geo?.full_address || geo?.location_label || existingProfile?.location || null;
  const finalFullAddress = incomingFullAddress || geo?.full_address || geo?.location_label || existingProfile?.full_address || finalLocation;
  const finalPinLock = incomingPinLock !== null ? incomingPinLock : (existingProfile?.pin_lock_enabled !== false);
  const finalUsername = clean10;
  const finalGemKey = gemini_api_key || mergedGemKey || null;
  const finalUpi = upi_id || mergedUpi || null;
  const finalAvatar = avatar_url || mergedAvatar || null;
  const finalDefaultModule = default_module || (hub_category ? hubMeta.default_module : null) || existingProfile?.default_module || hubMeta.default_module;
  const finalRole = role || existingProfile?.role || 'user';
  const finalMainCategory = raw.main_category || (hub_category ? hubMeta.main_category : null) || existingProfile?.main_category || hubMeta.main_category;
  const isComplete = Boolean(finalPin);

  // 2. Upsert Family record (head_phone = clean10)
  const familyRes = await pool.query(
    `INSERT INTO families (
       head_phone, family_name, pincode, district, taluk, village, city, state, country,
       latitude, longitude, active_hub, ration_card_no, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
     ON CONFLICT (head_phone) DO UPDATE SET
       family_name = COALESCE(NULLIF($2, ''), families.family_name),
       pincode = COALESCE($3, families.pincode),
       district = COALESCE($4, families.district),
       taluk = COALESCE($5, families.taluk),
       village = COALESCE($6, families.village),
       city = COALESCE($7, families.city),
       state = COALESCE($8, families.state),
       country = COALESCE($9, families.country),
       latitude = COALESCE($10, families.latitude),
       longitude = COALESCE($11, families.longitude),
       active_hub = COALESCE($12, families.active_hub),
       ration_card_no = COALESCE($13, families.ration_card_no),
       updated_at = NOW()
     RETURNING *`,
    [
      clean10,
      resolvedName,
      finalPin,
      finalDistrict,
      finalTaluk,
      finalVillage,
      finalCity,
      finalState,
      finalCountry,
      finalLat,
      finalLng,
      hubId,
      ration_card_no || null,
    ]
  );
  const family = familyRes.rows[0];

  // 3. Upsert canonical profile & link family_id
  let profile = null;
  if (existingProfile) {
    const upd = await pool.query(
      `UPDATE profiles
       SET full_name = COALESCE($1, full_name),
           phone = $2,
           whatsapp = $2,
           role = COALESCE($3, role),
           upi_id = COALESCE($4, upi_id),
           pincode = COALESCE($5, pincode),
           district = COALESCE($6, district),
           taluk = COALESCE($7, taluk),
           village = COALESCE($8, village),
           city = COALESCE($9, city),
           state = COALESCE($10, state),
           country = COALESCE($11, country),
           latitude = COALESCE($12, latitude),
           longitude = COALESCE($13, longitude),
           location = COALESCE($14, location),
           main_category = COALESCE($15, main_category),
           active_hub = $16,
           default_module = COALESCE($17, default_module),
           selected_module = COALESCE($18, selected_module),
           family_id = $19,
           preferred_lang = COALESCE($20, preferred_lang),
           academic_class = COALESCE($21, academic_class),
           gemini_api_key = COALESCE(NULLIF($22, ''), gemini_api_key),
           pin_hash = COALESCE($23, pin_hash),
           avatar_url = COALESCE($24, avatar_url),
           username = COALESCE(NULLIF(username, ''), $2),
           full_address = COALESCE(NULLIF($28, ''), full_address),
           pin_lock_enabled = COALESCE($29, pin_lock_enabled),
           profile_complete = COALESCE($25, profile_complete),
           onboarding_complete = COALESCE($25, onboarding_complete),
           last_whatsapp_inbound_at = CASE WHEN $26 THEN NOW() ELSE COALESCE(last_whatsapp_inbound_at, NOW()) END,
           updated_at = NOW()
       WHERE id = $27
       RETURNING *`,
      [
        resolvedName,
        clean10,
        finalRole,
        finalUpi,
        finalPin,
        finalDistrict,
        finalTaluk,
        finalVillage,
        finalCity,
        finalState,
        finalCountry,
        finalLat,
        finalLng,
        finalLocation,
        finalMainCategory,
        hubId,
        finalDefaultModule,
        selected_module || null,
        family.id,
        preferred_lang || null,
        academic_class || null,
        finalGemKey,
        mergedPinHash,
        finalAvatar,
        isComplete ? true : null,
        Boolean(raw.markWhatsappInbound),
        existingProfile.id,
        finalFullAddress,
        incomingPinLock,
      ]
    );
    profile = upd.rows[0];
  } else {
    const ins = await pool.query(
      `INSERT INTO profiles (
         id, phone, whatsapp, username, full_name, role, upi_id, pincode, district, taluk, village,
         city, state, country, latitude, longitude, location, full_address, main_category, active_hub,
         default_module, selected_module, family_id, family_role, preferred_lang, academic_class,
         gemini_api_key, avatar_url, pin_lock_enabled, profile_complete, onboarding_complete, created_at, updated_at, last_whatsapp_inbound_at
       ) VALUES (
         $1, $2, $2, $26, $3, $4, $5, $6, $7, $8, $9,
         $10, $11, $12, $13, $14, $15, $27, $16, $17,
         $18, $19, $20, 'head', $21, $22,
         $23, $24, $28, $25, $25, NOW(), NOW(), NOW()
       )
       RETURNING *`,
      [
        `user_${clean10}`,
        clean10,
        resolvedName,
        finalRole,
        finalUpi,
        finalPin,
        finalDistrict,
        finalTaluk,
        finalVillage,
        finalCity,
        finalState,
        finalCountry,
        finalLat,
        finalLng,
        finalLocation,
        finalMainCategory,
        hubId,
        finalDefaultModule,
        selected_module || null,
        family.id,
        preferred_lang || 'ta',
        academic_class || null,
        finalGemKey,
        finalAvatar,
        isComplete,
        finalUsername,
        finalFullAddress,
        finalPinLock,
      ]
    );
    profile = ins.rows[0];
  }

  // 4. Sync users table (permanent WhatsApp username key + full address + avatar + gemini key + pin lock)
  await pool.query(
    `INSERT INTO users (phone_number, username, full_name, role, pincode, area, taluk, district, state, full_address, avatar_url, gemini_api_key, pin_lock_enabled)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $14, $12)
     ON CONFLICT (phone_number) DO UPDATE SET
       username = COALESCE(NULLIF(users.username, ''), EXCLUDED.username),
       full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), users.full_name),
       role = COALESCE(NULLIF(EXCLUDED.role, ''), users.role),
       pincode = COALESCE(EXCLUDED.pincode, users.pincode),
       area = COALESCE(EXCLUDED.area, users.area),
       taluk = COALESCE(EXCLUDED.taluk, users.taluk),
       district = COALESCE(EXCLUDED.district, users.district),
       state = COALESCE(EXCLUDED.state, users.state),
       full_address = COALESCE(EXCLUDED.full_address, users.full_address),
       avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
       gemini_api_key = COALESCE(NULLIF(EXCLUDED.gemini_api_key, ''), users.gemini_api_key),
       pin_lock_enabled = COALESCE($13, users.pin_lock_enabled)`,
    [
      clean10,
      finalUsername,
      resolvedName,
      finalRole || 'user',
      finalPin,
      finalVillage,
      finalTaluk,
      finalDistrict,
      finalState,
      finalFullAddress,
      finalAvatar,
      finalPinLock,
      incomingPinLock,
      finalGemKey,
    ]
  ).catch(() => {});

  // 5. Sync contact pincode without creating duplicate phone variants (indexed lookup first)
  let existingCt = await pool.query(
    `SELECT id FROM contacts WHERE phone = ANY($1::text[]) LIMIT 1`,
    [phoneVariants]
  ).catch(() => ({ rows: [] }));
  if (!existingCt.rows[0]?.id) {
    existingCt = await pool.query(
      `SELECT id FROM contacts WHERE phone LIKE $1 LIMIT 1`,
      [`%${clean10}`]
    ).catch(() => ({ rows: [] }));
  }
  if (existingCt.rows[0]?.id) {
    await pool.query(
      `UPDATE contacts SET
         name = CASE WHEN $1 != '' THEN $1 ELSE name END,
         pincode = COALESCE($2, pincode)
       WHERE id = $3`,
      [!isGenericDisplayName(resolvedName) ? resolvedName : '', finalPin, existingCt.rows[0].id]
    ).catch(() => {});
  } else {
    await pool.query(
      `INSERT INTO contacts (phone, name, pincode) VALUES ($1, $2, $3) ON CONFLICT (phone) DO NOTHING`,
      [waPhone, resolvedName, finalPin]
    ).catch(() => {});
  }

  // 6. Ensure primary head member exists in family_members
  const memCheck = await pool.query(
    `SELECT * FROM family_members WHERE family_id = $1 AND is_primary = true LIMIT 1`,
    [family.id]
  );
  if (memCheck.rows.length === 0) {
    await pool.query(
      `INSERT INTO family_members (family_id, member_name, phone, whatsapp, hub_category, relation, academic_class, crop_or_trade, is_primary)
       VALUES ($1, $2, $3, $3, $4, 'head', $5, $6, true)`,
      [family.id, resolvedName, clean10, hubId, academic_class || null, crop_or_trade || null]
    );
  } else {
    await pool.query(
      `UPDATE family_members
       SET member_name = COALESCE(NULLIF($1, ''), member_name),
           hub_category = COALESCE($2, hub_category),
           academic_class = COALESCE($3, academic_class),
           crop_or_trade = COALESCE($4, crop_or_trade),
           updated_at = NOW()
       WHERE id = $5`,
      [
        !isGenericDisplayName(incomingName) ? resolvedName : null,
        hub_category ? hubId : null,
        academic_class || null,
        crop_or_trade || null,
        memCheck.rows[0].id,
      ]
    );
  }

  const membersRes = await pool.query(
    `SELECT * FROM family_members WHERE family_id = $1 ORDER BY is_primary DESC, created_at ASC`,
    [family.id]
  );
  if (finalPin && /^\d{6}$/.test(String(finalPin))) {
    try {
      await require('./pincodeAdminService').allocatePamSlotForUser(finalPin, clean10);
    } catch (_) {}
  }
  const local_services = await getLocalPincodeServices(finalPin, finalDistrict);

  const dInfo = findDistrictInfo(finalDistrict);
  const hasGem = Boolean(profile?.gemini_api_key);
  const hasPin = Boolean(profile?.pin_hash);
  const safeProfile = sanitizeProfile(profile, { includeGeminiKey: false });
  return {
    registered: Boolean(finalPin),
    phone: clean10,
    whatsapp: clean10,
    active_hub: hubId,
    default_module: finalDefaultModule,
    hubs: Object.values(HUB_CONFIG),
    profile: safeProfile,
    family,
    members: membersRes.rows,
    geo: geo || (finalPin ? {
      matched: !!finalDistrict,
      pincode: finalPin,
      district: finalDistrict,
      district_ta: dInfo?.district_ta || finalDistrict,
      taluk: finalTaluk,
      village: finalVillage,
      city: finalCity,
      state: finalState,
      country: finalCountry,
      latitude: finalLat,
      longitude: finalLng,
      location_label: finalLocation,
      collector_email: dInfo?.collector_email || null,
    } : null),
    local_services,
    pincode: finalPin,
    district: finalDistrict,
    taluk: finalTaluk,
    village: finalVillage,
    hasPin,
    has_pin: hasPin,
    has_gemini_key: hasGem,
    needs_pin_setup: !hasPin,
    needs_location_setup: !finalPin,
    needs_gemini_setup: !hasGem,
    needs_profile_setup: !finalPin || !hasGem,
    gemini_key_url: 'https://aistudio.google.com/apikey',
    setup_status: {
      needs_location_setup: !finalPin,
      needs_gemini_setup: !hasGem,
      needs_pin_setup: !hasPin,
      has_gemini_key: hasGem,
      has_pin: hasPin,
      gemini_key_url: 'https://aistudio.google.com/apikey',
    },
  };
}

/**
 * Loads complete Family Hub bundle (Profile + Family + Members + Geo + Local Pincode Services)
 */
async function getFamilyHub(rawPhone, { includeGeminiKey = false } = {}) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;

  let profRes = await pool.query(
    `SELECT * FROM profiles
     WHERE phone = $1 OR whatsapp = $1
     ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
    [clean10]
  );
  if (profRes.rows.length === 0) {
    profRes = await pool.query(
      `SELECT * FROM profiles
       WHERE phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [`%${clean10}%`, `%91${clean10}%`]
    );
  }
  const profile = profRes.rows[0] || null;

  let family = null;
  const famRes = await pool.query(`SELECT * FROM families WHERE head_phone = $1 LIMIT 1`, [clean10]);
  if (famRes.rows.length > 0) {
    family = famRes.rows[0];
  } else if (profile?.family_id) {
    const f2 = await pool.query(`SELECT * FROM families WHERE id = $1 LIMIT 1`, [profile.family_id]);
    family = f2.rows[0] || null;
  } else {
    const mFam = await pool.query(
      `SELECT f.* FROM families f
       JOIN family_members fm ON fm.family_id = f.id
       WHERE fm.phone = $1 OR fm.whatsapp = $1
       LIMIT 1`,
      [clean10]
    );
    family = mFam.rows[0] || null;
  }

  let members = [];
  if (family) {
    const memRes = await pool.query(
      `SELECT * FROM family_members WHERE family_id = $1 ORDER BY is_primary DESC, created_at ASC`,
      [family.id]
    );
    members = memRes.rows;
  }

  const pincode = family?.pincode || profile?.pincode || null;
  const district = family?.district || profile?.district || profile?.city || null;
  const dInfo = findDistrictInfo(district);
  const local_services = await getLocalPincodeServices(pincode, district);

  const hasPin = Boolean(profile?.pin_hash);
  const hasGem = Boolean(profile?.gemini_api_key);
  const { isRootOrStaticAdminPhone } = require('./adminUserCrmService');
  const { getStaffAuthority } = require('./pincodeAdminService');
  const staffAuth = await getStaffAuthority(clean10).catch(() => null);
  const isAdminUser = Boolean(
    isRootOrStaticAdminPhone(clean10) ||
    staffAuth?.is_app_admin ||
    staffAuth?.is_pincode_admin ||
    String(profile?.role || '').toLowerCase() === 'admin'
  );
  const effHub = isAdminUser ? 'admin' : (family?.active_hub || profile?.active_hub || normalizeHub(profile?.main_category));
  const { resolveCanonicalRoleId, hasCompletedRegistration } = require('./onboardingFlowService');
  const effRoleId = isAdminUser
    ? 'admin'
    : resolveCanonicalRoleId({
        onboardingAnswers: profile?.onboarding_answers || {},
        activeHub: effHub,
        mainCategory: profile?.main_category,
        role: profile?.role,
      });
  const onboardingCompleted = hasCompletedRegistration(profile, pincode, isAdminUser);
  const defMod = isAdminUser ? '/admin/tuto' : (profile?.default_module || HUB_CONFIG[effHub]?.default_module || '/tuto');
  const safeProfile = sanitizeProfile(profile, { includeGeminiKey: includeGeminiKey });

  return {
    registered: Boolean(isAdminUser || (pincode && (family || profile?.profile_complete))),
    is_admin: isAdminUser,
    staff_authority: staffAuth,
    phone: clean10,
    whatsapp: clean10,
    active_hub: effHub,
    effective_role_id: effRoleId,
    default_module: defMod,
    onboarding_completed: onboardingCompleted,
    needs_onboarding: !onboardingCompleted,
    onboarding_answers: profile?.onboarding_answers || {},
    hubs: Object.values(HUB_CONFIG),
    profile: safeProfile,
    family,
    members,
    pincode,
    district,
    taluk: family?.taluk || profile?.taluk || district,
    village: family?.village || profile?.village || district,
    geo: pincode ? {
      pincode,
      district,
      district_ta: dInfo?.district_ta || district,
      taluk: family?.taluk || profile?.taluk || district,
      village: family?.village || profile?.village || district,
      state: family?.state || profile?.state || 'Tamil Nadu',
      country: family?.country || profile?.country || 'India',
      latitude: family?.latitude ?? profile?.latitude,
      longitude: family?.longitude ?? profile?.longitude,
      collector_email: dInfo?.collector_email || null,
    } : null,
    local_services,
    hasPin,
    has_pin: hasPin,
    has_gemini_key: hasGem,
    needs_pin_setup: !hasPin,
    needs_location_setup: !pincode,
    needs_gemini_setup: !hasGem,
    needs_profile_setup: !pincode || !hasGem,
    gemini_key_url: 'https://aistudio.google.com/apikey',
    setup_status: {
      needs_location_setup: !pincode,
      needs_gemini_setup: !hasGem,
      needs_pin_setup: !hasPin,
      has_gemini_key: hasGem,
      has_pin: hasPin,
      gemini_key_url: 'https://aistudio.google.com/apikey',
    },
  };
}

/**
 * Adds a family member under the same family_id (defaults cell/whatsapp to head_phone if omitted)
 */
async function addFamilyMember(input) {
  const raw = input || {};
  const head_phone = raw.head_phone || raw.headPhone || raw.phone;
  const member_name = raw.member_name || raw.memberName || raw.name;
  const phone = raw.member_phone || raw.phone || head_phone;
  const hub_category = raw.hub_category || raw.role || raw.category || 'family';
  const { relation, academic_class, crop_or_trade } = raw;
  const { clean10: headClean } = normalizePhone(head_phone);
  if (!headClean || !member_name) {
    throw new Error('head_phone and member_name are required');
  }

  let famRes = await pool.query(`SELECT * FROM families WHERE head_phone = $1 LIMIT 1`, [headClean]);
  if (famRes.rows.length === 0) {
    const setup = await quickSetupUserAndFamily({ phone: headClean, full_name: member_name, hub_category: 'family' });
    famRes = { rows: [setup.family] };
  }
  const family = famRes.rows[0];
  const memberPhoneClean = phone ? normalizePhone(phone).clean10 : headClean;
  const hubId = normalizeHub(hub_category);

  const ins = await pool.query(
    `INSERT INTO family_members (family_id, member_name, phone, whatsapp, hub_category, relation, academic_class, crop_or_trade, is_primary)
     VALUES ($1, $2, $3, $3, $4, $5, $6, $7, false)
     RETURNING *`,
    [family.id, String(member_name).trim(), memberPhoneClean, hubId, relation || 'member', academic_class || null, crop_or_trade || null]
  );

  const all = await pool.query(
    `SELECT * FROM family_members WHERE family_id = $1 ORDER BY is_primary DESC, created_at ASC`,
    [family.id]
  );
  return { member: ins.rows[0], members: all.rows, family };
}

/**
 * Updates a family member's role/hub/details in the Household CRM
 */
async function updateFamilyMember(id, input = {}) {
  const { member_name, hub_category, relation, academic_class, crop_or_trade } = input;
  const hubId = hub_category ? normalizeHub(hub_category) : null;
  const upd = await pool.query(
    `UPDATE family_members
     SET member_name = COALESCE(NULLIF($1, ''), member_name),
         hub_category = COALESCE($2, hub_category),
         relation = COALESCE(NULLIF($3, ''), relation),
         academic_class = COALESCE($4, academic_class),
         crop_or_trade = COALESCE($5, crop_or_trade),
         updated_at = NOW()
     WHERE id = $6
     RETURNING *`,
    [
      member_name ? String(member_name).trim() : null,
      hubId,
      relation ? String(relation).trim() : null,
      academic_class !== undefined ? academic_class : null,
      crop_or_trade !== undefined ? crop_or_trade : null,
      id,
    ]
  );
  if (upd.rows.length === 0) throw new Error('Family member not found');
  const famId = upd.rows[0].family_id;
  const all = await pool.query(
    `SELECT * FROM family_members WHERE family_id = $1 ORDER BY is_primary DESC, created_at ASC`,
    [famId]
  );
  return { member: upd.rows[0], members: all.rows };
}

/**
 * Publishes a zero-commission local product/service into market_listings for user's pincode
 */
async function publishLocalDeal({ phone, title, category = 'local_business', price = 0, unit = 'unit' }) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10 || !title) throw new Error('phone and title are required');
  const hub = await getFamilyHub(clean10);
  const sellerName = hub?.profile?.full_name || hub?.family?.family_name || `Seller ${clean10.slice(-4)}`;
  const pincode = hub?.geo?.pincode || '600001';
  const district = hub?.geo?.district || 'Tamil Nadu';
  const locName = hub?.geo?.village || district;

  const ins = await pool.query(
    `INSERT INTO market_listings (seller_name, seller_phone, seller_whatsapp, title, category, price, unit, pincode, district, location_name, status)
     VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, 'active')
     RETURNING *`,
    [sellerName, clean10, String(title).trim(), category, Number(price) || 0, unit, pincode, district, locName]
  );
  return ins.rows[0];
}

/**
 * Reads & stores digital family vault proofs cleanly in PostgreSQL JSONB
 */
async function getFamilyVault(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return [];
  const res = await pool.query(`SELECT context->'vault' AS vault FROM whatsapp_sessions WHERE phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] }));
  return Array.isArray(res.rows[0]?.vault) ? res.rows[0].vault : [];
}

async function addFamilyVaultDoc({ phone, doc_type, doc_number, notes = '' }) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10 || !doc_type || !doc_number) throw new Error('phone, doc_type and doc_number are required');
  const current = await getFamilyVault(clean10);
  const item = {
    id: `vault_${Date.now()}`,
    doc_type: String(doc_type).trim(),
    doc_number: String(doc_number).trim(),
    notes: String(notes || '').trim(),
    added_at: new Date().toISOString(),
  };
  const updated = [item, ...current].slice(0, 30);
  await pool.query(
    `INSERT INTO whatsapp_sessions (phone, step, active_hub, context, updated_at)
     VALUES ($1, 'ready', 'family', jsonb_build_object('vault', $2::jsonb), NOW())
     ON CONFLICT (phone) DO UPDATE SET
       context = jsonb_set(COALESCE(whatsapp_sessions.context, '{}'::jsonb), '{vault}', $2::jsonb, true),
       updated_at = NOW()`,
    [clean10, JSON.stringify(updated)]
  );
  return { item, vault: updated };
}

/**
 * Switches active hub (family | student | agriculture | entrepreneur) and keeps role_id in sync.
 */
async function switchActiveHub(rawPhone, rawHub, rawRoleId = null) {
  const { clean10 } = normalizePhone(rawPhone);
  const roleHint = String(rawRoleId || rawHub || '').trim().toLowerCase();
  const isDriver = roleHint === 'driver' || roleHint === 'driveo';
  const hubId = isDriver ? 'entrepreneur' : normalizeHub(rawHub);
  const effectiveRoleId = isDriver ? 'driver' : (hubId === 'entrepreneur' ? 'entrepreneur' : hubId);
  const mainCat = isDriver ? 'Driver' : HUB_CONFIG[hubId].main_category;
  if (!clean10) return { hub: hubId, effective_role_id: effectiveRoleId, role_id: effectiveRoleId, main_category: mainCat };

  await pool.query(
    `UPDATE profiles
     SET active_hub = $1,
         main_category = $2,
         onboarding_answers = jsonb_set(COALESCE(onboarding_answers, '{}'::jsonb), '{role_id}', to_jsonb($4::text), true),
         updated_at = NOW()
     WHERE phone LIKE $3 OR whatsapp LIKE $3`,
    [hubId, mainCat, `%${clean10}%`, effectiveRoleId]
  ).catch(() => {});

  await pool.query(
    `UPDATE families SET active_hub = $1, updated_at = NOW() WHERE head_phone = $2`,
    [hubId, clean10]
  ).catch(() => {});

  return { hub: hubId, role_id: effectiveRoleId, effective_role_id: effectiveRoleId, main_category: mainCat, meta: HUB_CONFIG[hubId] };
}

/**
 * Returns 1 instant MCQ from edu_question_bank (30,145 questions already in supro_db)
 */
async function getInstantQuizQuestion(examFilter = null) {
  try {
    const boundsRes = await pool.query(
      `SELECT COALESCE(MIN(sequence_number), 1) AS min_seq, COALESCE(MAX(sequence_number), 30500) AS max_seq FROM edu_question_bank`
    );
    const minSeq = Number(boundsRes.rows[0]?.min_seq || 1);
    const maxSeq = Number(boundsRes.rows[0]?.max_seq || 30500);
    const pivotSeq = minSeq + Math.floor(Math.random() * Math.max(1, maxSeq - minSeq));
    const filterVal = examFilter ? `%${examFilter}%` : null;

    let res = await pool.query(
      `SELECT id, subject, topic, difficulty, exam_category, question_text, question_text_ta,
              options, options_ta, correct_option, explanation, explanation_ta
       FROM edu_question_bank
       WHERE ($1::text IS NULL OR exam_category ILIKE $1 OR subject ILIKE $1)
         AND sequence_number >= $2
       ORDER BY sequence_number ASC
       LIMIT 1`,
      [filterVal, pivotSeq]
    );
    if (res.rows.length === 0) {
      res = await pool.query(
        `SELECT id, subject, topic, difficulty, exam_category, question_text, question_text_ta,
                options, options_ta, correct_option, explanation, explanation_ta
         FROM edu_question_bank
         WHERE ($1::text IS NULL OR exam_category ILIKE $1 OR subject ILIKE $1)
         ORDER BY sequence_number ASC
         LIMIT 1`,
        [filterVal]
      );
    }
    return res.rows[0] || null;
  } catch (err) {
    console.warn('[QUIZ FETCH WARN]', err.message);
    return null;
  }
}

module.exports = {
  HUB_CONFIG,
  normalizeHub,
  getLocalPincodeServices,
  quickSetupUserAndFamily,
  getFamilyHub,
  addFamilyMember,
  updateFamilyMember,
  switchActiveHub,
  getInstantQuizQuestion,
  publishLocalDeal,
  getFamilyVault,
  addFamilyVaultDoc,
};
