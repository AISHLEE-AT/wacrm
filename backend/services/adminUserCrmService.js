const { pool } = require('../db');
const { normalizePhone, resolvePincode } = require('./geo');
const {
  ONBOARDING_SCHEMA,
  normalizeTargetRoleId,
  resolveCanonicalRoleId,
  ensureOnboardingColumns,
} = require('./onboardingFlowService');
const {
  ROOT_APP_ADMINS,
  getStaffAuthority,
  appointPincodeStaff,
  logPincodeAudit,
} = require('./pincodeAdminService');

function isRootOrStaticAdminPhone(rawPhone = '') {
  const clean10 = normalizePhone(rawPhone || '').clean10;
  if (!clean10) return false;
  if (ROOT_APP_ADMINS.has(clean10)) return true;
  const envAdmins = String(process.env.ADMIN_PHONES || '6381029380,9486335870')
    .split(',')
    .map((s) => s.replace(/\D/g, '').slice(-10))
    .filter(Boolean);
  return envAdmins.includes(clean10);
}

async function resolveAdminCaller(req) {
  const jwtRole = String(req.user?.role || '').toLowerCase();
  const jwtPhone = normalizePhone(req.user?.phone || '').clean10;
  const reqPhone = normalizePhone(
    req.headers['x-admin-phone'] ||
      req.query.admin_phone ||
      req.query.phone ||
      req.body?.admin_phone ||
      req.body?.actor_phone ||
      jwtPhone ||
      ''
  ).clean10;

  if (jwtRole === 'admin' && jwtPhone) {
    return { ok: true, phone: jwtPhone, is_app_admin: true };
  }
  if (!reqPhone || reqPhone.length !== 10) {
    return { ok: false, phone: '', error: 'Admin authentication required' };
  }
  if (isRootOrStaticAdminPhone(reqPhone)) {
    return { ok: true, phone: reqPhone, is_app_admin: true };
  }
  const staff = await getStaffAuthority(reqPhone).catch(() => null);
  if (staff?.is_app_admin || staff?.is_pincode_admin) {
    return { ok: true, phone: reqPhone, is_app_admin: Boolean(staff.is_app_admin) };
  }
  const profRes = await pool
    .query(`SELECT role FROM public.profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`, [reqPhone])
    .catch(() => ({ rows: [] }));
  if (String(profRes.rows[0]?.role || '').toLowerCase() === 'admin') {
    return { ok: true, phone: reqPhone, is_app_admin: true };
  }
  return { ok: false, phone: reqPhone, error: 'Unauthorized: Super Admin or Pincode Admin access required' };
}

