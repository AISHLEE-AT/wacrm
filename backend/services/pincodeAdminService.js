const { pool } = require('../db');
const { normalizePhone, resolvePincode } = require('./geo');
const { quickSetupUserAndFamily } = require('./familyService');
const { sendWhatsAppMessage, sendInteractiveButtons } = require('./whatsapp');

const ROOT_APP_ADMINS = new Set(['9486335870', '6381029380']);

function normalizeRole(role = '') {
  const s = String(role || '').trim().toLowerCase();
  if (['app_admin', 'super_admin', 'superadmin', 'root_admin'].includes(s)) return 'app_admin';
  if (['pincode_admin', 'pin_admin', 'admin'].includes(s)) return 'pincode_admin';
  return 'pincode_manager';
}

function normalizePincodeScope(pincode = '') {
  const s = String(pincode || '').trim().toUpperCase();
  if (!s || s === 'ALL' || s === '*') return 'ALL';
  const d = s.replace(/\D/g, '');
  if (d.length === 6) return d;
  throw new Error('Pincode must be a valid 6-digit number or "ALL"');
}

function normalizeSector(sector = '') {
  const s = String(sector || '').trim().toLowerCase();
  if (['family', 'business', 'student', 'agriculture', 'civic'].includes(s)) return s;
  return 'all';
}

async function getStaffAuthority(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) {
    return { phone: '', is_app_admin: false, is_pincode_admin: false, is_staff: false, managed_pincodes: [], roles: [] };
  }

  const r = await pool.query(
    `SELECT id, phone, role, pincode, sector, display_name, assigned_by_phone, active, created_at
     FROM public.pincode_staff_roles
     WHERE phone = $1 AND active = TRUE
     ORDER BY CASE role WHEN 'app_admin' THEN 1 WHEN 'pincode_admin' THEN 2 ELSE 3 END, created_at ASC`,
    [clean10]
  ).catch(() => ({ rows: [] }));

  const roles = r.rows || [];
  const isRoot = ROOT_APP_ADMINS.has(clean10);
  const isAppAdmin = isRoot || roles.some((x) => x.role === 'app_admin' && x.pincode === 'ALL');
  const isPincodeAdmin = isAppAdmin || roles.some((x) => x.role === 'pincode_admin');
  const isStaff = isAppAdmin || roles.length > 0;
  const managedPincodes = isAppAdmin
    ? ['ALL']
    : [...new Set(roles.map((x) => x.pincode))];

  return {
    phone: clean10,
    is_root: isRoot,
    is_app_admin: isAppAdmin,
    is_pincode_admin: isPincodeAdmin,
    is_staff: isStaff,
    managed_pincodes: managedPincodes,
    highest_role: isAppAdmin ? 'app_admin' : isPincodeAdmin ? 'pincode_admin' : isStaff ? 'pincode_manager' : 'user',
    roles,
  };
}

function canManagePincode(authority, targetPincode, requiredMinLevel = 'pincode_manager') {
  if (!authority || !authority.is_staff) return false;
  if (authority.is_app_admin) return true;
  const cleanPin = String(targetPincode || '').trim().toUpperCase();
  if (!cleanPin) return false;

  const allowedLevels = requiredMinLevel === 'pincode_admin'
    ? new Set(['app_admin', 'pincode_admin'])
    : new Set(['app_admin', 'pincode_admin', 'pincode_manager']);

  return (authority.roles || []).some(
    (r) => r.active !== false && allowedLevels.has(r.role) && (r.pincode === 'ALL' || r.pincode === cleanPin)
  );
}

