const axios = require('axios');
const { pool } = require('../db');
const tnData = require('../data/tn_districts.json');

const DISTRICT_BY_NAME = new Map();
for (const d of tnData.districts) {
  DISTRICT_BY_NAME.set(d.district.toLowerCase(), d);
}

// Fast in-memory pincode cache (bounded for 10,000-20,000+ MAU)
const PINCODE_CACHE = new Map();
const MAX_PINCODE_CACHE = 5000;

function setPincodeCache(key, value) {
  if (PINCODE_CACHE.size >= MAX_PINCODE_CACHE && !PINCODE_CACHE.has(key)) {
    const oldestKey = PINCODE_CACHE.keys().next().value;
    if (oldestKey !== undefined) PINCODE_CACHE.delete(oldestKey);
  }
  PINCODE_CACHE.set(key, value);
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  const clean10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const waPhone = clean10.length === 10 ? `91${clean10}` : digits;
  return { clean10, waPhone };
}

/**
 * Generates deduplicated exact-match phone variants so PostgreSQL uses B-tree indexes
 * instead of slow leading-wildcard LIKE '%...' full table scans.
 */
function getPhoneVariants(raw) {
  const rawStr = String(raw || '').trim();
  const { clean10, waPhone } = normalizePhone(rawStr);
  const candidates = [
    rawStr,
    clean10,
    waPhone,
    clean10.length === 10 ? `+91${clean10}` : '',
  ].filter(Boolean);
  return Array.from(new Set(candidates));
}

/**
 * Fast indexed profile lookup with automatic legacy LIKE fallback for non-normalized rows.
 */
