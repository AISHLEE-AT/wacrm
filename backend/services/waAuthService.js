const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { pool } = require('../db');
const { JWT_SECRET } = require('../middleware/auth');
const { normalizePhone } = require('./geo');
const { getFamilyHub, quickSetupUserAndFamily } = require('./familyService');
const { getStaffAuthority } = require('./pincodeAdminService');
const {
  ensureOnboardingColumns,
  hasCompletedRegistration,
  resolveCanonicalRoleId,
  buildNextStepsForRole,
} = require('./onboardingFlowService');

const PUBLIC_WEB_APP_URL = (process.env.SUPRO_WEB_APP_URL || 'https://aisology.win').replace(/\/$/, '');
const WABA_NUMBER = '916381029380';
const TELEGRAM_BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || 'Aishleetech_bot').replace(/^@/, '').trim();
const ADMIN_PHONES = ['6381029380', '916381029380', '9486335870', '919486335870'];

function isAdminPhone(phone) {
  const clean = normalizePhone(phone).clean10;
  return ADMIN_PHONES.some((ap) => ap.slice(-10) === clean);
}

function buildMagicUrl(token) {
  return `${PUBLIC_WEB_APP_URL}/?token=${encodeURIComponent(token)}`;
}

async function upsertOtp(phoneVariants, otp, expiresAt) {
  for (const ph of phoneVariants) {
    if (!ph) continue;
    await pool.query(
      `INSERT INTO whatsapp_otps (phone_number, otp, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone_number) DO UPDATE SET otp = EXCLUDED.otp, expires_at = EXCLUDED.expires_at`,
      [ph, otp, expiresAt]
    ).catch(() => {});
  }
}

/**
 * Initiates a PENDING WhatsApp Magic Link + OTP / Zero-Input 1-Tap session from Web / Mobile UI.
 */
async function initWhatsAppLogin({ phone = '', pincode, latitude, longitude, source = 'web' }) {
  const { clean10 } = phone ? normalizePhone(phone) : { clean10: '' };
  const hasPhone = Boolean(clean10 && clean10.length === 10);

  if (hasPhone && (pincode || (latitude && longitude))) {
    await quickSetupUserAndFamily({
      phone: clean10,
      pincode,
      latitude,
      longitude,
    }).catch(() => {});
  }

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const otpExpiresAt = new Date(Date.now() + 5 * 60 * 1000);

  if (!hasPhone) {
    const loginCode = `WIN${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const token = `aisology_${crypto.randomBytes(12).toString('hex')}`;
    await pool.query(
      `INSERT INTO magic_login_tokens (token, phone, otp_code, status, source, expires_at, created_at)
       VALUES ($1, $2, $3, 'PENDING', $4, $5, NOW())`,
      [token, 'PENDING_WA', loginCode, `${source}_1tap`, expiresAt]
    );
    const magicUrl = buildMagicUrl(token);
    const waText = `Aisology Login (${loginCode})\nJust tap Send to sign in automatically to Aisology App & Web!`;
    const encoded = encodeURIComponent(waText);
    return {
      zero_input: true,
      phone: '',
      otp: loginCode,
      login_code: loginCode,
      token,
      magic_url: magicUrl,
      wa_deep_link: `https://wa.me/${WABA_NUMBER}?text=${encoded}`,
      wa_app_link: `whatsapp://send?phone=${WABA_NUMBER}&text=${encoded}`,
      waba_phone: WABA_NUMBER,
      expires_at: expiresAt.toISOString(),
    };
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const token = `supro_magic_${crypto.randomBytes(12).toString('hex')}`;

  await pool.query(
    `INSERT INTO magic_login_tokens (token, phone, otp_code, status, source, expires_at, created_at)
     VALUES ($1, $2, $3, 'PENDING', $4, $5, NOW())`,
    [token, clean10, otp, source, expiresAt]
  );

  await upsertOtp([clean10, `91${clean10}`], otp, otpExpiresAt);

  const magicUrl = buildMagicUrl(token);
  const waText = `Aisology Login\nMobile: ${clean10}\nCode: ${otp}\n\nTap Send to unlock Aisology Web & Mobile instantly.`;
  const encoded = encodeURIComponent(waText);
  const waDeepLink = `https://wa.me/${WABA_NUMBER}?text=${encoded}`;
  const waAppLink = `whatsapp://send?phone=${WABA_NUMBER}&text=${encoded}`;

  return {
    zero_input: false,
    phone: clean10,
    otp,
    token,
    magic_url: magicUrl,
    wa_deep_link: waDeepLink,
    wa_app_link: waAppLink,
    waba_phone: WABA_NUMBER,
    expires_at: expiresAt.toISOString(),
  };
}