async function logPincodeAudit({ actor_phone, actor_role, pincode, action, target_phone = null, details = {} }) {
  try {
    await pool.query(
      `INSERT INTO public.pincode_audit_logs (actor_phone, actor_role, pincode, action, target_phone, details)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [actor_phone, actor_role, pincode || 'ALL', action, target_phone, JSON.stringify(details || {})]
    );
  } catch (err) {
    console.warn('[PINCODE AUDIT WARN]', err.message);
  }
}

async function appointPincodeStaff({
  actorPhone,
  targetPhone,
  role = 'pincode_manager',
  pincode = 'ALL',
  sector = 'all',
  displayName = '',
  notifyWhatsApp = true,
} = {}) {
  const actorAuth = await getStaffAuthority(actorPhone);
  if (!actorAuth.is_staff) throw new Error('Unauthorized: Not an App Admin or Pincode Admin');

  const { clean10: target10 } = normalizePhone(targetPhone || '');
  if (!target10 || target10.length !== 10) throw new Error('Valid 10-digit target cell number is required');

  const cleanRole = normalizeRole(role);
  const cleanPin = normalizePincodeScope(pincode);
  const cleanSector = normalizeSector(sector);

  if (cleanRole === 'app_admin' || cleanPin === 'ALL' || cleanRole === 'pincode_admin') {
    if (!actorAuth.is_app_admin) {
      throw new Error('Only App Super Admin (9486335870) can appoint App Admins or Pincode Admins');
    }
  } else if (!canManagePincode(actorAuth, cleanPin, 'pincode_admin')) {
    throw new Error(`Not authorized as Pincode Admin for ${cleanPin}`);
  }

  // Ensure target exists cleanly in users/profiles/families with pincode resolved
  if (cleanPin !== 'ALL') {
    await quickSetupUserAndFamily({
      phone: target10,
      full_name: displayName || undefined,
      pincode: cleanPin,
      role: cleanRole === 'pincode_manager' ? 'manager' : 'admin',
      hub_category: cleanSector === 'all' ? 'family' : cleanSector,
    }).catch(() => {});
  } else {
    await quickSetupUserAndFamily({
      phone: target10,
      full_name: displayName || undefined,
      role: 'admin',
    }).catch(() => {});
  }

  if (cleanPin !== 'ALL') {
    await resolvePincode(cleanPin).catch(() => null);
  }

  const resolvedName = displayName || `Staff ${target10.slice(-4)}`;
  const ins = await pool.query(
    `INSERT INTO public.pincode_staff_roles (phone, role, pincode, sector, display_name, assigned_by_phone, active, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, TRUE, NOW())
     ON CONFLICT (phone, pincode, role) DO UPDATE SET
       sector = EXCLUDED.sector,
       display_name = COALESCE(NULLIF(EXCLUDED.display_name, ''), public.pincode_staff_roles.display_name),
       assigned_by_phone = EXCLUDED.assigned_by_phone,
       active = TRUE,
       updated_at = NOW()
     RETURNING *`,
    [target10, cleanRole, cleanPin, cleanSector, resolvedName, actorAuth.phone]
  );

  // Reflect elevated status in users/profiles
  const userRoleLabel = cleanRole === 'pincode_manager' ? 'manager' : 'admin';
  await Promise.all([
    pool.query(`UPDATE public.profiles SET role = CASE WHEN role = 'admin' AND $2 = 'manager' THEN 'admin' ELSE $2 END, updated_at = NOW() WHERE phone = $1 OR whatsapp = $1`, [target10, userRoleLabel]).catch(() => {}),
    pool.query(`UPDATE public.users SET role = $2 WHERE phone_number = $1`, [target10, userRoleLabel]).catch(() => {}),
  ]);

  await logPincodeAudit({
    actor_phone: actorAuth.phone,
    actor_role: actorAuth.highest_role,
    pincode: cleanPin,
    action: `appoint_${cleanRole}`,
    target_phone: target10,
    details: { sector: cleanSector, display_name: resolvedName },
  });

  if (notifyWhatsApp) {
    const welcome =
      `🛡️ *AISOLOGY Pincode Authority Appointed!*\n\n` +
      `👤 *Staff:* +91 ${target10}\n` +
      `🏅 *Role:* *${cleanRole.replace('_', ' ').toUpperCase()}*\n` +
      `📍 *Assigned Pincode:* *${cleanPin}*\n` +
      `🏷️ *Sector:* ${cleanSector}\n` +
      `✍️ *Appointed By:* +91 ${actorAuth.phone}\n\n` +
      `Send *ADMIN* or *PINCODE REPORT ${cleanPin === 'ALL' ? '' : cleanPin}* anytime to manage all operations cleanly!`;
    await sendInteractiveButtons(`91${target10}`, welcome, [
      { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
      { id: 'adm_pending', title: '✅ Pending Verifs' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]).catch(() => {});
  }

  return ins.rows[0];
}

async function revokePincodeStaff({ actorPhone, targetPhone, pincode = 'ALL', role = '' } = {}) {
  const actorAuth = await getStaffAuthority(actorPhone);
  const { clean10: target10 } = normalizePhone(targetPhone || '');
  if (!target10) throw new Error('Valid 10-digit target phone required');
  if (ROOT_APP_ADMINS.has(target10) && target10 === '9486335870') {
    throw new Error('Cannot revoke fixed root App Super Admin (9486335870)');
  }
  const cleanPin = normalizePincodeScope(pincode);
  if (!actorAuth.is_app_admin && !canManagePincode(actorAuth, cleanPin, 'pincode_admin')) {
    throw new Error('Not authorized to revoke staff on this pincode');
  }

  const params = [target10, cleanPin];
  let sql = `UPDATE public.pincode_staff_roles SET active = FALSE, updated_at = NOW() WHERE phone = $1 AND ($2 = 'ALL' OR pincode = $2)`;
  if (role) {
    params.push(normalizeRole(role));
    sql += ` AND role = $3`;
  }
  sql += ` RETURNING *`;
  const upd = await pool.query(sql, params);

  await logPincodeAudit({
    actor_phone: actorAuth.phone,
    actor_role: actorAuth.highest_role,
    pincode: cleanPin,
    action: 'revoke_staff',
    target_phone: target10,
    details: { count: upd.rowCount, role: role || 'any' },
  });

  return { revoked_count: upd.rowCount, revoked: upd.rows };
}

async function listPincodeStaff({ actorPhone, pincode = '' } = {}) {
  const actorAuth = await getStaffAuthority(actorPhone);
  if (!actorAuth.is_staff) throw new Error('Unauthorized');
  const cleanPin = pincode ? normalizePincodeScope(pincode) : '';
  if (cleanPin && cleanPin !== 'ALL' && !canManagePincode(actorAuth, cleanPin, 'pincode_manager')) {
    throw new Error(`No access to pincode ${cleanPin}`);
  }

  const params = [];
  let whereSql = `WHERE active = TRUE`;
  if (cleanPin && cleanPin !== 'ALL') {
    params.push(cleanPin);
    whereSql += ` AND (pincode = $1 OR pincode = 'ALL')`;
  } else if (!actorAuth.is_app_admin) {
    params.push(actorAuth.managed_pincodes);
    whereSql += ` AND pincode = ANY($1::text[])`;
  }

  const r = await pool.query(
    `SELECT * FROM public.pincode_staff_roles ${whereSql} ORDER BY CASE role WHEN 'app_admin' THEN 1 WHEN 'pincode_admin' THEN 2 ELSE 3 END, pincode ASC, created_at DESC`,
    params
  );
  return r.rows;
}

/**
 * Privacy-safe aggregate classified counts per 6-digit pincode (for Web OS header & citizen preview).
 */
async function getPublicPincodeOverviewStats(rawPin = '') {
  const cleanPin = String(rawPin || '').replace(/\D/g, '').slice(0, 6);
  const pinFilter = cleanPin.length === 6 ? cleanPin : null;
  if (!pinFilter) return null;

  const [geoRes, countsRes] = await Promise.all([
    pool.query(`SELECT pincode, district, taluk, village FROM public.tn_pincodes WHERE pincode = $1 LIMIT 1`, [pinFilter]).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT
        (SELECT COUNT(*) FROM public.families WHERE pincode = $1) AS families_cnt,
        (SELECT COUNT(*) FROM public.profiles WHERE pincode = $1) AS users_cnt,
        (SELECT COUNT(*) FROM public.business_profiles WHERE pincode = $1 AND active = TRUE) AS businesses_cnt,
        (SELECT COUNT(*) FROM public.market_listings WHERE pincode = $1 AND status = 'active') AS listings_cnt,
        (SELECT COUNT(*) FROM public.rento_machinery WHERE pincode = $1) AS machinery_cnt,
        (SELECT COUNT(*) FROM public.drivers WHERE pincode = $1) AS drivers_cnt,
        (SELECT COUNT(*) FROM public.tuto_student_profiles WHERE pincode = $1) AS students_cnt,
        (SELECT COUNT(*) FROM public.pincode_staff_roles WHERE (pincode = $1 OR pincode = 'ALL') AND active = TRUE) AS admins_cnt`,
      [pinFilter]
    ),
  ]);

  return {
    pincode: pinFilter,
    geo: geoRes.rows[0] || null,
    ...(countsRes.rows[0] || {}),
  };
}