async function getAdminCrmDirectory({
  search = '',
  roleFilter = 'all',
  trackFilter = '',
  limit = 60,
  offset = 0,
} = {}) {
  await ensureOnboardingColumns();
  const cleanSearch = String(search || '').trim();
  const cleanRole = String(roleFilter || 'all').trim().toLowerCase();
  const cleanTrack = String(trackFilter || '').trim().toLowerCase();
  const lim = Math.max(5, Math.min(200, Number(limit) || 60));
  const off = Math.max(0, Number(offset) || 0);

  const [usersRes, statsRes, coursesRes, staffRes] = await Promise.all([
    pool
      .query(
        `SELECT
           COALESCE(NULLIF(RIGHT(REGEXP_REPLACE(COALESCE(p.phone, p.whatsapp, ''), '\\D', '', 'g'), 10), ''), '') AS clean_phone,
           p.id,
           p.full_name,
           p.role,
           p.active_hub,
           p.main_category,
           p.default_module,
           p.pincode,
           p.district,
           p.full_address,
           p.avatar_url,
           p.onboarding_completed,
           p.onboarding_answers,
           p.pin_lock_enabled,
           (p.pin_hash IS NOT NULL) AS has_pin,
           (COALESCE(p.telegram_chat_id, '') <> '') AS telegram_linked,
           (COALESCE(p.gemini_api_key, '') <> '') AS has_gemini_key,
           p.updated_at,
           sp.academic_class,
           sp.exam_goal,
           sp.school_board,
           sp.unlocked_day,
           sp.total_xp,
           sp.current_streak,
           COALESCE(tr.tests_taken, 0)::int AS tests_taken,
           COALESCE(tr.avg_accuracy, 0)::float AS avg_accuracy,
           sr.role AS staff_role,
           sr.pincode AS staff_pincode,
           sr.sector AS staff_sector
         FROM public.profiles p
         LEFT JOIN public.tuto_student_profiles sp
           ON sp.user_phone = RIGHT(REGEXP_REPLACE(COALESCE(p.phone, p.whatsapp, ''), '\\D', '', 'g'), 10)
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS tests_taken, ROUND(AVG(accuracy_percentage)::numeric, 1) AS avg_accuracy
           FROM public.tuto_student_test_results
           WHERE user_phone = RIGHT(REGEXP_REPLACE(COALESCE(p.phone, p.whatsapp, ''), '\\D', '', 'g'), 10)
         ) tr ON TRUE
         LEFT JOIN LATERAL (
           SELECT role, pincode, sector
           FROM public.pincode_staff_roles
           WHERE phone = RIGHT(REGEXP_REPLACE(COALESCE(p.phone, p.whatsapp, ''), '\\D', '', 'g'), 10)
             AND active = TRUE
           ORDER BY CASE role WHEN 'app_admin' THEN 1 WHEN 'pincode_admin' THEN 2 ELSE 3 END
           LIMIT 1
         ) sr ON TRUE
         WHERE ($1 = '' OR p.full_name ILIKE $1 OR COALESCE(p.phone,'') ILIKE $1 OR COALESCE(p.whatsapp,'') ILIKE $1 OR COALESCE(p.pincode,'') ILIKE $1)
           AND ($2 = '' OR LOWER(COALESCE(sp.exam_goal, sp.academic_class, '')) = $2)
         ORDER BY p.updated_at DESC NULLS LAST
         LIMIT $3 OFFSET $4`,
        [cleanSearch ? `%${cleanSearch}%` : '', cleanTrack, lim, off]
      )
      .catch((err) => {
        console.warn('[CRM DIRECTORY SQL WARN]', err.message);
        return { rows: [] };
      }),
    pool
      .query(
        `SELECT
           (SELECT COUNT(*)::int FROM public.profiles) AS total_users,
           (SELECT COUNT(*)::int FROM public.profiles WHERE LOWER(COALESCE(role,'')) = 'admin') AS admin_count,
           (SELECT COUNT(*)::int FROM public.profiles WHERE LOWER(COALESCE(active_hub, main_category, '')) IN ('parent','family')) AS parent_count,
           (SELECT COUNT(*)::int FROM public.profiles WHERE LOWER(COALESCE(active_hub, main_category, role, '')) ~ '(teach|educat|coach)') AS educator_count,
           (SELECT COUNT(*)::int FROM public.profiles WHERE LOWER(COALESCE(active_hub, main_category, role, '')) ~ '(counsel|admiss)') AS counselor_count,
           (SELECT COUNT(*)::int FROM public.tuto_student_profiles) AS student_count,
           (SELECT COUNT(*)::int FROM public.tuto_student_test_results) AS total_cbt_attempts,
           (SELECT COUNT(DISTINCT user_phone)::int FROM public.edu_study_activity_log WHERE activity_date >= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date)) AS active_today_count,
           (SELECT COUNT(*)::int FROM public.pincode_staff_roles WHERE active = TRUE) AS active_staff_count`
      )
      .catch(() => ({ rows: [{}] })),
    pool
      .query(`SELECT COUNT(*)::int AS custom_courses FROM public.tuto_adhoc_courses`)
      .catch(() => ({ rows: [{ custom_courses: 0 }] })),
    pool
      .query(
        `SELECT id, phone, role, pincode, sector, display_name, assigned_by_phone, active, created_at
         FROM public.pincode_staff_roles
         WHERE active = TRUE
         ORDER BY CASE role WHEN 'app_admin' THEN 1 WHEN 'pincode_admin' THEN 2 ELSE 3 END, created_at DESC
         LIMIT 50`
      )
      .catch(() => ({ rows: [] })),
  ]);

  const mapped = (usersRes.rows || []).map((row) => {
    const phone = row.clean_phone || '';
    const isAdminUser =
      isRootOrStaticAdminPhone(phone) ||
      String(row.role || '').toLowerCase() === 'admin' ||
      ['app_admin', 'pincode_admin'].includes(String(row.staff_role || '').toLowerCase());
    const appRole = isAdminUser
      ? 'admin'
      : resolveCanonicalRoleId({
          onboardingAnswers: row.onboarding_answers || {},
          activeHub: row.active_hub,
          mainCategory: row.main_category,
          role: row.role,
        });

    return {
      id: row.id,
      phone,
      full_name: row.full_name || (isAdminUser ? 'Admin User' : 'AISOLOGY User'),
      role: row.role || appRole,
      app_role: appRole,
      is_admin: isAdminUser,
      active_hub: row.active_hub || appRole,
      main_category: row.main_category || appRole,
      pincode: row.pincode || '',
      district: row.district || '',
      full_address: row.full_address || '',
      avatar_url: row.avatar_url || '',
      academic_class: row.academic_class || '',
      exam_goal: row.exam_goal || row.academic_class || '',
      school_board: row.school_board || 'TNSB',
      unlocked_day: Number(row.unlocked_day || 1),
      total_xp: Number(row.total_xp || 0),
      current_streak: Number(row.current_streak || 0),
      tests_taken: Number(row.tests_taken || 0),
      avg_accuracy: Number(row.avg_accuracy || 0),
      has_pin: Boolean(row.has_pin),
      pin_lock_enabled: row.pin_lock_enabled !== false,
      telegram_linked: Boolean(row.telegram_linked),
      has_gemini_key: Boolean(row.has_gemini_key),
      onboarding_completed: Boolean(row.onboarding_completed),
      staff_role: row.staff_role || (isRootOrStaticAdminPhone(phone) ? 'app_admin' : null),
      staff_pincode: row.staff_pincode || '',
      staff_sector: row.staff_sector || '',
      updated_at: row.updated_at || null,
    };
  });

  const filtered =
    cleanRole === 'all' || !cleanRole
      ? mapped
      : cleanRole === 'staff'
        ? mapped.filter((u) => Boolean(u.staff_role))
        : mapped.filter((u) => u.app_role === cleanRole || String(u.role || '').toLowerCase() === cleanRole);

  const st = statsRes.rows[0] || {};
  return {
    stats: {
      total_users: Number(st.total_users || mapped.length),
      student_count: Number(st.student_count || 0),
      parent_count: Number(st.parent_count || 0),
      educator_count: Number(st.educator_count || 0),
      counselor_count: Number(st.counselor_count || 0),
      admin_count: Number(st.admin_count || 0),
      active_staff_count: Number(st.active_staff_count || 0),
      active_today_count: Number(st.active_today_count || 0),
      total_cbt_attempts: Number(st.total_cbt_attempts || 0),
      custom_courses_count: Number(coursesRes.rows[0]?.custom_courses || 0),
    },
    users: filtered,
    staff_roster: staffRes.rows || [],
  };
}