async function findProfileByPhone(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;
  const variants = getPhoneVariants(rawPhone);
  const exactRes = await pool.query(
    `SELECT * FROM profiles
     WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])
     ORDER BY (family_id IS NOT NULL) DESC, (pin_hash IS NOT NULL) DESC, updated_at DESC NULLS LAST
     LIMIT 1`,
    [variants]
  );
  if (exactRes.rows[0]) return exactRes.rows[0];

  const fallbackRes = await pool.query(
    `SELECT * FROM profiles
     WHERE phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2
     ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
    [`%${clean10}%`, `%91${clean10}%`]
  );
  return fallbackRes.rows[0] || null;
}

/**
 * Fast indexed driver lookup with automatic legacy LIKE fallback.
 */
async function findDriverByPhone(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;
  const variants = getPhoneVariants(rawPhone);
  const exactRes = await pool.query(
    `SELECT * FROM drivers
     WHERE phone = ANY($1::text[]) OR phone_number = ANY($1::text[]) OR mobile_number = ANY($1::text[]) OR whatsapp_number = ANY($1::text[])
     LIMIT 1`,
    [variants]
  ).catch(() => ({ rows: [] }));
  if (exactRes.rows[0]) return exactRes.rows[0];

  const fallbackRes = await pool.query(
    `SELECT * FROM drivers
     WHERE phone LIKE $1 OR mobile_number LIKE $1 OR whatsapp_number LIKE $1
     LIMIT 1`,
    [`%${clean10}%`]
  ).catch(() => ({ rows: [] }));
  return fallbackRes.rows[0] || null;
}

function findDistrictInfo(name) {
  if (!name) return null;
  const low = String(name).trim().toLowerCase();
  if (DISTRICT_BY_NAME.has(low)) return DISTRICT_BY_NAME.get(low);
  for (const [k, v] of DISTRICT_BY_NAME.entries()) {
    if (low.includes(k) || k.includes(low)) return v;
  }
  return null;
}

function nearestDistrictByCoords(lat, lng) {
  let best = tnData.districts[2]; // Chennai fallback
  let bestDist = Infinity;
  for (const d of tnData.districts) {
    const dLat = lat - d.lat;
    const dLon = lng - d.lon;
    const distSq = dLat * dLat + dLon * dLon;
    if (distSq < bestDist) {
      bestDist = distSq;
      best = d;
    }
  }
  return best;
}

function buildLocationLabel({ village, area, taluk, district, state, pincode }) {
  const seen = new Set();
  const parts = [];
  for (const raw of [area || village, taluk, district, state, pincode]) {
    const s = String(raw || '').trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    parts.push(s);
  }
  return parts.join(', ');
}

function buildFullAddress({ full_address, village, area, taluk, district, state, pincode, country }) {
  if (full_address && String(full_address).trim().length > 8) {
    return String(full_address).trim();
  }
  const core = buildLocationLabel({ village, area, taluk, district, state });
  const pin = String(pincode || '').trim();
  const ctry = String(country || 'India').trim();
  return [core, pin ? `- ${pin}` : '', ctry].filter(Boolean).join(', ').replace(', - ', ' - ');
}

/**
 * Resolve any 6-digit Indian/Tamil Nadu pincode using:
 * 1) In-memory cache -> 2) tn_pincodes table -> 3) India Post API -> 4) TN prefix fallback
 */
async function resolvePincode(rawPincode) {
  const pincode = String(rawPincode || '').replace(/\D/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(pincode)) {
    return null;
  }

  if (PINCODE_CACHE.has(pincode)) {
    return PINCODE_CACHE.get(pincode);
  }

  // Check DB cache
  try {
    const dbRes = await pool.query('SELECT * FROM tn_pincodes WHERE pincode = $1 LIMIT 1', [pincode]);
    if (dbRes.rows.length > 0) {
      const row = dbRes.rows[0];
      const dInfo = findDistrictInfo(row.district);
      const enriched = {
        matched: true,
        source: 'db',
        pincode: row.pincode,
        area: row.village || row.district,
        village: row.village || row.district,
        taluk: row.taluk || row.block || row.district,
        city: row.district,
        district: row.district,
        district_ta: dInfo?.district_ta || row.district,
        state: row.state || 'Tamil Nadu',
        country: row.country || 'India',
        latitude: row.latitude ?? dInfo?.lat ?? 13.0827,
        longitude: row.longitude ?? dInfo?.lon ?? 80.2707,
        collector_email: dInfo?.collector_email || null,
      };
      enriched.location_label = buildLocationLabel(enriched);
      enriched.full_address = buildFullAddress(enriched);
      setPincodeCache(pincode, enriched);
      return enriched;
    }
  } catch (err) {
    console.warn('[GEO DB READ WARN]', err.message);
  }

  // Live India Post lookup (returns exact Post Office, Block/Taluk, District, State)
  let resolved = null;
  try {
    const resp = await axios.get(`https://api.postalpincode.in/pincode/${pincode}`, { timeout: 3500 });
    const entry = Array.isArray(resp.data) ? resp.data[0] : null;
    if (entry?.Status === 'Success' && Array.isArray(entry.PostOffice) && entry.PostOffice.length > 0) {
      const po = entry.PostOffice[0];
      const dInfo = findDistrictInfo(po.District);
      const district = dInfo?.district || po.District || 'Tamil Nadu';
      const taluk = (po.Block && po.Block !== 'NA' ? po.Block : po.Division) || district;
      const village = po.Name || taluk;
      const state = po.State || 'Tamil Nadu';
      const country = po.Country || 'India';
      const lat = tnData.featured_pincodes[pincode]?.lat ?? dInfo?.lat ?? 13.0827;
      const lon = tnData.featured_pincodes[pincode]?.lon ?? dInfo?.lon ?? 80.2707;

      const postOffices = entry.PostOffice.map((p) => p.Name).filter(Boolean).slice(0, 10);
      resolved = {
        matched: true,
        source: 'india_post',
        pincode,
        area: village,
        village,
        taluk,
        city: district,
        district,
        district_ta: dInfo?.district_ta || district,
        state,
        country,
        latitude: lat,
        longitude: lon,
        post_offices: postOffices,
        collector_email: dInfo?.collector_email || null,
      };
    }
  } catch (err) {
    console.warn('[GEO POSTAL API WARN]', pincode, err.message);
  }

  // Offline / featured / TN 3-digit prefix fallback
  if (!resolved) {
    const featured = tnData.featured_pincodes[pincode];
    const prefixDistrict = featured?.district || tnData.prefix3[pincode.slice(0, 3)];
    const dInfo = findDistrictInfo(prefixDistrict) || tnData.districts.find((d) => d.hq_pincode === pincode);
    if (dInfo) {
      resolved = {
        matched: !!featured || dInfo.hq_pincode === pincode,
        source: featured ? 'featured' : 'prefix_fallback',
        pincode,
        area: featured?.village || dInfo.district,
        village: featured?.village || dInfo.district,
        taluk: featured?.taluk || dInfo.district,
        city: dInfo.district,
        district: dInfo.district,
        district_ta: dInfo.district_ta,
        state: 'Tamil Nadu',
        country: 'India',
        latitude: featured?.lat ?? dInfo.lat,
        longitude: featured?.lon ?? dInfo.lon,
        collector_email: dInfo.collector_email,
      };
    }
  }

  if (resolved) {
    resolved.location_label = buildLocationLabel(resolved);
    resolved.full_address = buildFullAddress(resolved);
    setPincodeCache(pincode, resolved);
    // Persist into tn_pincodes asynchronously for sub-5ms repeat lookups
    pool.query(
      `INSERT INTO tn_pincodes (pincode, district, taluk, block, village, state, country, latitude, longitude, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (pincode) DO UPDATE SET
         district = EXCLUDED.district,
         taluk = EXCLUDED.taluk,
         village = EXCLUDED.village,
         latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude,
         updated_at = NOW()`,
      [resolved.pincode, resolved.district, resolved.taluk, resolved.taluk, resolved.village, resolved.state, resolved.country, resolved.latitude, resolved.longitude]
    ).catch(() => {});
  }

  return resolved;
}