/**
 * Full Classified Pincode Ops Dashboard for App Admin (all pincodes) / Pincode Admin / Pincode Manager (their pincodes).
 */
async function getClassifiedPincodeSnapshot({ actorPhone, pincode = '' } = {}) {
  const authority = await getStaffAuthority(actorPhone);
  if (!authority.is_staff) throw new Error('Staff or Admin login required');

  let targetPin = pincode ? normalizePincodeScope(pincode) : (authority.is_app_admin ? 'ALL' : authority.managed_pincodes[0]);
  if (targetPin !== 'ALL' && !canManagePincode(authority, targetPin, 'pincode_manager')) {
    throw new Error(`Not authorized for pincode ${targetPin}`);
  }

  // 1. Cross-Pincode Classified Matrix (filtered strictly to actor's scope)
  const matrixScopePins = authority.is_app_admin ? null : authority.managed_pincodes;
  const matrixRes = await pool.query(
    `WITH all_pins AS (
       SELECT pincode FROM public.profiles WHERE pincode ~ '^\\d{6}$'
       UNION SELECT pincode FROM public.families WHERE pincode ~ '^\\d{6}$'
       UNION SELECT pincode FROM public.business_profiles WHERE pincode ~ '^\\d{6}$'
       UNION SELECT pincode FROM public.market_listings WHERE pincode ~ '^\\d{6}$'
       UNION SELECT pincode FROM public.pincode_staff_roles WHERE pincode ~ '^\\d{6}$' AND active = TRUE
     )
     SELECT ap.pincode,
       COALESCE(g.district, (SELECT district FROM public.profiles p2 WHERE p2.pincode = ap.pincode LIMIT 1), 'Tamil Nadu') AS district,
       COALESCE(g.village, (SELECT village FROM public.profiles p3 WHERE p3.pincode = ap.pincode LIMIT 1), '') AS village,
       (SELECT COUNT(*) FROM public.families f WHERE f.pincode = ap.pincode) AS families_cnt,
       (SELECT COUNT(*) FROM public.profiles p WHERE p.pincode = ap.pincode) AS users_cnt,
       (SELECT COUNT(*) FROM public.business_profiles b WHERE b.pincode = ap.pincode) AS businesses_cnt,
       (SELECT COUNT(*) FROM public.business_profiles b WHERE b.pincode = ap.pincode AND b.is_verified = TRUE) AS verified_biz_cnt,
       (SELECT COUNT(*) FROM public.market_listings m WHERE m.pincode = ap.pincode AND m.status = 'active') AS listings_cnt,
       (SELECT COUNT(*) FROM public.shop_orders o WHERE o.pincode = ap.pincode) AS orders_cnt,
       (SELECT COUNT(*) FROM public.citizen_petitions cp WHERE cp.pincode = ap.pincode) AS petitions_cnt,
       (SELECT COUNT(*) FROM public.drivers d WHERE d.pincode = ap.pincode) AS drivers_cnt,
       (SELECT COUNT(*) FROM public.pincode_staff_roles sr WHERE sr.pincode = ap.pincode AND sr.active = TRUE) AS staff_cnt
     FROM all_pins ap
     LEFT JOIN public.tn_pincodes g ON g.pincode = ap.pincode
     WHERE ($1::text[] IS NULL OR ap.pincode = ANY($1::text[]))
     ORDER BY families_cnt DESC, businesses_cnt DESC, ap.pincode ASC`,
    [matrixScopePins]
  );

  const isAllTarget = targetPin === 'ALL';
  const pinWhere = isAllTarget
    ? `($1::text[] IS NULL OR pincode = ANY($1::text[]))`
    : `pincode = $1::text`;
  const scopeParams = isAllTarget ? [matrixScopePins] : [targetPin];
  const staffSql = isAllTarget
    ? `SELECT * FROM public.pincode_staff_roles WHERE active = TRUE AND ($1::text[] IS NULL OR pincode = ANY($1::text[])) ORDER BY role, pincode, created_at DESC`
    : `SELECT * FROM public.pincode_staff_roles WHERE active = TRUE AND (pincode = $1::text OR pincode = 'ALL') ORDER BY role, created_at DESC`;

  const [usersRes, bizRes, ordersRes, petRes, staffRes, auditRes] = await Promise.all([
    pool.query(
      `SELECT id, full_name, phone, whatsapp, pincode, district, village, role, active_hub, main_category, upi_id, last_whatsapp_inbound_at
       FROM public.profiles WHERE ${pinWhere} ORDER BY updated_at DESC NULLS LAST LIMIT 50`,
      scopeParams
    ),
    pool.query(
      `SELECT id, owner_phone, owner_name, shop_name, category, services_offered, upi_id, pincode, district, village, is_verified, active, rating_avg, total_orders
       FROM public.business_profiles WHERE ${pinWhere} ORDER BY is_verified ASC, total_orders DESC LIMIT 50`,
      scopeParams
    ),
    pool.query(
      `SELECT order_no, order_type, buyer_phone, seller_phone, seller_name, item_title, total_amount, payment_status, utr_ref, pincode, created_at
       FROM public.shop_orders WHERE ${pinWhere} ORDER BY created_at DESC LIMIT 30`,
      scopeParams
    ),
    pool.query(
      `SELECT id, phone, pincode, district, tier_id, authority_name, subject, status, created_at
       FROM public.citizen_petitions WHERE ${pinWhere} ORDER BY created_at DESC LIMIT 30`,
      scopeParams
    ),
    pool.query(staffSql, scopeParams),
    pool.query(
      `SELECT * FROM public.pincode_audit_logs
       WHERE ($1::text = 'ALL' OR pincode = $1::text)
         AND ($2::text[] IS NULL OR pincode = ANY($2::text[]))
       ORDER BY created_at DESC LIMIT 25`,
      [targetPin, matrixScopePins]
    ),
  ]);

  return {
    authority,
    selected_pincode: targetPin,
    pincode_matrix: matrixRes.rows || [],
    classified: {
      users_and_families: usersRes.rows || [],
      businesses: bizRes.rows || [],
      orders: ordersRes.rows || [],
      petitions: petRes.rows || [],
      staff_roles: staffRes.rows || [],
      audit_logs: auditRes.rows || [],
    },
  };
}

