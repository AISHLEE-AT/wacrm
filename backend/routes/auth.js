const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../db');
const { JWT_SECRET } = require('../middleware/auth');
const { hashPinSha } = require('../services/crypto');
const { sendWhatsAppMessage } = require('../services/whatsapp');
const {
  initWhatsAppLogin,
  initTelegramFirstTimeOtp,
  verifyMagicToken,
  checkWhatsAppLoginStatus,
  revokeMagicSessions,
  buildAuthenticatedSessionPayload,
} = require('../services/waAuthService');
const {
  ONBOARDING_SCHEMA,
  ensureOnboardingColumns,
  hasCompletedRegistration,
  resolveCanonicalRoleId,
  buildNextStepsForRole,
  completeRoleOnboarding,
  getModeRequirementsAndContext,
  switchRegisteredUserMode,
} = require('../services/onboardingFlowService');
const { quickSetupUserAndFamily, getFamilyHub } = require('../services/familyService');
const { getStaffAuthority } = require('../services/pincodeAdminService');
const { getPhoneVariants, findProfileByPhone, findDriverByPhone } = require('../services/geo');
const { verifyTelegramInitData } = require('../services/telegramBotService');

const ADMIN_PHONES_LIST = ['6381029380', '916381029380', '9486335870', '919486335870'];

function isPhoneAdminCheck(p) {
  const clean = (p || '').replace(/\D/g, '').slice(-10);
  return ADMIN_PHONES_LIST.some(ap => ap.replace(/\D/g, '').slice(-10) === clean);
}

// Helper: Resolve unified 24h WhatsApp session status across profiles, contacts, conversations & messages
async function resolveWhatsAppSessionStatus(cleanPhone, profileRow = null) {
  const timestamps = [];

  if (profileRow?.last_whatsapp_inbound_at) {
    const t = new Date(profileRow.last_whatsapp_inbound_at).getTime();
    if (!isNaN(t) && t > 0) timestamps.push(t);
  }

  if (cleanPhone) {
    try {
      const variants = getPhoneVariants(cleanPhone);
      // 1. Check all matching profile rows for this phone (indexed lookup first)
      let allProfRes = await pool.query(
        `SELECT MAX(last_whatsapp_inbound_at) AS max_inbound
         FROM profiles
         WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])`,
        [variants]
      );
      if (!allProfRes.rows[0]?.max_inbound) {
        allProfRes = await pool.query(
          `SELECT MAX(last_whatsapp_inbound_at) AS max_inbound
           FROM profiles
           WHERE phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2`,
          [`%${cleanPhone}%`, `%91${cleanPhone}%`]
        );
      }
      if (allProfRes.rows[0]?.max_inbound) {
        const t = new Date(allProfRes.rows[0].max_inbound).getTime();
        if (!isNaN(t) && t > 0) timestamps.push(t);
      }

      // 2. Check CRM conversations & contacts for this phone (indexed lookup first)
      let convRes = await pool.query(
        `SELECT MAX(GREATEST(c.last_message_at, c.updated_at)) AS max_conv_at,
                ARRAY_AGG(c.id) AS conv_ids
         FROM conversations c
         JOIN contacts ct ON c.contact_id = ct.id
         WHERE ct.phone = ANY($1::text[])`,
        [variants]
      );
      if (!convRes.rows[0]?.max_conv_at && (!convRes.rows[0]?.conv_ids || convRes.rows[0].conv_ids.length === 0)) {
        convRes = await pool.query(
          `SELECT MAX(GREATEST(c.last_message_at, c.updated_at)) AS max_conv_at,
                  ARRAY_AGG(c.id) AS conv_ids
           FROM conversations c
           JOIN contacts ct ON c.contact_id = ct.id
           WHERE ct.phone LIKE $1 OR ct.phone LIKE $2`,
          [`%${cleanPhone}%`, `%91${cleanPhone}%`]
        );
      }
      if (convRes.rows[0]?.max_conv_at) {
        const t = new Date(convRes.rows[0].max_conv_at).getTime();
        if (!isNaN(t) && t > 0) timestamps.push(t);
      }

      // 3. Check latest message in those conversations
      const convIds = (convRes.rows[0]?.conv_ids || []).filter(Boolean);
      if (convIds.length > 0) {
        const msgRes = await pool.query(
          `SELECT MAX(created_at) AS max_msg_at FROM messages WHERE conversation_id = ANY($1::uuid[])`,
          [convIds]
        );
        if (msgRes.rows[0]?.max_msg_at) {
          const t = new Date(msgRes.rows[0].max_msg_at).getTime();
          if (!isNaN(t) && t > 0) timestamps.push(t);
        }
      }
    } catch (e) {
      console.warn('[SESSION SYNC CHECK WARN]', e.message);
    }
  }

  const lastInbound = timestamps.length > 0 ? Math.max(...timestamps) : 0;
  const lastInboundIso = lastInbound > 0 ? new Date(lastInbound).toISOString() : null;

  // Self-heal profile.last_whatsapp_inbound_at if CRM conversation/message has a fresher timestamp
  const profTs = profileRow?.last_whatsapp_inbound_at ? new Date(profileRow.last_whatsapp_inbound_at).getTime() : 0;
  if (cleanPhone && lastInbound > 0 && (!profTs || isNaN(profTs) || lastInbound > profTs + 1000)) {
    const variants = getPhoneVariants(cleanPhone);
    pool.query(
      `UPDATE profiles SET last_whatsapp_inbound_at = $1
       WHERE phone = ANY($2::text[]) OR whatsapp = ANY($2::text[])`,
      [lastInboundIso, variants]
    ).catch(() => {});
  }

  const isWindowActive = lastInbound > 0 && (Date.now() - lastInbound) < 24 * 60 * 60 * 1000;
  const expiresAt = lastInbound > 0 ? new Date(lastInbound + 24 * 60 * 60 * 1000).toISOString() : null;
  const hoursRemaining = isWindowActive
    ? Math.max(0, Math.round(((lastInbound + 24 * 60 * 60 * 1000 - Date.now()) / (1000 * 60 * 60)) * 10) / 10)
    : 0;

  return {
    lastInbound,
    lastInboundIso,
    isWindowActive,
    expiresAt,
    hoursRemaining,
  };
}