/**
 * Called from WhatsApp webhook when user sends LOGIN / HI / WINxxxxxx / requesting otp / PIN.
 * Activates pending web/mobile sessions (both phone-keyed and zero-input token-keyed) AND returns magic link + OTP.
 */
async function activateWhatsAppLogin({ fromNumber, extractedPhone, loginCode = '', contactName }) {
  const senderClean = normalizePhone(fromNumber).clean10;
  const targetClean = normalizePhone(extractedPhone || fromNumber).clean10;
  const targetPhones = Array.from(new Set([senderClean, targetClean].filter((p) => p && p.length === 10)));
  const cleanCode = String(loginCode || '').trim().toUpperCase();

  // Preserve the exact pending OTP shown in the user's app/web screen if one is already waiting!
  let otp = Math.floor(100000 + Math.random() * 900000).toString();
  if (targetPhones.length > 0) {
    const existingPending = await pool.query(
      `SELECT otp_code FROM magic_login_tokens
       WHERE phone = ANY($1::text[]) AND status = 'PENDING' AND expires_at > NOW() AND otp_code IS NOT NULL
       ORDER BY created_at DESC LIMIT 1`,
      [targetPhones]
    ).catch(() => ({ rows: [] }));
    if (existingPending.rows[0]?.otp_code && /^\d{6}$/.test(String(existingPending.rows[0].otp_code))) {
      otp = String(existingPending.rows[0].otp_code);
    }
  }

  const token = `supro_magic_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const otpExpiresAt = new Date(Date.now() + 5 * 60 * 1000);

  for (const ph of targetPhones) {
    // Correlate canonical profile + users + families + family_members + contacts atomically
    await quickSetupUserAndFamily({
      phone: ph,
      full_name: (contactName && !contactName.startsWith('WhatsApp User')) ? contactName : undefined,
      markWhatsappInbound: true,
    }).catch(() => {});

    // Activate any waiting zero-input 1-Tap session matched by WINxxxxxx code!
    if (cleanCode && ph === (targetClean || senderClean)) {
      await pool.query(
        `UPDATE magic_login_tokens
         SET phone = $1, status = 'ACTIVE', activated_at = NOW()
         WHERE otp_code = $2 AND status = 'PENDING' AND expires_at > NOW()`,
        [ph, cleanCode]
      ).catch(() => {});
    }

    // Activate any waiting PENDING sessions from web/mobile
    await pool.query(
      `UPDATE magic_login_tokens
       SET status = 'ACTIVE', activated_at = NOW(), otp_code = COALESCE(otp_code, $2)
       WHERE phone = $1 AND status = 'PENDING' AND expires_at > NOW()`,
      [ph, otp]
    ).catch(() => {});

    // Issue fresh active magic link for this WhatsApp user
    await pool.query(
      `INSERT INTO magic_login_tokens (token, phone, otp_code, status, source, expires_at, created_at, activated_at)
       VALUES ($1, $2, $3, 'ACTIVE', 'whatsapp_inbound', $4, NOW(), NOW())`,
      [ph === targetClean ? token : `${token}_${ph.slice(-4)}`, ph, otp, expiresAt]
    ).catch(() => {});

    await upsertOtp([ph, `91${ph}`], otp, otpExpiresAt);
  }

  return {
    phone: targetClean || senderClean,
    otp,
    token,
    magic_url: buildMagicUrl(token),
    expires_at: expiresAt.toISOString(),
  };
}

/**
 * Initiates a FIRST-TIME ONLY Telegram OTP fallback session.
 * Rejects with PIN_ALREADY_SET if the user already has a 4-digit PIN set!
 */
async function initTelegramFirstTimeOtp({ phone, source = 'web' }) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10 || clean10.length !== 10) {
    throw new Error('Valid 10-digit mobile number is required');
  }

  const profRes = await pool.query(
    `SELECT id, full_name, pin_hash, telegram_chat_id FROM profiles
     WHERE phone = $1 OR whatsapp = $1 OR phone = $2 OR whatsapp = $2
     ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
    [clean10, `91${clean10}`]
  ).catch(() => ({ rows: [] }));
  const profile = profRes.rows[0] || null;

  if (profile?.pin_hash) {
    const err = new Error('Your 4-digit PIN is already configured. Telegram OTP is only for first-time account setup — please unlock with your 4-digit PIN or WhatsApp OTP.');
    err.code = 'PIN_ALREADY_SET';
    err.status = 403;
    throw err;
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const token = `supro_tg_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await pool.query(
    `INSERT INTO magic_login_tokens (token, phone, otp_code, status, source, expires_at, created_at)
     VALUES ($1, $2, $3, 'PENDING', $4, $5, NOW())`,
    [token, clean10, otp, `telegram_first_time_${source}`, expiresAt]
  ).catch(() => {});

  await upsertOtp([clean10, `91${clean10}`], otp, otpExpiresAt);

  const tgDeepLink = `https://t.me/${TELEGRAM_BOT_USERNAME}?start=otp_${clean10}`;
  const tgAppLink = `tg://resolve?domain=${TELEGRAM_BOT_USERNAME}&start=otp_${clean10}`;
  const tgMirrorLink = `https://telegram.me/${TELEGRAM_BOT_USERNAME}?start=otp_${clean10}`;
  let deliveredDirect = false;

  if (profile?.telegram_chat_id) {
    try {
      const { sendTelegramMessage } = require('./telegramBotService');
      const sent = await sendTelegramMessage(
        profile.telegram_chat_id,
        `🔐 *AISOLOGY First-Time Setup OTP*\n\n` +
          `📱 Mobile: *+91 ${clean10}*\n` +
          `🔢 *6-Digit OTP:* *${otp}*\n\n` +
          `Enter this code in your AISOLOGY Web / Mobile App, then create your permanent 4-digit PIN.`
      );
      deliveredDirect = Boolean(sent?.ok);
    } catch (_) {}
  }

  return {
    success: true,
    phone: clean10,
    otp_expires_at: otpExpiresAt.toISOString(),
    bot_username: TELEGRAM_BOT_USERNAME,
    tg_deep_link: tgDeepLink,
    tg_app_link: tgAppLink,
    tg_mirror_link: tgMirrorLink,
    delivered_direct: deliveredDirect,
    first_time_only: true,
  };
}