async function moderateBusinessByStaff({ actorPhone, businessPhone, verify, active } = {}) {
  const authority = await getStaffAuthority(actorPhone);
  const { clean10 } = normalizePhone(businessPhone || '');
  if (!clean10) throw new Error('Valid business owner phone required');

  const bRes = await pool.query(`SELECT * FROM public.business_profiles WHERE owner_phone = $1 LIMIT 1`, [clean10]);
  const biz = bRes.rows[0];
  if (!biz) throw new Error('Business profile not found');
  if (!canManagePincode(authority, biz.pincode || 'ALL', 'pincode_manager')) {
    throw new Error(`No authority on pincode ${biz.pincode}`);
  }

  const upd = await pool.query(
    `UPDATE public.business_profiles
     SET is_verified = COALESCE($2, is_verified),
         active = COALESCE($3, active),
         updated_at = NOW()
     WHERE owner_phone = $1
     RETURNING *`,
    [clean10, typeof verify === 'boolean' ? verify : null, typeof active === 'boolean' ? active : null]
  );

  await logPincodeAudit({
    actor_phone: authority.phone,
    actor_role: authority.highest_role,
    pincode: biz.pincode || 'ALL',
    action: verify === true ? 'verify_business' : active === false ? 'suspend_business' : 'update_business',
    target_phone: clean10,
    details: { shop_name: biz.shop_name, is_verified: upd.rows[0].is_verified, active: upd.rows[0].active },
  });

  if (verify === true) {
    sendWhatsAppMessage(
      `91${clean10}`,
      `✅ *Verified Badge Approved!*\nYour shop *${biz.shop_name}* (${biz.pincode || 'TN'}) is now Verified by AISOLOGY Pincode Operations (+91 ${authority.phone}).`
    ).catch(() => {});
  }

  return upd.rows[0];
}

