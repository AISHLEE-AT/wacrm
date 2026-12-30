const { pool } = require('../db');
const { normalizePhone } = require('./geo');

let _alertsSchemaEnsured = false;

async function ensureAdminAlertsSchema() {
  if (_alertsSchemaEnsured) return;
  await pool
    .query(`
      CREATE TABLE IF NOT EXISTS public.edu_admin_broadcast_alerts (
        id SERIAL PRIMARY KEY,
        title VARCHAR(160) NOT NULL,
        message TEXT NOT NULL,
        priority VARCHAR(16) NOT NULL DEFAULT 'important',
        target_track VARCHAR(48) NOT NULL DEFAULT 'ALL',
        target_module VARCHAR(32) NOT NULL DEFAULT 'all',
        action_url TEXT DEFAULT '',
        sent_by VARCHAR(64) DEFAULT 'admin',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_edu_admin_alerts_active
        ON public.edu_admin_broadcast_alerts (is_active, created_at DESC);

      CREATE TABLE IF NOT EXISTS public.edu_alert_reads (
        alert_id INTEGER NOT NULL,
        user_phone VARCHAR(24) NOT NULL,
        read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (alert_id, user_phone)
      );
    `)
    .catch(() => {});
  _alertsSchemaEnsured = true;
}

function normalizeAlertPriority(raw = 'important') {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'urgent' || s === 'high' || s === 'critical') return 'urgent';
  if (s === 'info' || s === 'normal' || s === 'general') return 'info';
  return 'important';
}

async function sendAdminBroadcastAlert({
  title = '',
  message = '',
  priority = 'important',
  targetTrack = 'ALL',
  targetModule = 'all',
  actionUrl = '',
  sendTelegram = true,
  sentBy = 'admin',
  expiresHours = 168,
} = {}) {
  await ensureAdminAlertsSchema();
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) throw new Error('Alert message is required');
  const cleanTitle = String(title || 'Important Admin Announcement').trim().slice(0, 160);
  const cleanPriority = normalizeAlertPriority(priority);
  const cleanTrack = String(targetTrack || 'ALL').trim() || 'ALL';
  const normTrack = cleanTrack.toUpperCase() === 'ALL' ? 'ALL' : cleanTrack.toLowerCase();
  const cleanMod = String(targetModule || 'all').trim().toLowerCase().slice(0, 32) || 'all';
  const cleanUrl = String(actionUrl || '').trim().slice(0, 400);
  const hrs = Math.max(1, Math.min(24 * 60, Number(expiresHours || 168)));
  const expiresAt = new Date(Date.now() + hrs * 3600 * 1000).toISOString();

  const ins = await pool.query(
    `INSERT INTO public.edu_admin_broadcast_alerts (
       title, message, priority, target_track, target_module, action_url, sent_by, is_active, expires_at, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8::timestamptz, NOW())
     RETURNING *`,
    [cleanTitle, cleanMsg, cleanPriority, normTrack, cleanMod, cleanUrl, String(sentBy || 'admin').slice(0, 64), expiresAt]
  );

  const alertRow = ins.rows[0] || {
    id: Date.now(),
    title: cleanTitle,
    message: cleanMsg,
    priority: cleanPriority,
    target_track: normTrack,
    target_module: cleanMod,
    action_url: cleanUrl,
    sent_by: sentBy || 'admin',
    is_active: true,
    expires_at: expiresAt,
    created_at: new Date().toISOString(),
  };

  let tgDeliveredCount = 0;
  if (sendTelegram) {
    try {
      const { sendTelegramMessage } = require('./telegramBotService');
      let chatsRes;
      if (normTrack === 'ALL') {
        chatsRes = await pool
          .query(
            `SELECT DISTINCT telegram_chat_id
             FROM public.profiles
             WHERE telegram_chat_id IS NOT NULL AND telegram_chat_id <> ''
             LIMIT 500`
          )
          .catch(() => ({ rows: [] }));
      } else {
        chatsRes = await pool
          .query(
            `SELECT DISTINCT p.telegram_chat_id
             FROM public.profiles p
             LEFT JOIN public.tuto_student_profiles sp ON RIGHT(REGEXP_REPLACE(COALESCE(sp.user_phone, ''), '\\D', '', 'g'), 10) = RIGHT(REGEXP_REPLACE(COALESCE(p.phone, p.whatsapp, ''), '\\D', '', 'g'), 10)
             WHERE p.telegram_chat_id IS NOT NULL AND p.telegram_chat_id <> ''
               AND (LOWER(COALESCE(sp.academic_class, '')) = $1 OR LOWER(COALESCE(sp.exam_goal, '')) = $1)
             LIMIT 500`,
            [normTrack]
          )
          .catch(() => ({ rows: [] }));
      }

      const prioIcon = cleanPriority === 'urgent' ? '🚨' : cleanPriority === 'important' ? '📢' : 'ℹ️';
      const tgText =
        `${prioIcon} <b>AISOLOGY ADMIN NOTICE · ${cleanPriority.toUpperCase()}</b>\n` +
        `<b>${cleanTitle.replace(/[<>&]/g, '')}</b>\n\n` +
        `${cleanMsg.replace(/[<>&]/g, '')}` +
        (cleanUrl ? `\n\n🔗 ${cleanUrl}` : '');

      const tgRows = chatsRes.rows || [];
      for (const row of tgRows) {
        if (!row.telegram_chat_id) continue;
        const ok = await sendTelegramMessage(row.telegram_chat_id, tgText, {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: '🚀 Open AISOLOGY App', web_app: { url: 'https://aisology.win/?tg_mini=1' } }]],
          },
        }).catch(() => null);
        if (ok) tgDeliveredCount += 1;
      }
    } catch {}
  }

  return {
    alert: alertRow,
    telegram_notified_count: tgDeliveredCount,
  };
}