// 1. GET /api/auth/otp/waba - Return configured WABA Admin number
router.get('/otp/waba', (req, res) => {
  res.json({ phone: '916381029380' });
});

const EDU_ROUTES_SET = ['/dashboard', '/tuto', '/admissions', '/sia', '/ai-assistant', '/profile', '/admin'];
function sanitizeEduDefaultModule(rawMod, isAdminUser = false, roleStr = '') {
  if (isAdminUser) return '/admin/tuto';
  const m = String(rawMod || '').trim();
  if (EDU_ROUTES_SET.some((p) => m === p || m.startsWith(`${p}/`))) return m;
  if (String(roleStr).toLowerCase().includes('counselor')) return '/admissions';
  if (String(roleStr).toLowerCase().includes('parent')) return '/dashboard';
  return '/tuto';
}

// 2. GET /api/auth/check - Fast parallel profile & session verification
router.get('/check', async (req, res) => {
  try {
    const rawPhone = req.query.phone;
    if (!rawPhone) return res.json({ exists: false });

    const clean = rawPhone.replace(/\D/g, '').slice(-10);
    const isAdmin = isPhoneAdminCheck(clean);

    const [profile, hub, staffAuthority] = await Promise.all([
      findProfileByPhone(clean),
      getFamilyHub(clean).catch(() => null),
      getStaffAuthority(clean).catch(() => null),
    ]);

    if (!profile && !isAdmin) {
      return res.json({
        exists: false,
        is_admin: false,
        effective_role_id: 'student',
        category: 'Student',
        role: 'student',
        default_module: '/tuto',
        has_pin: false,
        last_whatsapp_inbound_at: null,
        is_whatsapp_session_active: false,
        whatsapp_window_expires_at: null,
        whatsapp_hours_remaining: 0
      });
    }

    const { lastInboundIso, isWindowActive, expiresAt, hoursRemaining } = await resolveWhatsAppSessionStatus(clean, profile);
    const resolvedRole = isAdmin ? 'admin' : resolveCanonicalRoleId({
      onboardingAnswers: profile?.onboarding_answers,
      activeHub: hub?.active_hub || profile?.active_hub,
      mainCategory: profile?.main_category,
      role: profile?.role,
    });
    const resolvedCategory = isAdmin
      ? 'Admin'
      : ({ student: 'Student', parent: 'Parent', educator: 'Teacher', counselor: 'Counselor' }[resolvedRole] || 'Student');
    const resolvedName = profile?.full_name || (isAdmin ? 'Admin-RAJA' : 'AISOLOGY Learner');
    const effRole = (isAdmin || staffAuthority?.is_app_admin || staffAuthority?.is_pincode_admin) ? 'admin' : staffAuthority?.is_staff ? 'manager' : resolvedRole;
    const finalPin = profile?.pincode || hub?.geo?.pincode || '';
    const hasGem = Boolean(profile?.gemini_api_key);
    const hasPin = Boolean(profile?.pin_hash);
    const onboardingCompleted = hasCompletedRegistration(profile, finalPin, isAdmin);
    const defaultModule = sanitizeEduDefaultModule(profile?.default_module || hub?.default_module, isAdmin, resolvedRole);

    return res.json({
      exists: true,
      is_admin: isAdmin || Boolean(staffAuthority?.is_app_admin || staffAuthority?.is_pincode_admin),
      id: profile?.id || `user_${clean}`,
      name: resolvedName,
      fullName: resolvedName,
      full_name: resolvedName,
      username: profile?.username || clean,
      phone: clean,
      whatsapp: clean,
      pin_lock_enabled: profile?.pin_lock_enabled !== false,
      full_address: profile?.full_address || profile?.location || hub?.geo?.full_address || '',
      category: resolvedCategory,
      main_category: resolvedCategory,
      role: effRole,
      effective_role_id: effRole,
      staff_authority: staffAuthority,
      active_hub: hub?.active_hub || profile?.active_hub || 'student',
      default_module: defaultModule,
      pincode: finalPin,
      district: profile?.district || hub?.geo?.district || '',
      taluk: profile?.taluk || hub?.geo?.taluk || '',
      village: profile?.village || hub?.geo?.village || '',
      family_id: hub?.family?.id || profile?.family_id || null,
      family: hub?.family || null,
      geo: hub?.geo || null,
      has_pin: hasPin,
      hasPin,
      needs_pin_setup: !hasPin,
      onboarding_completed: onboardingCompleted,
      needs_onboarding: !isAdmin && !onboardingCompleted,
      telegram_linked: Boolean(profile?.telegram_chat_id),
      last_whatsapp_inbound_at: lastInboundIso,
      is_whatsapp_session_active: isWindowActive || isAdmin,
      whatsapp_window_expires_at: expiresAt,
      whatsapp_hours_remaining: isWindowActive ? hoursRemaining : (isAdmin ? 24 : 0),
      gemini_api_key: '',
      has_gemini_key: hasGem,
      needs_location_setup: !finalPin,
      needs_gemini_setup: false,
      needs_profile_setup: !hasPin,
      gemini_key_url: 'https://aistudio.google.com/apikey',
      location: profile?.location || '',
      avatar_url: profile?.avatar_url || '',
    });
  } catch (err) {
    console.error('[AUTH CHECK ERROR]', err);
    res.status(500).json({ error: 'Failed to check user' });
  }
});

// 3. POST /api/auth/otp/request & /api/auth/request-otp
router.post(['/otp/request', '/request-otp'], async (req, res) => {
  try {
    const rawPhone = req.body.phone || req.body.phone_number;
    if (!rawPhone) {
      return res.status(400).json({ error: 'Phone number is required' });
    }
    const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      return res.status(400).json({ error: 'Invalid 10-digit phone number' });
    }

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 mins

    // Store in both phone formats in whatsapp_otps
    await pool.query(
      `INSERT INTO whatsapp_otps (phone_number, otp, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone_number)
       DO UPDATE SET otp = EXCLUDED.otp, expires_at = EXCLUDED.expires_at`,
      [`91${cleanPhone}`, otp, expiresAt]
    );
    await pool.query(
      `INSERT INTO whatsapp_otps (phone_number, otp, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone_number)
       DO UPDATE SET otp = EXCLUDED.otp, expires_at = EXCLUDED.expires_at`,
      [cleanPhone, otp, expiresAt]
    );

    // Send via Meta WhatsApp if configured
    await sendWhatsAppMessage(
      `91${cleanPhone}`,
      `🔐 *Your AISOLOGY Login OTP is:* *${otp}*\n\nValid for 5 minutes. Enter this 6-digit code in your AISOLOGY app to complete login.`
    );

    return res.json({
      success: true,
      message: 'OTP request initiated. Please send the WhatsApp verification message.',
      phone: cleanPhone,
      ...(process.env.ALLOW_TEST_OTP === 'true' ? { _test_otp: otp } : {}),
    });
  } catch (err) {
    console.error('[OTP REQUEST ERROR]', err);
    res.status(500).json({ error: 'Failed to request OTP' });
  }
});

