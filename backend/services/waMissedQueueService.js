const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { sendWhatsAppMessage, sendInteractiveButtons } = require('./whatsapp');

const OFFICIAL_CALL_NUMBER = process.env.OFFICIAL_SUPPORT_CALL_NUMBER || '+919486335870';
const WINDOW_24H_MS = (23 * 60 + 40) * 60 * 1000;

async function isWindowActiveForPhone(clean10) {
  const r = await pool.query(
    `SELECT last_whatsapp_inbound_at, wa_call_fallback_enabled, wa_wait_mode_on_expiry
     FROM public.profiles
     WHERE phone = $1 OR whatsapp = $1
     ORDER BY last_whatsapp_inbound_at DESC NULLS LAST
     LIMIT 1`,
    [clean10]
  ).catch(() => ({ rows: [] }));

  const row = r.rows[0] || {};
  const lastTs = row.last_whatsapp_inbound_at ? new Date(row.last_whatsapp_inbound_at).getTime() : 0;
  const open = lastTs > 0 && Date.now() - lastTs <= WINDOW_24H_MS;
  return {
    window_open: open,
    last_inbound_at: row.last_whatsapp_inbound_at || null,
    call_fallback_enabled: row.wa_call_fallback_enabled !== false,
    wait_mode_on_expiry: row.wa_wait_mode_on_expiry !== false,
  };
}

/**
 * Sends immediately if 24h Meta window is active; if expired, waits cleanly without paid template spam,
 * queues into `wa_missed_notifications_queue` in sequence order, and flags call fallback option.
 */
async function enqueueOrSendWhatsApp({
  phone,
  toWa = null,
  category = 'GENERAL',
  title,
  body,
  forceQueue = false,
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone required');
  const waTarget = toWa || `91${clean10}`;

  // Zero-Waste Priority 1: Deliver free via Telegram Bot if user linked Telegram
  if (!forceQueue) {
    try {
      const { tryDeliverFreeTelegramAlert } = require('./telegramBotService');
      const tgOut = await tryDeliverFreeTelegramAlert(clean10, `[${category}] ${title}`, body);
      if (tgOut?.sent) {
        return {
          action: 'SENT_FREE_TELEGRAM',
          queued: false,
          sent: true,
          channel: 'telegram',
          messageId: tgOut.message_id || null,
        };
      }
    } catch (_) {}
  }

  const state = await isWindowActiveForPhone(clean10);

  if (!forceQueue && state.window_open) {
    const out = await sendWhatsAppMessage(waTarget, `*[${category}] ${title}*\n${body}`).catch((err) => ({
      success: false,
      error: err?.message,
    }));
    return {
      action: 'SENT_IMMEDIATELY',
      queued: false,
      sent: Boolean(out?.success),
      messageId: out?.messageId || null,
    };
  }

  const seqRes = await pool.query(
    `SELECT COALESCE(MAX(sequence_no), 0) + 1 AS next_seq FROM public.wa_missed_notifications_queue WHERE phone = $1`,
    [clean10]
  );
  const nextSeq = Number(seqRes.rows[0]?.next_seq || 1);

  const ins = await pool.query(
    `INSERT INTO public.wa_missed_notifications_queue (
       phone, wa_id, sequence_no, category, title, body, call_fallback_offered, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued_waiting_wakeup')
     RETURNING *`,
    [
      clean10,
      waTarget,
      nextSeq,
      String(category || 'GENERAL').slice(0, 40),
      String(title || 'AISOLOGY Alert').slice(0, 160),
      String(body || ''),
      Boolean(state.call_fallback_enabled),
    ]
  );

  if (state.call_fallback_enabled) {
    await pool.query(
      `UPDATE public.profiles SET wa_last_call_triggered_at = NOW() WHERE phone = $1 OR whatsapp = $1`,
      [clean10]
    ).catch(() => {});
  }

  return {
    action: 'WAIT_QUEUED_ORDERLY',
    queued: true,
    sequence_no: nextSeq,
    queue_item: ins.rows[0],
    call_fallback_tel: state.call_fallback_enabled ? `tel:${OFFICIAL_CALL_NUMBER}` : null,
  };
}

/**
 * Replays ALL queued missed notifications strictly in chronological `sequence_no` order once user sends WAKEUP/inbound message.
 */
async function flushMissedQueueInOrder(rawPhone, toWa = null, { dispatchWhatsApp = true } = {}) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return { delivered_count: 0, items: [], catchup_text: '' };
  const waTarget = toWa || `91${clean10}`;

  const qRes = await pool.query(
    `SELECT * FROM public.wa_missed_notifications_queue
     WHERE phone = $1 AND status = 'queued_waiting_wakeup'
     ORDER BY sequence_no ASC, created_at ASC`,
    [clean10]
  );
  const items = qRes.rows || [];
  if (items.length === 0) return { delivered_count: 0, items: [], catchup_text: '' };

  const ids = items.map((i) => i.id);
  await pool.query(
    `UPDATE public.wa_missed_notifications_queue
     SET status = 'delivered', delivered_at = NOW()
     WHERE id = ANY($1::uuid[])`,
    [ids]
  );

  const lines = [`📬 *Ordered Catch-Up (${items.length} Missed Updates While Paused):*`];
  for (const item of items) {
    lines.push(`*#${item.sequence_no} [${item.category}] ${item.title}:*\n${item.body}`);
  }
  const catchupText = lines.join('\n\n').slice(0, 3800);

  if (dispatchWhatsApp) {
    await sendInteractiveButtons(waTarget, catchupText, [
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]).catch(() => {});
  }

  return {
    delivered_count: items.length,
    items,
    catchup_text: catchupText,
  };
}

async function listMissedQueueForPhone(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return { pending: [], delivered: [] };
  const res = await pool.query(
    `SELECT * FROM public.wa_missed_notifications_queue
     WHERE phone = $1
     ORDER BY sequence_no ASC, created_at ASC
     LIMIT 50`,
    [clean10]
  );
  const rows = res.rows || [];
  return {
    phone: clean10,
    call_support_tel: `tel:${OFFICIAL_CALL_NUMBER}`,
    pending: rows.filter((r) => r.status === 'queued_waiting_wakeup'),
    delivered: rows.filter((r) => r.status === 'delivered'),
    all: rows,
  };
}

async function triggerCallWakeupFallback(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) throw new Error('Valid 10-digit phone required');
  await pool.query(
    `UPDATE public.profiles SET wa_last_call_triggered_at = NOW() WHERE phone = $1 OR whatsapp = $1`,
    [clean10]
  ).catch(() => {});
  return {
    phone: clean10,
    call_option_enabled: true,
    tel_link: `tel:${OFFICIAL_CALL_NUMBER}`,
    official_call_number: OFFICIAL_CALL_NUMBER,
    message: `Call wakeup option ready (${OFFICIAL_CALL_NUMBER}). Missed alerts stay queued in exact order until user replies WAKEUP.`,
  };
}

module.exports = {
  OFFICIAL_CALL_NUMBER,
  isWindowActiveForPhone,
  enqueueOrSendWhatsApp,
  flushMissedQueueInOrder,
  listMissedQueueForPhone,
  triggerCallWakeupFallback,
};