async function updateAdminCrmUserRole({
  adminPhone,
  targetPhone,
  appRole = '',
  staffRole = '',
  pincode = 'ALL',
  staffSector = 'all',
  displayName = '',
} = {}) {
  await ensureOnboardingColumns();
  const cleanTarget = normalizePhone(targetPhone || '').clean10;
  const cleanAdmin = normalizePhone(adminPhone || '').clean10;
  if (!cleanTarget || cleanTarget.length !== 10) {
    throw new Error('Valid 10-digit target mobile number is required');
  }

  const rawAppRole = String(appRole || '').trim().toLowerCase();
  const isAssigningAdmin = rawAppRole === 'admin';
  if (isRootOrStaticAdminPhone(cleanTarget) && rawAppRole && !isAssigningAdmin) {
    throw new Error('Cannot downgrade protected Root Super Admin account');
  }

  if (rawAppRole) {
    if (isAssigningAdmin) {
      await Promise.all([
        pool.query(
          `UPDATE public.profiles
           SET role = 'admin',
               active_hub = 'admin',
               main_category = 'Admin',
               default_module = '/admin/tuto',
               onboarding_answers = COALESCE(onboarding_answers, '{}'::jsonb) || '{"role_id":"admin"}'::jsonb,
               updated_at = NOW()
           WHERE phone = $1 OR whatsapp = $1`,
          [cleanTarget]
        ),
        pool.query(`UPDATE public.users SET role = 'admin' WHERE phone_number = $1`, [cleanTarget]).catch(() => {}),
      ]);
    } else {
      const normRole = normalizeTargetRoleId(rawAppRole);
      const roleCfg = ONBOARDING_SCHEMA.roles.find((r) => r.id === normRole) || ONBOARDING_SCHEMA.roles[0];
      await Promise.all([
        pool.query(
          `UPDATE public.profiles
           SET role = $2,
               active_hub = $3,
               main_category = $4,
               default_module = $5,
               onboarding_answers = COALESCE(onboarding_answers, '{}'::jsonb) || $6::jsonb,
               updated_at = NOW()
           WHERE phone = $1 OR whatsapp = $1`,
          [
            cleanTarget,
            normRole,
            roleCfg.hub_key,
            roleCfg.main_category,
            roleCfg.default_module,
            JSON.stringify({ role_id: roleCfg.id, hub_key: roleCfg.hub_key, updated_by_admin: cleanAdmin }),
          ]
        ),
        pool.query(`UPDATE public.families SET active_hub = $2, updated_at = NOW() WHERE head_phone = $1`, [
          cleanTarget,
          roleCfg.hub_key,
        ]).catch(() => {}),
        pool.query(`UPDATE public.users SET role = $2 WHERE phone_number = $1`, [cleanTarget, normRole]).catch(() => {}),
      ]);
    }
  }

  const cleanStaff = String(staffRole || '').trim().toLowerCase();
  if (cleanStaff) {
    if (cleanStaff === 'none' || cleanStaff === 'revoke') {
      if (isRootOrStaticAdminPhone(cleanTarget)) {
        throw new Error('Cannot revoke Root Super Admin staff authority');
      }
      await pool.query(`UPDATE public.pincode_staff_roles SET active = FALSE, updated_at = NOW() WHERE phone = $1`, [
        cleanTarget,
      ]).catch(() => {});
    } else {
      await appointPincodeStaff({
        actorPhone: cleanAdmin,
        targetPhone: cleanTarget,
        role: cleanStaff,
        pincode: pincode || 'ALL',
        sector: staffSector || 'all',
        displayName,
        notifyWhatsApp: false,
      });
    }
  }

  if (pincode && String(pincode).replace(/\D/g, '').length === 6) {
    const pin6 = String(pincode).replace(/\D/g, '').slice(0, 6);
    const geo = await resolvePincode(pin6).catch(() => null);
    await pool
      .query(
        `UPDATE public.profiles SET pincode = $2, district = COALESCE(NULLIF($3,''), district), updated_at = NOW()
         WHERE phone = $1 OR whatsapp = $1`,
        [cleanTarget, pin6, geo?.district || '']
      )
      .catch(() => {});
  }

  await logPincodeAudit({
    actor_phone: cleanAdmin,
    actor_role: 'app_admin',
    pincode: pincode || 'ALL',
    action: 'crm_update_user_role',
    target_phone: cleanTarget,
    details: { appRole: rawAppRole || null, staffRole: cleanStaff || null },
  }).catch(() => {});

  const refreshed = await getAdminCrmDirectory({ search: cleanTarget, limit: 5 });
  const updatedUser = refreshed.users.find((u) => u.phone === cleanTarget) || refreshed.users[0] || null;
  return { success: true, user: updatedUser };
}