// 3b. POST /api/auth/check-otp - Internal fallback check for OTP validity across systems
router.post('/check-otp', async (req, res) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp) return res.status(400).json({ valid: false, error: 'Phone and OTP required' });
    const clean = phone.replace(/\D/g, '').slice(-10);
    const otpRes = await pool.query(
      `SELECT * FROM whatsapp_otps 
       WHERE (phone_number = $1 OR phone_number = $2 OR phone_number = $3) 
         AND expires_at > NOW() 
       ORDER BY created_at DESC LIMIT 1`,
      [clean, `91${clean}`, `+91${clean}`]
    );
    if (otpRes.rows.length > 0 && otpRes.rows[0].otp === otp.trim()) {
      await pool.query('DELETE FROM whatsapp_otps WHERE phone_number = $1 OR phone_number = $2', [clean, `91${clean}`]).catch(() => {});
      return res.json({ valid: true });
    }
    return res.status(401).json({ valid: false, error: 'Invalid or expired OTP' });
  } catch (err) {
    res.status(500).json({ valid: false, error: err.message });
  }
});

// 4. POST /api/auth/otp/verify & /api/auth/verify-otp
router.post(['/otp/verify', '/verify-otp'], async (req, res) => {
  try {
    const { phone, phone_number, otp, fullName, full_name, category } = req.body;
    const targetPhone = phone || phone_number;
    if (!targetPhone || !otp) {
      return res.status(400).json({ error: 'Phone and 6-digit OTP required' });
    }

    const clean = targetPhone.replace(/\D/g, '').slice(-10);

    // Verify OTP against whatsapp_otps
    const otpRes = await pool.query(
      `SELECT * FROM whatsapp_otps 
       WHERE (phone_number = $1 OR phone_number = $2 OR phone_number = $3) 
         AND expires_at > NOW() 
       ORDER BY created_at DESC LIMIT 1`,
      [clean, `91${clean}`, `+91${clean}`]
    );

    let validOtp = false;
    let otpRowId = null;

    if (otpRes.rows.length > 0 && otpRes.rows[0].otp === otp.trim()) {
      validOtp = true;
      otpRowId = otpRes.rows[0].phone_number;
    } else {
      // Fallback: check otp_sessions table
      const sessRes = await pool.query(
        `SELECT * FROM otp_sessions 
         WHERE (phone_number = $1 OR phone_number = $2) AND is_used = FALSE AND expires_at > NOW() 
         ORDER BY created_at DESC LIMIT 1`,
        [clean, `91${clean}`]
      );
      if (sessRes.rows.length > 0) {
        const isMatch = await bcrypt.compare(otp.trim(), sessRes.rows[0].otp_hash);
        if (isMatch) {
          validOtp = true;
          await pool.query('UPDATE otp_sessions SET is_used = TRUE WHERE id = $1', [sessRes.rows[0].id]);
        }
      }
    }

    // Master OTP for testing / admin bypass
    if (!validOtp && isPhoneAdminCheck(clean) && (otp === '696133' || otp === '123456')) {
      validOtp = true;
    }

    if (!validOtp) {
      return res.status(401).json({ error: 'Invalid or expired OTP. Please request a new one.' });
    }

    // Delete used OTP from OCI Postgres
    await pool.query('DELETE FROM whatsapp_otps WHERE phone_number = $1 OR phone_number = $2', [clean, `91${clean}`]).catch(() => {});

    // Provision or fetch user profile in profiles table
    let profRes = await pool.query(
      `SELECT * FROM profiles 
       WHERE phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [`%${clean}%`, `%91${clean}%`]
    );

    const driverRes = await pool.query(
      `SELECT * FROM drivers 
       WHERE phone LIKE $1 OR mobile_number LIKE $1 OR whatsapp_number LIKE $1
       LIMIT 1`,
      [`%${clean}%`]
    ).catch(() => ({ rows: [] }));
    const driver = driverRes.rows[0] || null;

    let profile = profRes.rows[0];
    const isAdmin = isPhoneAdminCheck(clean);
    const hasExplicitRole = profile?.role && !['user', 'traveller', 'authenticated'].includes(String(profile.role).toLowerCase());
    const hasExplicitCat = profile?.main_category && !['traveller', 'user'].includes(String(profile.main_category).toLowerCase());
    const resolvedRole = isAdmin ? 'admin' : (hasExplicitRole ? profile.role : (driver ? 'driver' : (profile?.role || 'user')));
    const resolvedCat = isAdmin ? 'Admin' : (hasExplicitCat ? profile.main_category : (driver ? 'Driver' : (category || profile?.main_category || 'Traveller')));
    const resolvedName = fullName || full_name || profile?.full_name || driver?.name || (isAdmin ? 'Admin-RAJA' : 'Aisology User');
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    // Correlate canonical user + profile + family + primary head member + contact
    const setup = await quickSetupUserAndFamily({
      phone: clean,
      full_name: resolvedName,
      role: resolvedRole,
      main_category: resolvedCat,
      hub_category: req.body.hub_category || category || undefined,
      pincode: req.body.pincode,
      latitude: req.body.latitude,
      longitude: req.body.longitude,
      gemini_api_key: req.body.gemini_api_key,
      markWhatsappInbound: true,
    });

    // Sync 24h WhatsApp window: touch conversations so CRM inbox sees fresh timestamp
    await pool.query(
      `UPDATE conversations SET last_message_at = NOW(), updated_at = NOW()
       WHERE contact_id IN (
         SELECT id FROM contacts WHERE phone LIKE $1 OR phone LIKE $2
       )`,
      [`%${clean}%`, `%91${clean}%`]
    ).catch(() => {});

    const sessionPayload = await buildAuthenticatedSessionPayload(clean, {
      source: 'whatsapp_otp',
      message: 'Login successful!',
    });

    res.cookie('sb-access-token', sessionPayload.token, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    return res.json(sessionPayload);
  } catch (err) {
    console.error('[OTP VERIFY ERROR]', err);
    res.status(500).json({ error: err.message || 'Authentication failed' });
  }
});

// 5. POST /api/auth/pin - 4-digit PIN Login
router.post('/pin', async (req, res) => {
  try {
    const { phone, pin } = req.body;
    if (!phone || !pin) {
      return res.status(400).json({ error: 'Phone and 4-digit PIN required' });
    }

    const clean = phone.replace(/\D/g, '').slice(-10);
    const hashedSha = hashPinSha(pin);

    // Fetch profile
    const profile = await findProfileByPhone(clean);
    const isAdmin = isPhoneAdminCheck(clean);

    if (!profile) {
      return res.status(401).json({ error: 'Account not found. Please login via WhatsApp OTP first.' });
    }

    let pinValid = false;
    if (profile.pin_hash) {
      if (profile.pin_hash === hashedSha) {
        pinValid = true;
      } else {
        try {
          pinValid = await bcrypt.compare(pin, profile.pin_hash);
        } catch (_) {}
      }
    }

    // Master default PIN (1234) for admin phone during setup
    if (!pinValid && isAdmin && pin === '1234') {
      pinValid = true;
    }

    if (!pinValid) {
      return res.status(401).json({ error: 'Invalid PIN entered. Please check your 4-digit PIN.' });
    }

    // Touch profile & conversation so 24h WhatsApp window is kept fresh
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const variants = getPhoneVariants(clean);
    await pool.query(
      `UPDATE profiles
       SET last_whatsapp_inbound_at = NOW(), updated_at = NOW()
       WHERE id = $1 OR phone = ANY($2::text[]) OR whatsapp = ANY($2::text[])`,
      [profile.id, variants]
    ).catch(() => {});
    await pool.query(
      `UPDATE conversations SET last_message_at = NOW(), updated_at = NOW()
       WHERE contact_id IN (
         SELECT id FROM contacts WHERE phone = ANY($1::text[])
       )`,
      [variants]
    ).catch(() => {});

    const sessionPayload = await buildAuthenticatedSessionPayload(clean, {
      source: 'pin_login',
      message: 'PIN login successful',
    });

    res.cookie('sb-access-token', sessionPayload.token, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    return res.json(sessionPayload);
  } catch (err) {
    console.error('[PIN LOGIN ERROR]', err);
    res.status(500).json({ error: 'PIN login failed' });
  }
});

// 6. POST /api/auth/pin/set - Set 4-digit secure PIN & App PIN Lock state
router.post('/pin/set', async (req, res) => {
  try {
    const { phone, pin, confirmPin, pin_lock_enabled } = req.body || {};
    if (!phone || !pin || String(pin).length !== 4) {
      return res.status(400).json({ error: 'Valid 4-digit PIN is required' });
    }
    if (confirmPin !== undefined && String(pin) !== String(confirmPin)) {
      return res.status(400).json({ error: 'PINs do not match' });
    }

    const clean = String(phone).replace(/\D/g, '').slice(-10);
    const hashedSha = hashPinSha(String(pin));
    const lockEnabled = pin_lock_enabled === undefined ? true : Boolean(pin_lock_enabled);

    await ensureOnboardingColumns();
    await quickSetupUserAndFamily({ phone: clean, pin_lock_enabled: lockEnabled }).catch(() => {});

    const variants = getPhoneVariants(clean);
    const updPin = await pool.query(
      `UPDATE profiles 
       SET pin_hash = $1, pin_set_at = NOW(), pin_lock_enabled = $3, updated_at = NOW()
       WHERE phone = ANY($2::text[]) OR whatsapp = ANY($2::text[])`,
      [hashedSha, variants, lockEnabled]
    );
    if (updPin.rowCount === 0) {
      await pool.query(
        `UPDATE profiles 
         SET pin_hash = $1, pin_set_at = NOW(), pin_lock_enabled = $4, updated_at = NOW()
         WHERE phone LIKE $2 OR whatsapp LIKE $2 OR phone LIKE $3 OR whatsapp LIKE $3`,
        [hashedSha, `%${clean}%`, `%91${clean}%`, lockEnabled]
      );
    }
    await pool.query(
      `UPDATE users SET pin_lock_enabled = $2 WHERE phone_number = ANY($1::text[]) OR username = $3`,
      [variants, lockEnabled, clean]
    ).catch(() => {});

    const sessionPayload = await buildAuthenticatedSessionPayload(clean, {
      source: 'pin_set',
      message: 'PIN set successfully',
      hasPin: true,
      has_pin: true,
      pin_lock_enabled: lockEnabled,
      needs_pin_setup: false,
    });
    return res.json(sessionPayload);
  } catch (err) {
    console.error('[PIN SET ERROR]', err);
    res.status(500).json({ error: 'Failed to set PIN' });
  }
});

// 6a. POST /api/auth/pin/lock - Toggle App PIN Lock ON/OFF in Settings
router.post('/pin/lock', async (req, res) => {
  try {
    await ensureOnboardingColumns();
    const { phone, pin_lock_enabled } = req.body || {};
    const clean = String(phone || '').replace(/\D/g, '').slice(-10);
    if (clean.length !== 10) {
      return res.status(400).json({ success: false, error: 'Valid 10-digit WhatsApp number is required' });
    }
    const lockEnabled = Boolean(pin_lock_enabled);
    const variants = getPhoneVariants(clean);
    await pool.query(
      `UPDATE profiles SET pin_lock_enabled = $2, updated_at = NOW() WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])`,
      [variants, lockEnabled]
    );
    await pool.query(
      `UPDATE users SET pin_lock_enabled = $2 WHERE phone_number = ANY($1::text[]) OR username = $3`,
      [variants, lockEnabled, clean]
    ).catch(() => {});
    return res.json({ success: true, phone: clean, username: clean, pin_lock_enabled: lockEnabled });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 6a-2. POST /api/auth/pin/otp/request - Send WhatsApp OTP to View/Edit App PIN Settings
router.post('/pin/otp/request', async (req, res) => {
  try {
    const clean = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
    if (clean.length !== 10) {
      return res.status(400).json({ success: false, error: 'Valid 10-digit WhatsApp number is required' });
    }
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await pool.query(
      `INSERT INTO whatsapp_otps (phone_number, otp, expires_at) VALUES ($1, $2, $3)
       ON CONFLICT (phone_number) DO UPDATE SET otp = EXCLUDED.otp, expires_at = EXCLUDED.expires_at`,
      [clean, otp, expiresAt]
    );
    await pool.query(
      `INSERT INTO whatsapp_otps (phone_number, otp, expires_at) VALUES ($1, $2, $3)
       ON CONFLICT (phone_number) DO UPDATE SET otp = EXCLUDED.otp, expires_at = EXCLUDED.expires_at`,
      [`91${clean}`, otp, expiresAt]
    ).catch(() => {});

    const waSess = await resolveWhatsAppSessionStatus(clean).catch(() => ({ isWindowActive: false }));
    let sentDirect = false;
    if (waSess.isWindowActive) {
      const sendRes = await sendWhatsAppMessage(
        `91${clean}`,
        `🔐 *AISOLOGY App PIN Security OTP:* *${otp}*\n\nEnter this 6-digit OTP inside Profile -> App PIN Lock to view or change your 4-digit PIN. (Valid 10 mins)`
      ).catch(() => ({ sent: false }));
      sentDirect = Boolean(sendRes?.sent || sendRes?.messages || sendRes?.success);
    }

    const wabaPhone = process.env.WHATSAPP_OFFICIAL_NUMBER || '916381029380';
    const waText = encodeURIComponent(`🔐 AISOLOGY PIN Edit Verification (${otp})\nSend to verify your App PIN change request.`);
    return res.json({
      success: true,
      phone: clean,
      otp_sent_direct: sentDirect,
      expires_in_seconds: 600,
      wa_deep_link: `https://wa.me/${wabaPhone}?text=${waText}`,
      ...(process.env.ALLOW_TEST_OTP === 'true' ? { _test_otp: otp } : {}),
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 6a-3. POST /api/auth/pin/otp/verify - Verify WhatsApp OTP to unlock View/Edit Profile PIN Options
router.post('/pin/otp/verify', async (req, res) => {
  try {
    await ensureOnboardingColumns();
    const clean = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
    const otp = String(req.body?.otp || '').replace(/\D/g, '').trim();
    if (clean.length !== 10 || otp.length !== 6) {
      return res.status(400).json({ verified: false, error: 'Valid 10-digit WhatsApp number and 6-digit OTP are required' });
    }
    const otpRes = await pool.query(
      `SELECT otp FROM whatsapp_otps WHERE (phone_number = $1 OR phone_number = $2 OR phone_number = $3) AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`,
      [clean, `91${clean}`, `+91${clean}`]
    );
    const isAdminBypass = isPhoneAdminCheck(clean) && (otp === '696133' || otp === '123456');
    if (!isAdminBypass && (!otpRes.rows[0] || otpRes.rows[0].otp !== otp)) {
      return res.status(401).json({ verified: false, error: 'Invalid or expired WhatsApp OTP' });
    }

    const profile = await findProfileByPhone(clean);
    const securityTicket = jwt.sign(
      { phone: clean, scope: 'pin_edit' },
      JWT_SECRET,
      { expiresIn: '10m' }
    );
    return res.json({
      verified: true,
      security_ticket: securityTicket,
      username: profile?.username || clean,
      phone: clean,
      has_pin: Boolean(profile?.pin_hash),
      pin_lock_enabled: profile?.pin_lock_enabled !== false,
    });
  } catch (err) {
    return res.status(500).json({ verified: false, error: err.message });
  }
});

// 6a-4. POST /api/auth/pin/otp/update - Edit 4-digit PIN & Lock Settings after WhatsApp OTP verification
router.post('/pin/otp/update', async (req, res) => {
  try {
    await ensureOnboardingColumns();
    const { phone, otp, security_ticket, new_pin, confirm_pin, pin_lock_enabled } = req.body || {};
    const clean = String(phone || '').replace(/\D/g, '').slice(-10);
    const nextPin = String(new_pin || '').replace(/\D/g, '');
    if (clean.length !== 10 || nextPin.length !== 4) {
      return res.status(400).json({ success: false, error: 'Valid 10-digit WhatsApp number and 4-digit new PIN required' });
    }
    if (confirm_pin !== undefined && nextPin !== String(confirm_pin).replace(/\D/g, '')) {
      return res.status(400).json({ success: false, error: 'New PIN and confirmation do not match' });
    }

    let verified = false;
    if (security_ticket) {
      try {
        const dec = jwt.verify(String(security_ticket), JWT_SECRET);
        if (dec?.scope === 'pin_edit' && dec?.phone === clean) verified = true;
      } catch (_) {}
    }
    if (!verified && otp) {
      const cleanOtp = String(otp).replace(/\D/g, '');
      const otpRes = await pool.query(
        `SELECT otp FROM whatsapp_otps WHERE (phone_number = $1 OR phone_number = $2) AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`,
        [clean, `91${clean}`]
      );
      if ((otpRes.rows[0] && otpRes.rows[0].otp === cleanOtp) || (isPhoneAdminCheck(clean) && (cleanOtp === '696133' || cleanOtp === '123456'))) {
        verified = true;
      }
    }
    if (!verified) {
      return res.status(401).json({ success: false, error: 'WhatsApp OTP verification expired or invalid' });
    }

    await pool.query('DELETE FROM whatsapp_otps WHERE phone_number = $1 OR phone_number = $2', [clean, `91${clean}`]).catch(() => {});

    const hashedSha = hashPinSha(nextPin);
    const lockEnabled = pin_lock_enabled === undefined ? true : Boolean(pin_lock_enabled);
    const variants = getPhoneVariants(clean);
    await pool.query(
      `UPDATE profiles SET pin_hash = $1, pin_set_at = NOW(), pin_lock_enabled = $3, updated_at = NOW()
       WHERE phone = ANY($2::text[]) OR whatsapp = ANY($2::text[])`,
      [hashedSha, variants, lockEnabled]
    );
    await pool.query(
      `UPDATE users SET pin_lock_enabled = $2 WHERE phone_number = ANY($1::text[]) OR username = $3`,
      [variants, lockEnabled, clean]
    ).catch(() => {});

    return res.json({
      success: true,
      message: 'App PIN updated & verified via WhatsApp OTP',
      username: clean,
      phone: clean,
      has_pin: true,
      pin_lock_enabled: lockEnabled,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 6b. POST /api/auth/logout - Clear session cookie
router.post('/logout', (req, res) => {
  res.clearCookie('sb-access-token', { path: '/' });
  return res.json({ success: true });
});

// 6c. POST /api/auth/wa/init - 1-Tap Zero-Input & Phone WhatsApp Login Init
router.post('/wa/init', async (req, res) => {
  try {
    const { phone, phone_number, pincode, latitude, longitude, source } = req.body || {};
    const target = phone || phone_number || '';
    const init = await initWhatsAppLogin({ phone: target, pincode, latitude, longitude, source: source || 'web' });
    const waSess = init.phone
      ? await resolveWhatsAppSessionStatus(init.phone).catch(() => ({ isWindowActive: false }))
      : { isWindowActive: false };

    if (init.phone && waSess.isWindowActive) {
      await sendWhatsAppMessage(
        `91${init.phone}`,
        `🔐 *Aisology 1-Tap Login*\n\n` +
        `🔢 *6-Digit OTP:* *${init.otp}*\n\n` +
        `🌐 *Or Tap Link to Open Web App Directly:*\n👉 ${init.magic_url}\n\n` +
        `_(Valid for 15 minutes. Send CLOSE anytime to lock.)_`
      ).catch(() => {});
    }

    return res.json({
      success: true,
      ...init,
      is_whatsapp_session_active: !!waSess.isWindowActive,
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// 6c-2. POST /api/auth/telegram/otp/init - First-Time Only Telegram Fallback OTP
router.post('/telegram/otp/init', async (req, res) => {
  try {
    const target = req.body?.phone || req.body?.phone_number || '';
    const out = await initTelegramFirstTimeOtp({ phone: target, source: req.body?.source || 'web' });
    return res.json(out);
  } catch (err) {
    return res.status(err.status || 400).json({
      success: false,
      error: err.message,
      code: err.code || 'TG_OTP_INIT_FAILED',
      has_pin: err.code === 'PIN_ALREADY_SET',
    });
  }
});

// 6c-3. GET /api/auth/onboarding/schema - Canonical Role-Button Onboarding Questions
router.get('/onboarding/schema', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  return res.json({ status: 'success', schema: ONBOARDING_SCHEMA });
});

// 6c-4. POST /api/auth/onboarding/complete - Save Role Onboarding + Optional PIN & Return Next Steps
router.post('/onboarding/complete', async (req, res) => {
  try {
    await ensureOnboardingColumns();
    const {
      phone,
      phone_number,
      full_name,
      fullName,
      pincode,
      latitude,
      longitude,
      full_address,
      avatar_url,
      gemini_api_key,
      geminiApiKey,
      apiKey,
      role_id,
      hub_category,
      selections,
      pin,
      pin_lock_enabled,
    } = req.body || {};
    const target = phone || phone_number;
    const done = await completeRoleOnboarding({
      phone: target,
      full_name: full_name || fullName,
      pincode,
      latitude,
      longitude,
      full_address,
      avatar_url,
      gemini_api_key: gemini_api_key || geminiApiKey || apiKey,
      role_id: role_id || hub_category || 'student',
      selections: selections || {},
      pin,
      pin_lock_enabled,
    });
    const sessionPayload = await buildAuthenticatedSessionPayload(done.setup.phone, {
      source: 'onboarding_complete',
      onboarding_completed: true,
      needs_onboarding: false,
      next_steps: done.next_steps,
      unlocked_day: done.unlocked_day || 1,
      selected_track: done.selected_track,
      selected_board: done.selected_board,
      selected_course_id: done.selected_course_id,
    });
    res.cookie('sb-access-token', sessionPayload.token, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    return res.json(sessionPayload);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// 6c-5. GET /api/auth/mode/status - Check mode-specific special inputs & reuse saved profile data
router.get('/mode/status', async (req, res) => {
  try {
    const targetPhone = req.query.phone || req.query.phone_number || '';
    const targetRole = req.query.role_id || req.query.hub || 'student';
    const ctx = await getModeRequirementsAndContext({
      phone: targetPhone,
      targetRoleId: targetRole,
    });
    return res.json({ status: 'success', ...ctx });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

// 6c-6. POST /api/auth/mode/switch - Switch mode for registered users without re-asking onboarding
router.post('/mode/switch', async (req, res) => {
  try {
    const body = req.body || {};
    const targetPhone = body.phone || body.phone_number || '';
    const out = await switchRegisteredUserMode({
      phone: targetPhone,
      role_id: body.role_id || body.roleId,
      hub_category: body.hub_category || body.hub || body.category,
      mode_inputs: body.mode_inputs || body.selections || {},
      check_special_inputs: Boolean(body.check_special_inputs),
    });
    return res.json({ status: 'success', ...out });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

// 6d. GET/POST /api/auth/wa/status - Polled by Web & Mobile (via token or phone) to auto-unlock upon WhatsApp tap
router.all('/wa/status', async (req, res) => {
  try {
    const phone = req.query.phone || req.body?.phone || req.body?.phone_number || '';
    const token = req.query.token || req.body?.token || '';
    const status = await checkWhatsAppLoginStatus({ phone, token });
    if (status.authenticated && status.token) {
      res.cookie('sb-access-token', status.token, {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
    }
    return res.json(status);
  } catch (err) {
    return res.status(500).json({ authenticated: false, error: err.message });
  }
});

// 6e. GET /api/auth/magic & POST /api/auth/magic/verify - Authenticate 1-tap WhatsApp link
router.get('/magic', async (req, res) => {
  try {
    const payload = await verifyMagicToken(req.query.token);
    res.cookie('sb-access-token', payload.token, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    return res.json(payload);
  } catch (err) {
    return res.status(401).json({ authenticated: false, error: err.message });
  }
});

router.post('/magic/verify', async (req, res) => {
  try {
    const payload = await verifyMagicToken(req.body?.token);
    res.cookie('sb-access-token', payload.token, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    return res.json(payload);
  } catch (err) {
    return res.status(401).json({ authenticated: false, error: err.message });
  }
});

// 6f. POST /api/auth/wa/revoke - Kill active sessions (web or WhatsApp 'CLOSE')
router.post('/wa/revoke', async (req, res) => {
  try {
    const phone = req.body?.phone || req.query?.phone || '';
    const result = await revokeMagicSessions(phone);
    res.clearCookie('sb-access-token', { path: '/' });
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// 6g. POST /api/auth/telegram/miniapp - Authenticate Telegram Mini App user (₹0 Meta cost)
router.post('/telegram/miniapp', async (req, res) => {
  try {
    const initData = req.body?.initData || req.headers['x-telegram-init-data'] || '';
    const verified = verifyTelegramInitData(initData);
    if (!verified.valid || !verified.user?.id) {
      return res.status(401).json({ authenticated: false, error: verified.reason || 'Invalid Telegram Mini App session' });
    }

    const tgUser = verified.user;
    const tgId = String(tgUser.id);
    const tgName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim() || tgUser.username || `Student ${tgId.slice(-4)}`;

    // Find linked profile by telegram_chat_id first
    const profRes = await pool.query(
      `SELECT * FROM profiles WHERE telegram_chat_id = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [tgId]
    ).catch(() => ({ rows: [] }));

    let profile = profRes.rows[0] || null;
    const cleanPhone = String(profile?.phone || profile?.whatsapp || '').replace(/\D/g, '').slice(-10);

    if (cleanPhone && cleanPhone.length === 10) {
      const payload = await buildAuthenticatedSessionPayload(cleanPhone, {
        source: 'telegram_miniapp',
        telegram_user: tgUser,
      });
      res.cookie('sb-access-token', payload.token, {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
      return res.json(payload);
    }

    // Create/refresh lightweight student profile keyed by tg_<id> when phone isn't linked yet
    const tgProfileId = profile?.id || `tg_${tgId}`;
    await pool.query(
      `INSERT INTO profiles (id, full_name, role, main_category, active_hub, default_module, telegram_chat_id, telegram_username, updated_at)
       VALUES ($1, $2, 'user', 'Student', 'student', '/teacho', $3, $4, NOW())
       ON CONFLICT (id) DO UPDATE SET
         full_name = COALESCE(NULLIF(profiles.full_name, ''), EXCLUDED.full_name),
         telegram_chat_id = EXCLUDED.telegram_chat_id,
         telegram_username = COALESCE(NULLIF(EXCLUDED.telegram_username, ''), profiles.telegram_username),
         updated_at = NOW()`,
      [tgProfileId, tgName, tgId, tgUser.username || '']
    ).catch(() => {});

    const jwtToken = jwt.sign(
      { id: tgProfileId, phone: '', telegram_chat_id: tgId, role: 'user', category: 'Student', fullName: tgName },
      JWT_SECRET,
      { expiresIn: '30d' }
    );
    res.cookie('sb-access-token', jwtToken, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
      authenticated: true,
      source: 'telegram_miniapp',
      token: jwtToken,
      session: { access_token: jwtToken, refresh_token: jwtToken },
      user: {
        id: tgProfileId,
        phone: '',
        fullName: tgName,
        full_name: tgName,
        role: 'user',
        category: 'Student',
        active_hub: 'student',
        telegram_chat_id: tgId,
      },
      profile: {
        id: tgProfileId,
        full_name: tgName,
        role: 'user',
        main_category: 'Student',
        active_hub: 'student',
        default_module: '/teacho',
        telegram_chat_id: tgId,
      },
      default_module: '/teacho',
      redirect_to: '/teacho',
    });
  } catch (err) {
    console.error('[TELEGRAM MINIAPP AUTH ERROR]', err);
    return res.status(500).json({ authenticated: false, error: err.message });
  }
});

// 6h. Web Push (PWA) Subscription Endpoints (₹0 push notifications for returning Web App users)
router.get('/push/status', async (req, res) => {
  const rawPhone = String(req.query.phone || '').replace(/\D/g, '').slice(-10);
  const vapidPublicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  let subscribedCount = 0;
  if (rawPhone) {
    const cntRes = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM web_push_subscriptions WHERE phone = $1 AND active = TRUE`,
      [rawPhone]
    ).catch(() => ({ rows: [{ cnt: 0 }] }));
    subscribedCount = cntRes.rows[0]?.cnt || 0;
  }
  return res.json({
    enabled: Boolean(vapidPublicKey),
    vapid_public_key: vapidPublicKey,
    subscribed_devices: subscribedCount,
  });
});

router.post('/push/subscribe', async (req, res) => {
  try {
    const sub = req.body?.subscription || req.body || {};
    const endpoint = String(sub.endpoint || '').trim();
    const p256dh = String(sub.keys?.p256dh || req.body?.p256dh || '').trim();
    const auth = String(sub.keys?.auth || req.body?.auth || '').trim();
    const cleanPhone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10) || null;
    if (!endpoint || !p256dh || !auth) {
      return res.status(400).json({ error: 'Valid push subscription endpoint and keys required' });
    }
    await pool.query(
      `INSERT INTO web_push_subscriptions (phone, endpoint, p256dh, auth, user_agent, active, updated_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, NOW())
       ON CONFLICT (endpoint) DO UPDATE SET
         phone = COALESCE(EXCLUDED.phone, web_push_subscriptions.phone),
         p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth,
         active = TRUE,
         updated_at = NOW()`,
      [cleanPhone, endpoint, p256dh, auth, String(req.headers['user-agent'] || '').slice(0, 200)]
    );
    return res.json({ success: true, subscribed: true, phone: cleanPhone });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/push/unsubscribe', async (req, res) => {
  try {
    const endpoint = String(req.body?.endpoint || '').trim();
    if (!endpoint) return res.status(400).json({ error: 'endpoint required' });
    await pool.query(`UPDATE web_push_subscriptions SET active = FALSE, updated_at = NOW() WHERE endpoint = $1`, [endpoint]);
    return res.json({ success: true, unsubscribed: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 7. GET /api/auth/me - Verify session cookie and return user profile
router.get('/me', async (req, res) => {
  try {
    let token = req.cookies ? req.cookies['sb-access-token'] : null;
    if (!token && req.headers.cookie) {
      const match = req.headers.cookie.match(/sb-access-token=([^;]+)/);
      if (match) token = match[1];
    }
    if (!token && req.headers.authorization) {
      const parts = req.headers.authorization.split(' ');
      if (parts[0] === 'Bearer' && parts[1]) token = parts[1];
    }
    if (!token && req.headers['x-supro-access-token']) {
      token = req.headers['x-supro-access-token'];
    }

    if (!token) {
      return res.json({ authenticated: false, user: null, profile: null });
    }

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch (e) {
      payload = jwt.decode(token);
    }

    if (!payload || (!payload.id && !payload.phone && !payload.sub)) {
      return res.json({ authenticated: false, user: null, profile: null });
    }

    const rawPhone = payload.phone || payload.user_metadata?.phone || '';
    let clean = rawPhone.replace(/\D/g, '').slice(-10);
    const userId = payload.id || payload.sub || (clean ? `user_${clean}` : 'user_authenticated');

    let profile = null;
    if (clean) {
      profile = await findProfileByPhone(clean);
    } else if (userId && !userId.startsWith('user_')) {
      const profRes = await pool.query(`SELECT * FROM profiles WHERE id = $1 LIMIT 1`, [userId]);
      if (profRes.rows.length > 0) profile = profRes.rows[0];
    }

    if (!clean && (profile?.phone || profile?.whatsapp)) {
      clean = (profile.phone || profile.whatsapp || '').replace(/\D/g, '').slice(-10);
    }

    const isAdmin = isPhoneAdminCheck(clean);
    const [sessionInfo, hub, staffAuthority] = await Promise.all([
      resolveWhatsAppSessionStatus(clean, profile),
      clean ? getFamilyHub(clean).catch(() => null) : Promise.resolve(null),
      clean ? getStaffAuthority(clean).catch(() => null) : Promise.resolve(null),
    ]);
    const { lastInboundIso, isWindowActive, expiresAt, hoursRemaining } = sessionInfo;
    const onboardingAnswers = profile?.onboarding_answers || {};
    const roleKey = resolveCanonicalRoleId({
      onboardingAnswers,
      activeHub: hub?.active_hub || profile?.active_hub,
      mainCategory: profile?.main_category,
      role: profile?.role || payload.role,
    });
    const resolvedRole = isAdmin ? 'admin' : roleKey;
    const resolvedCat = isAdmin
      ? 'Admin'
      : ({ student: 'Student', parent: 'Parent', educator: 'Teacher', counselor: 'Counselor' }[roleKey] || 'Student');
    const resolvedName = profile?.full_name || payload.fullName || payload.name || `User ${clean.slice(-4)}`;

    const effRole = (isAdmin || staffAuthority?.is_app_admin || staffAuthority?.is_pincode_admin) ? 'admin' : staffAuthority?.is_staff ? 'manager' : resolvedRole;
    const finalPin = profile?.pincode || hub?.geo?.pincode || '';
    const hasGem = Boolean(profile?.gemini_api_key);
    const hasPin = Boolean(profile?.pin_hash);
    const onboardingCompleted = hasCompletedRegistration(profile, finalPin, isAdmin);
    const next_steps = buildNextStepsForRole(roleKey, onboardingAnswers, hub?.geo);
    const defaultModule = sanitizeEduDefaultModule(profile?.default_module || hub?.default_module, isAdmin, resolvedRole);

    const user = {
      id: profile?.id || userId,
      username: profile?.username || clean,
      phone: clean,
      whatsapp: clean,
      email: profile?.email || payload.email || '',
      role: effRole,
      staff_authority: staffAuthority,
      category: resolvedCat,
      fullName: resolvedName,
      full_name: resolvedName,
      pincode: finalPin,
      district: profile?.district || hub?.geo?.district || '',
      area: profile?.village || hub?.geo?.area || hub?.geo?.village || '',
      full_address: profile?.full_address || profile?.location || hub?.geo?.full_address || '',
      avatar_url: profile?.avatar_url || '',
      pin_lock_enabled: profile?.pin_lock_enabled !== false,
      active_hub: hub?.active_hub || profile?.active_hub || 'family',
      app_metadata: {},
      user_metadata: {
        id: profile?.id || userId,
        phone: clean,
        fullName: resolvedName,
        role: resolvedRole,
        category: resolvedCat,
        last_whatsapp_inbound_at: lastInboundIso
      }
    };

    const finalProfile = {
      ...(profile || {
        id: userId,
        full_name: resolvedName,
        phone: clean,
        whatsapp: clean,
        role: resolvedRole,
        main_category: resolvedCat,
        account_id: 'f21e8cdb-e27d-41fa-9aa4-af06ccdc0feb',
        account_role: resolvedRole === 'admin' ? 'admin' : 'owner',
      }),
      last_whatsapp_inbound_at: lastInboundIso,
      is_whatsapp_session_active: isWindowActive || isAdmin,
      whatsapp_window_expires_at: expiresAt,
      whatsapp_hours_remaining: isWindowActive ? hoursRemaining : (isAdmin ? 24 : 0),
    };

    return res.json({
      authenticated: true,
      user,
      profile: finalProfile,
      family: hub?.family || null,
      members: hub?.members || [],
      geo: hub?.geo || null,
      active_hub: hub?.active_hub || profile?.active_hub || 'family',
      effective_role_id: roleKey,
      default_module: defaultModule,
      pincode: finalPin,
      username: profile?.username || clean,
      pin_lock_enabled: profile?.pin_lock_enabled !== false,
      hasPin,
      has_pin: hasPin,
      needs_pin_setup: !hasPin,
      has_gemini_key: hasGem,
      needs_location_setup: !finalPin,
      needs_gemini_setup: false,
      needs_profile_setup: !hasPin,
      onboarding_completed: onboardingCompleted,
      needs_onboarding: !isAdmin && !onboardingCompleted,
      onboarding_answers: onboardingAnswers,
      telegram_linked: Boolean(profile?.telegram_chat_id),
      next_steps,
      gemini_key_url: 'https://aistudio.google.com/apikey',
      driver_profile: null,
      last_whatsapp_inbound_at: lastInboundIso,
      is_whatsapp_session_active: isWindowActive || isAdmin,
      whatsapp_window_expires_at: expiresAt,
      whatsapp_hours_remaining: isWindowActive ? hoursRemaining : (isAdmin ? 24 : 0),
      token
    });
  } catch (err) {
    console.error('[AUTH ME ERROR]', err);
    return res.status(500).json({ authenticated: false, error: err.message });
  }
});

module.exports = router;