async function listActiveAdminAlerts({
  phone = '',
  track = 'ALL',
  moduleName = 'all',
  limit = 20,
} = {}) {
  await ensureAdminAlertsSchema();
  const { clean10 } = normalizePhone(phone || '');
  const cleanTrack = String(track || 'ALL').trim().toLowerCase();
  const cleanMod = String(moduleName || 'all').trim().toLowerCase();
  const lim = Math.max(1, Math.min(50, Number(limit) || 20));

  const res = await pool
    .query(
      `SELECT id, title, message, priority, target_track, target_module, action_url, sent_by, is_active, expires_at, created_at
       FROM public.edu_admin_broadcast_alerts
       WHERE is_active = TRUE
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at DESC
       LIMIT $1`,
      [lim * 2]
    )
    .catch(() => ({ rows: [] }));

  let readSet = new Set();
  if (clean10) {
    const readRes = await pool
      .query(`SELECT alert_id FROM public.edu_alert_reads WHERE user_phone = $1`, [clean10])
      .catch(() => ({ rows: [] }));
    readSet = new Set((readRes.rows || []).map((r) => String(r.alert_id)));
  }

  const filtered = (res.rows || [])
    .filter((a) => {
      if (a.is_active === false) return false;
      const tTrack = String(a.target_track || 'ALL').trim().toLowerCase();
      const tMod = String(a.target_module || 'all').trim().toLowerCase();
      const trackOk = tTrack === 'all' || !cleanTrack || cleanTrack === 'all' || tTrack === cleanTrack;
      const modOk = tMod === 'all' || !cleanMod || cleanMod === 'all' || tMod === cleanMod;
      return trackOk && modOk;
    })
    .slice(0, lim)
    .map((a) => ({
      ...a,
      id: a.id,
      is_read: readSet.has(String(a.id)),
    }));

  const unreadCount = filtered.filter((a) => !a.is_read).length;
  return {
    alerts: filtered,
    unread_count: unreadCount,
    latest_alert: filtered[0] || null,
  };
}

async function markAdminAlertsRead({ phone = '', alertId = null, markAll = false } = {}) {
  await ensureAdminAlertsSchema();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) return { marked: 0 };

  if (markAll) {
    const active = await listActiveAdminAlerts({ phone: clean10, limit: 30 });
    for (const a of active.alerts || []) {
      await pool
        .query(
          `INSERT INTO public.edu_alert_reads (alert_id, user_phone, read_at)
           VALUES ($1, $2, NOW()) ON CONFLICT (alert_id, user_phone) DO NOTHING`,
          [Number(a.id), clean10]
        )
        .catch(() => {});
    }
    return { marked: (active.alerts || []).length };
  }

  if (alertId) {
    await pool
      .query(
        `INSERT INTO public.edu_alert_reads (alert_id, user_phone, read_at)
         VALUES ($1, $2, NOW()) ON CONFLICT (alert_id, user_phone) DO NOTHING`,
        [Number(alertId), clean10]
      )
      .catch(() => {});
    return { marked: 1 };
  }
  return { marked: 0 };
}

async function deactivateAdminAlert(alertId) {
  await ensureAdminAlertsSchema();
  await pool
    .query(`UPDATE public.edu_admin_broadcast_alerts SET is_active = FALSE WHERE id::text = $1`, [String(alertId)])
    .catch(() => {});
  return { deactivated: true, id: String(alertId) };
}

module.exports = {
  ensureAdminAlertsSchema,
  sendAdminBroadcastAlert,
  listActiveAdminAlerts,
  markAdminAlertsRead,
  deactivateAdminAlert,
};