async function updateAdminCrmUserCourse({
  adminPhone,
  targetPhone,
  trackKey = 'class_10',
  board = 'TNSB',
  unlockedDay = null,
} = {}) {
  const cleanTarget = normalizePhone(targetPhone || '').clean10;
  if (!cleanTarget || cleanTarget.length !== 10) throw new Error('Valid 10-digit target mobile number is required');

  const { ensureEduSeedForStudent } = require('./educationDashboardService');
  const seeded = await ensureEduSeedForStudent(cleanTarget, {
    examGoal: trackKey,
    schoolBoard: board,
  });

  const cleanDay = unlockedDay != null ? Math.max(1, Math.min(365, Number(unlockedDay) || 1)) : null;
  if (cleanDay != null) {
    await Promise.all([
      pool.query(`UPDATE public.tuto_student_profiles SET unlocked_day = $2 WHERE user_phone = $1`, [cleanTarget, cleanDay]).catch(() => {}),
      pool.query(
        `UPDATE public.edu_family_learners SET unlocked_day = $2 WHERE family_phone = $1 AND learner_key = 'primary'`,
        [cleanTarget, cleanDay]
      ).catch(() => {}),
    ]);
  }

  await logPincodeAudit({
    actor_phone: normalizePhone(adminPhone || '').clean10 || 'admin',
    actor_role: 'app_admin',
    pincode: 'ALL',
    action: 'crm_update_user_course',
    target_phone: cleanTarget,
    details: { trackKey, board, unlockedDay: cleanDay },
  }).catch(() => {});

  return {
    success: true,
    phone: cleanTarget,
    track_key: seeded?.track?.key || trackKey,
    school_board: seeded?.school_board || board,
    unlocked_day: cleanDay || seeded?.unlocked_day || 1,
  };
}

module.exports = {
  isRootOrStaticAdminPhone,
  resolveAdminCaller,
  getAdminCrmDirectory,
  updateAdminCrmUserRole,
  updateAdminCrmUserCourse,
};