async function updatePetitionByStaff({ actorPhone, petitionId, status = 'ESCALATED', note = '' } = {}) {
  const authority = await getStaffAuthority(actorPhone);
  const pRes = await pool.query(`SELECT * FROM public.citizen_petitions WHERE id::text = $1 LIMIT 1`, [petitionId]);
  const pet = pRes.rows[0];
  if (!pet) throw new Error('Petition not found');
  if (!canManagePincode(authority, pet.pincode || 'ALL', 'pincode_manager')) {
    throw new Error(`No authority on pincode ${pet.pincode}`);
  }

  const cleanStatus = ['DRAFTED', 'SUBMITTED', 'ESCALATED', 'RESOLVED'].includes(String(status).toUpperCase())
    ? String(status).toUpperCase()
    : 'ESCALATED';
  const upd = await pool.query(
    `UPDATE public.citizen_petitions SET status = $2 WHERE id = $1 RETURNING *`,
    [pet.id, cleanStatus]
  );

  await logPincodeAudit({
    actor_phone: authority.phone,
    actor_role: authority.highest_role,
    pincode: pet.pincode || 'ALL',
    action: `petition_${cleanStatus.toLowerCase()}`,
    target_phone: pet.phone,
    details: { petition_id: pet.id, subject: pet.subject, note },
  });

  if (pet.phone) {
    sendWhatsAppMessage(
      `91${pet.phone}`,
      `📢 *Petition Status Update (${pet.pincode || 'TN'})*\n📜 *${pet.subject}*\nStatus: *${cleanStatus}* (by Pincode Desk +91 ${authority.phone})${note ? `\n💬 Note: ${note}` : ''}`
    ).catch(() => {});
  }

  return upd.rows[0];
}