/**
 * Called by Telegram bot webhook when user opens /start otp_<phone> or shares contact during first-time OTP setup.
 */
async function activateTelegramFirstTimeOtp({ phone, telegramChatId, telegramUsername = '', fullName = '' }) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10 || clean10.length !== 10) return null;

  await quickSetupUserAndFamily({
    phone: clean10,
    full_name: fullName || undefined,
  }).catch(() => {});

  if (telegramChatId) {
    await pool.query(
      `UPDATE profiles
       SET telegram_chat_id = $1,
           telegram_username = COALESCE(NULLIF($2, ''), telegram_username),
           updated_at = NOW()
       WHERE phone = $3 OR whatsapp = $3`,
      [String(telegramChatId), String(telegramUsername || ''), clean10]
    ).catch(() => {});
  }

  // Reuse pending Telegram OTP if present, else generate fresh one
  let otp = Math.floor(100000 + Math.random() * 900000).toString();
  const pendRes = await pool.query(
    `SELECT token, otp_code FROM magic_login_tokens
     WHERE phone = $1 AND status = 'PENDING' AND expires_at > NOW() AND otp_code IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    [clean10]
  ).catch(() => ({ rows: [] }));
  if (pendRes.rows[0]?.otp_code && /^\d{6}$/.test(String(pendRes.rows[0].otp_code))) {
    otp = String(pendRes.rows[0].otp_code);
  }

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await upsertOtp([clean10, `91${clean10}`], otp, otpExpiresAt);

  // Also activate waiting browser / app poll seamlessly when user hits Start in Telegram
  const upd = await pool.query(
    `UPDATE magic_login_tokens
     SET status = 'ACTIVE', activated_at = NOW()
     WHERE phone = $1 AND status = 'PENDING' AND expires_at > NOW()`,
    [clean10]
  ).catch(() => ({ rowCount: 0 }));

  if (!upd.rowCount) {
    const token = `supro_tg_${crypto.randomBytes(12).toString('hex')}`;
    await pool.query(
      `INSERT INTO magic_login_tokens (token, phone, otp_code, status, source, expires_at, created_at, activated_at)
       VALUES ($1, $2, $3, 'ACTIVE', 'telegram_otp_inbound', $4, NOW(), NOW())`,
      [token, clean10, otp, expiresAt]
    ).catch(() => {});
  }

  return { phone: clean10, otp };
}

async function buildAuthenticatedSessionPayload(clean10, extra = {}) {
  await ensureOnboardingColumns();
  let hub = await getFamilyHub(clean10, { includeGeminiKey: true }).catch(() => null);
  if (!hub?.profile || !hub?.family) {
    await quickSetupUserAndFamily({ phone: clean10, markWhatsappInbound: true }).catch(() => null);
    hub = await getFamilyHub(clean10, { includeGeminiKey: true }).catch(() => hub);
  }
  const profile = hub?.profile || {};

  const staffAuthority = await getStaffAuthority(clean10).catch(() => null);
  const isAdmin = isAdminPhone(clean10) || Boolean(staffAuthority?.is_app_admin || staffAuthority?.is_pincode_admin);
  const resolvedRole = isAdmin ? 'admin' : staffAuthority?.is_staff ? 'manager' : (profile.role || 'user');
  const resolvedCat = isAdmin ? 'Admin' : (profile.main_category || 'Traveller');
  const resolvedName = profile.full_name || hub?.family?.family_name || (isAdmin ? 'Admin-RAJA' : `Aisology User`);
  const defaultModule = profile.default_module || (isAdmin ? '/admin/tuto' : (resolvedRole === 'driver' ? '/drivo' : '/tuto'));

  const jwtToken = jwt.sign(
    { id: profile.id || `user_${clean10}`, phone: clean10, role: resolvedRole, category: resolvedCat },
    JWT_SECRET,
    { expiresIn: '30d' }
  );

  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const finalPin = profile.pincode || hub?.geo?.pincode || null;
  const hasGem = Boolean(hub?.has_gemini_key || profile.gemini_api_key);
  const hasPin = Boolean(hub?.has_pin || profile.pin_hash);
  const onboardingCompleted = hasCompletedRegistration(profile, finalPin, isAdmin);
  const onboardingAnswers = profile.onboarding_answers || {};
  const needsOnboarding = !isAdmin && !onboardingCompleted;
  const roleKey = isAdmin
    ? 'admin'
    : resolveCanonicalRoleId({
        onboardingAnswers,
        activeHub: hub?.active_hub || profile.active_hub,
        mainCategory: profile.main_category,
        role: resolvedRole,
      });
  const next_steps = buildNextStepsForRole(roleKey, onboardingAnswers, hub?.geo);

  return {
    success: true,
    authenticated: true,
    is_admin: isAdmin,
    staff_authority: staffAuthority,
    unlocked: true,
    token: jwtToken,
    session: {
      access_token: jwtToken,
      refresh_token: jwtToken,
    },
    user: {
      id: profile.id || `user_${clean10}`,
      username: profile.username || clean10,
      phone: clean10,
      whatsapp: clean10,
      fullName: resolvedName,
      full_name: resolvedName,
      role: resolvedRole,
      category: resolvedCat,
      staff_authority: staffAuthority,
      pincode: finalPin,
      district: profile.district || hub?.geo?.district || null,
      area: profile.village || hub?.geo?.area || hub?.geo?.village || null,
      full_address: profile.full_address || profile.location || hub?.geo?.full_address || '',
      avatar_url: profile.avatar_url || '',
      pin_lock_enabled: profile.pin_lock_enabled !== false,
      active_hub: hub?.active_hub || profile.active_hub || 'family',
      upi_id: profile.upi_id || '',
      location: profile.full_address || profile.location || hub?.geo?.full_address || '',
      gemini_api_key: profile.gemini_api_key || '',
      last_whatsapp_inbound_at: nowIso,
    },
    profile: {
      ...profile,
      username: profile.username || clean10,
      phone: clean10,
      whatsapp: clean10,
      full_address: profile.full_address || profile.location || hub?.geo?.full_address || '',
      pin_lock_enabled: profile.pin_lock_enabled !== false,
      last_whatsapp_inbound_at: nowIso,
      is_whatsapp_session_active: true,
      whatsapp_window_expires_at: expiresAtIso,
      whatsapp_hours_remaining: 24,
    },
    family: hub?.family || null,
    members: hub?.members || [],
    geo: hub?.geo || null,
    username: profile.username || clean10,
    pin_lock_enabled: profile.pin_lock_enabled !== false,
    active_hub: hub?.active_hub || profile.active_hub || 'family',
    effective_role_id: roleKey,
    default_module: defaultModule,
    redirectUrl: defaultModule,
    redirect_to: defaultModule,
    local_services: hub?.local_services || {},
    pincode: finalPin,
    hasPin,
    has_pin: hasPin,
    needs_pin_setup: !hasPin,
    has_gemini_key: hasGem,
    needs_location_setup: !finalPin,
    needs_gemini_setup: false,
    gemini_key_url: 'https://aistudio.google.com/apikey',
    needs_profile_setup: !finalPin,
    onboarding_completed: onboardingCompleted,
    needs_onboarding: needsOnboarding,
    onboarding_answers: onboardingAnswers,
    telegram_linked: Boolean(profile.telegram_chat_id),
    next_steps,
    last_whatsapp_inbound_at: nowIso,
    is_whatsapp_session_active: true,
    whatsapp_window_expires_at: expiresAtIso,
    whatsapp_hours_remaining: 24,
    ...extra,
  };
}

/**
 * Verifies a magic token clicked from WhatsApp (works from Web & Mobile).
 */
async function verifyMagicToken(token) {
  if (!token) throw new Error('Magic token is required');
  const res = await pool.query(
    `SELECT * FROM magic_login_tokens WHERE token = $1 LIMIT 1`,
    [String(token).trim()]
  );
  const row = res.rows[0];
  if (!row) {
    throw new Error('Invalid magic login link. Send LOGIN on WhatsApp for a fresh link.');
  }
  if (row.status === 'REVOKED') {
    throw new Error('This session was closed via WhatsApp. Send LOGIN on WhatsApp to unlock.');
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw new Error('This magic link expired (15 min limit). Send LOGIN on WhatsApp for a new one.');
  }

  await pool.query(
    `UPDATE magic_login_tokens SET status = 'ACTIVE', activated_at = COALESCE(activated_at, NOW()), used_at = NOW() WHERE token = $1`,
    [row.token]
  );

  return buildAuthenticatedSessionPayload(row.phone, { source: 'whatsapp_magic_link' });
}

/**
 * Checks if a waiting Web or Mobile browser/app login has been unlocked via WhatsApp!
 * Supports lookup by zero-input [token] OR 10-digit [phone].
 */
async function checkWhatsAppLoginStatus(phoneOrOpts, maybeToken = '') {
  const opts = typeof phoneOrOpts === 'object' && phoneOrOpts !== null
    ? phoneOrOpts
    : { phone: phoneOrOpts, token: maybeToken };

  const cleanToken = String(opts.token || '').trim();
  if (cleanToken) {
    const tRes = await pool.query(
      `SELECT * FROM magic_login_tokens WHERE token = $1 LIMIT 1`,
      [cleanToken]
    );
    const row = tRes.rows[0];
    if (!row) {
      return { authenticated: false, status: 'NONE', token: cleanToken };
    }
    if (row.status === 'REVOKED') {
      return { authenticated: false, locked: true, status: 'REVOKED', token: cleanToken };
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return { authenticated: false, status: 'EXPIRED', token: cleanToken };
    }
    const rowClean10 = row.phone && !/^PENDING/i.test(row.phone) ? normalizePhone(row.phone).clean10 : '';
    if (row.status === 'ACTIVE' && rowClean10.length === 10) {
      return buildAuthenticatedSessionPayload(rowClean10, {
        status: 'ACTIVE',
        source: 'whatsapp_one_tap',
        magic_token: row.token,
      });
    }
    return { authenticated: false, status: row.status, token: cleanToken };
  }

  const { clean10 } = normalizePhone(opts.phone || '');
  if (!clean10 || clean10.length !== 10) {
    return { authenticated: false, status: 'INVALID_PHONE' };
  }

  const res = await pool.query(
    `SELECT * FROM magic_login_tokens
     WHERE phone = $1 AND expires_at > NOW()
     ORDER BY COALESCE(activated_at, created_at) DESC LIMIT 1`,
    [clean10]
  );
  const row = res.rows[0];
  if (!row) {
    return { authenticated: false, status: 'NONE', phone: clean10 };
  }
  if (row.status === 'REVOKED') {
    return { authenticated: false, locked: true, status: 'REVOKED', phone: clean10 };
  }
  if (row.status === 'ACTIVE') {
    return buildAuthenticatedSessionPayload(clean10, { status: 'ACTIVE', source: 'whatsapp_handoff' });
  }
  return { authenticated: false, status: row.status, phone: clean10 };
}

/**
 * Remote kill-switch from WhatsApp ('CLOSE' / 'LOGOUT' / 'LOCK') or Web Logout.
 */
async function revokeMagicSessions(phone) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10) return { revoked: 0 };
  const upd = await pool.query(
    `UPDATE magic_login_tokens SET status = 'REVOKED' WHERE phone = $1 AND status != 'REVOKED'`,
    [clean10]
  );
  return { phone: clean10, revoked: upd.rowCount || 0 };
}

module.exports = {
  PUBLIC_WEB_APP_URL,
  WABA_NUMBER,
  TELEGRAM_BOT_USERNAME,
  initWhatsAppLogin,
  activateWhatsAppLogin,
  initTelegramFirstTimeOtp,
  activateTelegramFirstTimeOtp,
  verifyMagicToken,
  checkWhatsAppLoginStatus,
  revokeMagicSessions,
  buildAuthenticatedSessionPayload,
};