/**
 * Reverse-geocode GPS pin (from WhatsApp Location Pin or Browser/Mobile GPS)
 * into full Tamil Nadu postal geography + pincode.
 */
async function resolveCoordinates(rawLat, rawLng) {
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  let geo = null;
  try {
    const resp = await axios.get('https://nominatim.openstreetmap.org/reverse', {
      params: { format: 'jsonv2', lat, lon: lng, zoom: 18, addressdetails: 1 },
      headers: { 'User-Agent': 'SuprO-Makkal-SuperApp/1.0 (https://api.aisology.win)' },
      timeout: 4000,
    });
    const addr = resp.data?.address || {};
    const rawPost = String(addr.postcode || '').replace(/\D/g, '').slice(0, 6);
    const pinResolved = /^\d{6}$/.test(rawPost) ? await resolvePincode(rawPost) : null;

    const districtRaw = addr.state_district || addr.city_district || addr.city || pinResolved?.district;
    const dInfo = findDistrictInfo(districtRaw) || nearestDistrictByCoords(lat, lng);

    const village = addr.village || addr.suburb || addr.hamlet || addr.town || addr.city || pinResolved?.village || dInfo.district;
    const taluk = addr.county || addr.municipality || pinResolved?.taluk || dInfo.district;

    geo = {
      matched: true,
      source: 'gps_nominatim',
      pincode: pinResolved?.pincode || (/^\d{6}$/.test(rawPost) ? rawPost : dInfo.hq_pincode),
      area: village,
      village,
      taluk,
      city: dInfo.district,
      district: dInfo.district,
      district_ta: dInfo.district_ta,
      state: addr.state || 'Tamil Nadu',
      country: addr.country || 'India',
      latitude: lat,
      longitude: lng,
      full_address: resp.data?.display_name || '',
      collector_email: dInfo.collector_email,
    };
  } catch (err) {
    console.warn('[GEO NOMINATIM WARN]', err.message);
  }

  if (!geo) {
    const nearest = nearestDistrictByCoords(lat, lng);
    geo = {
      matched: false,
      source: 'gps_nearest_district',
      pincode: nearest.hq_pincode,
      area: nearest.district,
      village: nearest.district,
      taluk: nearest.district,
      city: nearest.district,
      district: nearest.district,
      district_ta: nearest.district_ta,
      state: 'Tamil Nadu',
      country: 'India',
      latitude: lat,
      longitude: lng,
      collector_email: nearest.collector_email,
    };
  }

  geo.location_label = buildLocationLabel(geo);
  geo.full_address = buildFullAddress(geo);
  return geo;
}

module.exports = {
  normalizePhone,
  getPhoneVariants,
  findProfileByPhone,
  findDriverByPhone,
  resolvePincode,
  resolveCoordinates,
  findDistrictInfo,
  TN_DISTRICTS: tnData.districts,
};