async function sendPincodeBroadcast({ actorPhone, pincode, message } = {}) {
  const authority = await getStaffAuthority(actorPhone);
  const cleanPin = normalizePincodeScope(pincode);
  if (!canManagePincode(authority, cleanPin, 'pincode_admin')) {
    throw new Error(`Only Pincode Admin or App Super Admin (9486335870) can broadcast to ${cleanPin}`);
  }
  const cleanMsg = String(message || '').trim();
  if (cleanMsg.length < 3) throw new Error('Broadcast message too short');

  const recRes = await pool.query(
    `SELECT COALESCE(NULLIF(whatsapp, ''), phone) AS wa_phone
     FROM public.profiles
     WHERE ($1 = 'ALL' OR pincode = $1)
       AND last_whatsapp_inbound_at >= NOW() - INTERVAL '23 hours 40 minutes'
       AND LENGTH(REGEXP_REPLACE(COALESCE(whatsapp, phone, ''), '\\D', '', 'g')) >= 10
     LIMIT 25`,
    [cleanPin]
  );

  let sentCount = 0;
  const formatted = `📢 *AISOLOGY Pincode Desk (${cleanPin}) Notice*\n\n${cleanMsg}\n\n_Issued by Pincode Authority (+91 ${authority.phone})_`;
  for (const r of recRes.rows) {
    const out = await sendWhatsAppMessage(r.wa_phone, formatted).catch(() => ({ success: false }));
    if (out?.success) sentCount += 1;
  }

  await logPincodeAudit({
    actor_phone: authority.phone,
    actor_role: authority.highest_role,
    pincode: cleanPin,
    action: 'pincode_broadcast',
    details: { eligible: recRes.rows.length, sent: sentCount, preview: cleanMsg.slice(0, 120) },
  });

  return { pincode: cleanPin, eligible: recRes.rows.length, sent: sentCount };
}

// ─── VIRTUAL AREA SERVICE ROLES & 1 PAM PER 100 USERS CAPACITY ENGINE ──────────
const VIRTUAL_AREA_ROLES = [
  { role_type: 'PAM', prefix: 'VPAM', appointedPrefix: 'PAM', label: 'Virtual Pin Code Area Manager', capacity: 100 },
  { role_type: 'TUTOR_SME', prefix: 'VTUT', appointedPrefix: 'TUT', label: 'Virtual Academic & Coaching SME', capacity: 250 },
  { role_type: 'AGRI_COORDINATOR', prefix: 'VAGR', appointedPrefix: 'AGR', label: 'Virtual Farmer Produce Coordinator', capacity: 200 },
  { role_type: 'VENDOR_LIAISON', prefix: 'VVND', appointedPrefix: 'VND', label: 'Virtual Shop Vendor Liaison', capacity: 200 },
  { role_type: 'DIET_ADVISOR', prefix: 'VDIET', appointedPrefix: 'DIET', label: 'Virtual Family Diet & Wellness Advisor', capacity: 300 },
  { role_type: 'DELIVERY_SUPPORT', prefix: 'VDLV', appointedPrefix: 'DLV', label: 'Virtual Local Delivery Coordinator', capacity: 200 },
];

async function ensureVirtualPinRoles(rawPincode) {
  const cleanPin = normalizePincodeScope(rawPincode);
  if (cleanPin === 'ALL') return [];
  await resolvePincode(cleanPin).catch(() => null);

  for (const r of VIRTUAL_AREA_ROLES) {
    const code = `${r.prefix}-${cleanPin}-01`;
    await pool.query(
      `INSERT INTO public.pin_area_service_slots (
         pincode, role_type, slot_number, capacity_limit, assigned_count,
         service_person_code, is_virtual, person_name, kyc_status, notes
       ) VALUES ($1, $2, 1, $3, 0, $4, TRUE, $5, 'virtual_seeded', $6)
       ON CONFLICT (pincode, role_type, slot_number) DO NOTHING`,
      [
        cleanPin,
        r.role_type,
        r.capacity,
        code,
        `${r.label} (${cleanPin} Slot 1)`,
        'Auto-seeded virtual area service role awaiting HQ Admin appointment.',
      ]
    );
  }

  const res = await pool.query(
    `SELECT * FROM public.pin_area_service_slots WHERE pincode = $1 ORDER BY role_type ASC, slot_number ASC`,
    [cleanPin]
  );
  return res.rows;
}

async function allocatePamSlotForUser(rawPincode, userPhone = '') {
  const cleanPin = normalizePincodeScope(rawPincode);
  if (cleanPin === 'ALL') return null;
  await ensureVirtualPinRoles(cleanPin);

  const cntRes = await pool.query(
    `SELECT COUNT(*) AS cnt FROM public.profiles WHERE pincode = $1`,
    [cleanPin]
  );
  const totalUsers = Math.max(1, Number(cntRes.rows[0]?.cnt || 0));
  const requiredSlots = Math.max(1, Math.ceil(totalUsers / 100));

  let slotsRes = await pool.query(
    `SELECT * FROM public.pin_area_service_slots
     WHERE pincode = $1 AND role_type = 'PAM'
     ORDER BY slot_number ASC`,
    [cleanPin]
  );
  let pamSlots = slotsRes.rows || [];

  while (pamSlots.length < requiredSlots) {
    const nextNum = pamSlots.length + 1;
    const code = `VPAM-${cleanPin}-${String(nextNum).padStart(2, '0')}`;
    const ins = await pool.query(
      `INSERT INTO public.pin_area_service_slots (
         pincode, role_type, slot_number, capacity_limit, assigned_count,
         service_person_code, is_virtual, person_name, kyc_status, notes
       ) VALUES ($1, 'PAM', $2, 100, 0, $3, TRUE, $4, 'virtual_seeded', $5)
       ON CONFLICT (pincode, role_type, slot_number) DO UPDATE SET updated_at = NOW()
       RETURNING *`,
      [
        cleanPin,
        nextNum,
        code,
        `Virtual Pin Code Area Manager (${cleanPin} Slot ${nextNum})`,
        `Auto-scaled 1:100 PAM capacity slot for users ${(nextNum - 1) * 100 + 1}-${nextNum * 100}.`,
      ]
    );
    pamSlots.push(ins.rows[0]);
  }

  const targetSlot = pamSlots.find((s) => Number(s.assigned_count || 0) < Number(s.capacity_limit || 100)) || pamSlots[pamSlots.length - 1];
  await pool.query(
    `UPDATE public.pin_area_service_slots SET assigned_count = LEAST(capacity_limit, assigned_count + 1), updated_at = NOW() WHERE id = $1`,
    [targetSlot.id]
  );

  if (userPhone) {
    const { clean10 } = normalizePhone(userPhone);
    if (clean10) {
      await Promise.all([
        pool.query(`UPDATE public.profiles SET assigned_pam_slot_id = $2 WHERE phone = $1 OR whatsapp = $1`, [clean10, targetSlot.id]).catch(() => {}),
        pool.query(`UPDATE public.families SET assigned_pam_slot_id = $2 WHERE head_phone = $1`, [clean10, targetSlot.id]).catch(() => {}),
      ]);
    }
  }
  return targetSlot;
}

async function appointPinRoleSlot({
  actorPhone,
  slotIdOrCode,
  personName,
  targetPhone,
  notes = '',
} = {}) {
  const actorAuth = await getStaffAuthority(actorPhone);
  if (!actorAuth.is_app_admin) {
    throw new Error('Only HQ App Super Admin (9486335870) can appoint Pin Area Service Roles');
  }
  const { clean10: target10 } = normalizePhone(targetPhone || '');
  if (!target10 || target10.length !== 10) throw new Error('Valid 10-digit service person phone required');
  if (!personName || !String(personName).trim()) throw new Error('personName is required');

  const key = String(slotIdOrCode || '').trim();
  const slotRes = await pool.query(
    `SELECT * FROM public.pin_area_service_slots
     WHERE id::text = $1 OR UPPER(service_person_code) = UPPER($1)
     LIMIT 1`,
    [key]
  );
  const slot = slotRes.rows[0];
  if (!slot) throw new Error(`Pin area service slot '${key}' not found`);

  const meta = VIRTUAL_AREA_ROLES.find((r) => r.role_type === slot.role_type) || { appointedPrefix: 'SRV' };
  const newCode = `${meta.appointedPrefix}-${slot.pincode}-${String(slot.slot_number).padStart(2, '0')}`;

  const upd = await pool.query(
    `UPDATE public.pin_area_service_slots
     SET is_virtual = FALSE,
         person_name = $2,
         phone = $3,
         service_person_code = $4,
         kyc_status = 'appointed_verified',
         appointed_by_phone = $5,
         appointed_at = NOW(),
         notes = COALESCE(NULLIF($6, ''), notes),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [slot.id, String(personName).trim().slice(0, 120), target10, newCode, actorAuth.phone, notes]
  );

  if (slot.role_type === 'PAM') {
    await appointPincodeStaff({
      actorPhone: actorAuth.phone,
      targetPhone: target10,
      role: 'pincode_manager',
      pincode: slot.pincode,
      sector: 'all',
      displayName: personName,
      notifyWhatsApp: true,
    }).catch(() => {});
  }

  return upd.rows[0];
}

async function listPinServiceSlots({ actorPhone = '', pincode = '' } = {}) {
  const cleanPin = pincode ? normalizePincodeScope(pincode) : '';
  if (cleanPin && cleanPin !== 'ALL') {
    await ensureVirtualPinRoles(cleanPin);
  }
  const params = [];
  let whereSql = '';
  if (cleanPin && cleanPin !== 'ALL') {
    params.push(cleanPin);
    whereSql = 'WHERE s.pincode = $1';
  }
  const res = await pool.query(
    `SELECT s.*,
            (SELECT COUNT(*) FROM public.profiles p WHERE p.pincode = s.pincode) AS live_pincode_users
     FROM public.pin_area_service_slots s
     ${whereSql}
     ORDER BY s.pincode ASC, s.role_type ASC, s.slot_number ASC
     LIMIT 120`,
    params
  );
  return {
    pam_rule: '1 PAM per 100 users',
    actor_phone: normalizePhone(actorPhone).clean10 || null,
    slots: res.rows || [],
  };
}

module.exports = {
  ROOT_APP_ADMINS,
  VIRTUAL_AREA_ROLES,
  normalizePincodeScope,
  logPincodeAudit,
  getStaffAuthority,
  canManagePincode,
  appointPincodeStaff,
  revokePincodeStaff,
  listPincodeStaff,
  getPublicPincodeOverviewStats,
  getClassifiedPincodeSnapshot,
  moderateBusinessByStaff,
  updatePetitionByStaff,
  sendPincodeBroadcast,
  ensureVirtualPinRoles,
  allocatePamSlotForUser,
  appointPinRoleSlot,
  listPinServiceSlots,
};
