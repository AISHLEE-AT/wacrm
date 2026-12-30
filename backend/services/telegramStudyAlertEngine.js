const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { ensureEducationV5Tables, getIstDateIso } = require('./academicCalendarService');
const { resolveExamTrack, get300x8DaySchedule } = require('./waExamCoachingService');

function getIstClockParts(date = new Date()) {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const iso = ist.toISOString();
  return {
    dateIso: iso.slice(0, 10),
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
  };
}

function mapIstHourToSlot(hour = 9) {
  const h = Number(hour) || 0;
  if (h <= 7) return 1;
  if (h <= 9) return 2;
  if (h <= 11) return 3;
  if (h <= 13) return 4;
  if (h <= 15) return 5;
  if (h <= 17) return 6;
  if (h <= 19) return 7;
  return 8;
}

function buildHourlyAlertPayload(schedule, slotNum = 1) {
  const sessions = Array.isArray(schedule?.sessions) ? schedule.sessions : [];
  const slotObj = sessions.find((s) => Number(s.session_number) === Number(slotNum)) || sessions[0] || {};
  const cal = schedule?.calendar_day || {};
  const reqHours = Number(schedule?.required_hours || 6);
  const doneHours = Number(schedule?.hours_done_today || 0);
  const dayNum = Number(schedule?.day_number || 1);
  const trackLabel = schedule?.track_label || 'AISOLOGY Study Plan';
  const holidayLine = cal.is_holiday
    ? `\n🎉 *${cal.festival_name || 'Holiday Light Study'}* (Only *${reqHours} hr* needed today to unlock Day ${Math.min(365, dayNum + 1)}!)`
    : `\n🎯 Goal to Unlock Day ${Math.min(365, dayNum + 1)}: *${doneHours}/${reqHours} hours completed*`;

  const text =
    `⏰ *AISOLOGY Hourly Study Reminder (${trackLabel})*\n` +
    `📅 *Day ${dayNum} of 365* · *Hour ${slotNum}/8 (${slotObj.slot_time || 'Now'})*\n` +
    `📘 *Pending Slot:* ${slotObj.mode || 'Core Study Session'}\n` +
    (slotObj.subject ? `📚 *Focus:* ${slotObj.subject}\n` : '') +
    holidayLine +
    `\n\nTap *✅ Mark Hour ${slotNum} Done* once finished — completely ₹0 on Telegram.`;

  const reply_markup = {
    inline_keyboard: [
      [
        {
          text: `✅ Mark Hour ${slotNum} Done`,
          callback_data: `tg_done_hr:${schedule.course_id}:${dayNum}:${slotNum}`,
        },
      ],
      [
        {
          text: `🚀 Open Day ${dayNum} Plan`,
          web_app: { url: 'https://aisology.win/?tg_mini=1#eduLessons' },
        },
        {
          text: '🔕 Pause Today',
          callback_data: 'tg_pause_today',
        },
      ],
    ],
  };

  return { text, reply_markup };
}

function buildDailyCatchupPayload(schedule) {
  const sessions = Array.isArray(schedule?.sessions) ? schedule.sessions : [];
  const pending = sessions.filter((s) => !s.completed);
  const nextPending = pending[0] || sessions[0] || { session_number: 1, slot_time: 'Evening' };
  const cal = schedule?.calendar_day || {};
  const reqHours = Number(schedule?.required_hours || 6);
  const doneHours = Number(schedule?.hours_done_today || 0);
  const dayNum = Number(schedule?.day_number || 1);
  const trackLabel = schedule?.track_label || 'AISOLOGY Study Plan';

  const pendingLines = pending
    .slice(0, 5)
    .map((s) => `• *Hr ${s.session_number}* (${s.slot_time}): ${s.mode}`)
    .join('\n');

  const text =
    `📋 *AISOLOGY Night Catch-Up Alert (${trackLabel})*\n` +
    `📅 *Day ${dayNum} of 365* · Progress: *${doneHours}/${reqHours} required hours*\n` +
    (cal.is_holiday ? `🎉 *${cal.festival_name}* — just finish *${reqHours} light hour* to protect your streak!\n` : '') +
    `\n*Incomplete Slots Today:*\n${pendingLines || '• Review today summary & daily quiz'}\n` +
    `\nComplete Day ${dayNum} to automatically unlock *Day ${Math.min(365, dayNum + 1)}*!`;

  const reply_markup = {
    inline_keyboard: [
      [
        {
          text: `✅ Complete Hour ${nextPending.session_number}`,
          callback_data: `tg_done_hr:${schedule.course_id}:${dayNum}:${nextPending.session_number}`,
        },
      ],
      [
        {
          text: `🚀 Open AISOLOGY Planner`,
          web_app: { url: 'https://aisology.win/?tg_mini=1#eduLessons' },
        },
        {
          text: '🔕 Pause Today',
          callback_data: 'tg_pause_today',
        },
      ],
    ],
  };

  return { text, reply_markup };
}

async function hasAlertAlreadyLogged(phone, dateIso, alertKind, hourSlot) {
  const res = await pool
    .query(
      `SELECT 1 FROM public.edu_telegram_alert_logs
       WHERE user_phone = $1 AND alert_date = $2::date AND alert_kind = $3 AND hour_slot = $4
       LIMIT 1`,
      [phone, dateIso, alertKind, hourSlot]
    )
    .catch(() => ({ rows: [] }));
  return res.rows.length > 0;
}

async function recordAlertLog({
  phone,
  chatId,
  dateIso,
  alertKind,
  trackKey,
  dayNumber,
  hourSlot,
  messagePreview,
  status = 'sent',
}) {
  await pool
    .query(
      `INSERT INTO public.edu_telegram_alert_logs (
         user_phone, telegram_chat_id, alert_date, alert_kind, track_key,
         day_number, hour_slot, message_preview, delivery_status, created_at
       ) VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,NOW())
       ON CONFLICT (user_phone, alert_date, alert_kind, hour_slot) DO NOTHING`,
      [phone, String(chatId || ''), dateIso, alertKind, trackKey, dayNumber, hourSlot, messagePreview, status]
    )
    .catch(() => {});
}

async function runClassWiseTelegramStudyAlertsTick({
  forceHour = null,
  forceDailySummary = false,
  dryRun = false,
  targetPhone = '',
} = {}) {
  await ensureEducationV5Tables();
  const ist = getIstClockParts();
  const effHour = forceHour !== null && forceHour !== undefined ? Number(forceHour) : ist.hour;
  const { sendTelegramMessage } = require('./telegramBotService');

  if (!dryRun && !forceDailySummary && (forceHour === null || forceHour === undefined) && process.env.ENABLE_TG_HOURLY_STUDY_ALERTS !== 'true') {
    return {
      skipped: true,
      reason: 'hourly_alerts_paused_pending_course_schedule',
      ist_hour: effHour,
      date_iso: ist.dateIso,
      sent_count: 0,
      results: [],
    };
  }

  if (!forceDailySummary && (effHour < 6 || effHour > 22) && forceHour === null) {
    return { skipped: true, reason: 'quiet_hours', ist_hour: effHour, date_iso: ist.dateIso, sent_count: 0, results: [] };
  }

  const cleanTarget = targetPhone ? normalizePhone(targetPhone).clean10 : '';
  const studentsRes = await pool
    .query(
      `SELECT sp.user_phone AS phone, sp.full_name, sp.academic_class, sp.school_board,
              sp.active_course_id, COALESCE(sp.unlocked_day, 1)::int AS unlocked_day,
              COALESCE(sp.tg_alerts_enabled, TRUE) AS tg_alerts_enabled,
              COALESCE(sp.tg_hourly_alerts, TRUE) AS tg_hourly_alerts,
              COALESCE(sp.tg_daily_alerts, TRUE) AS tg_daily_alerts,
              COALESCE(sp.tg_alert_start_hour, 7)::int AS tg_alert_start_hour,
              COALESCE(sp.tg_alert_end_hour, 21)::int AS tg_alert_end_hour,
              p.telegram_chat_id
       FROM public.tuto_student_profiles sp
       INNER JOIN public.profiles p
         ON (
           p.phone = sp.user_phone
           OR p.whatsapp = sp.user_phone
           OR RIGHT(REGEXP_REPLACE(COALESCE(p.phone, ''), '\\D', '', 'g'), 10) = sp.user_phone
         )
       WHERE p.telegram_chat_id IS NOT NULL AND p.telegram_chat_id <> ''
         AND COALESCE(sp.tg_alerts_enabled, TRUE) = TRUE
         AND (sp.tg_paused_date IS NULL OR sp.tg_paused_date <> $1::date)
         ${cleanTarget ? 'AND sp.user_phone = $2' : ''}
       LIMIT 250`,
      cleanTarget ? [ist.dateIso, cleanTarget] : [ist.dateIso]
    )
    .catch(() => ({ rows: [] }));

  const seenPhones = new Set();
  const results = [];
  let sentCount = 0;

  for (const row of studentsRes.rows) {
    const phone = normalizePhone(row.phone || '').clean10;
    if (!phone || seenPhones.has(phone)) continue;
    seenPhones.add(phone);

    const chatId = String(row.telegram_chat_id || '').trim();
    if (!chatId) continue;

    const startHr = Number(row.tg_alert_start_hour || 7);
    const endHr = Number(row.tg_alert_end_hour || 21);
    const unlockedDay = Math.max(1, Math.min(365, Number(row.unlocked_day || 1)));
    const track = resolveExamTrack(row.academic_class || 'class_10', row.school_board || 'TNSB');
    const schedule = await get300x8DaySchedule({
      phone,
      trackInput: track.key,
      board: track.school_board,
      dayNumber: unlockedDay,
    }).catch(() => null);

    if (!schedule) continue;
    if (schedule.day_completed) {
      results.push({ phone, skipped: true, reason: 'day_already_completed', day_number: unlockedDay });
      continue;
    }

    const slotNum = mapIstHourToSlot(effHour);
    const currentSlotObj = (schedule.sessions || []).find((s) => Number(s.session_number) === slotNum);

    // 1) Hourly alert if within student window and current slot still pending
    if (
      row.tg_hourly_alerts &&
      effHour >= startHr &&
      effHour <= endHr &&
      currentSlotObj &&
      !currentSlotObj.completed
    ) {
      const alreadySent = await hasAlertAlreadyLogged(phone, ist.dateIso, 'hourly', slotNum);
      if (!alreadySent) {
        const payload = buildHourlyAlertPayload(schedule, slotNum);
        let deliverOk = dryRun;
        if (!dryRun) {
          const tgOut = await sendTelegramMessage(chatId, payload.text, { reply_markup: payload.reply_markup }).catch(() => null);
          deliverOk = Boolean(tgOut?.ok);
          await recordAlertLog({
            phone,
            chatId,
            dateIso: ist.dateIso,
            alertKind: 'hourly',
            trackKey: track.key,
            dayNumber: unlockedDay,
            hourSlot: slotNum,
            messagePreview: payload.text.slice(0, 220),
            status: deliverOk ? 'sent' : 'failed',
          });
        }
        if (deliverOk) sentCount += 1;
        results.push({
          phone,
          chat_id: chatId,
          alert_kind: 'hourly',
          track_key: track.key,
          day_number: unlockedDay,
          hour_slot: slotNum,
          sent: deliverOk,
          dry_run: dryRun,
          preview: payload.text,
        });
      }
    }

    // 2) Daily catch-up alert at >= 21:00 IST (or forced)
    const shouldDaily = row.tg_daily_alerts && (forceDailySummary || effHour >= 21);
    if (shouldDaily && Number(schedule.hours_done_today || 0) < Number(schedule.required_hours || 6)) {
      const alreadyDaily = await hasAlertAlreadyLogged(phone, ist.dateIso, 'daily_summary', 0);
      if (!alreadyDaily) {
        const payload = buildDailyCatchupPayload(schedule);
        let deliverOk = dryRun;
        if (!dryRun) {
          const tgOut = await sendTelegramMessage(chatId, payload.text, { reply_markup: payload.reply_markup }).catch(() => null);
          deliverOk = Boolean(tgOut?.ok);
          await recordAlertLog({
            phone,
            chatId,
            dateIso: ist.dateIso,
            alertKind: 'daily_summary',
            trackKey: track.key,
            dayNumber: unlockedDay,
            hourSlot: 0,
            messagePreview: payload.text.slice(0, 220),
            status: deliverOk ? 'sent' : 'failed',
          });
        }
        if (deliverOk) sentCount += 1;
        results.push({
          phone,
          chat_id: chatId,
          alert_kind: 'daily_summary',
          track_key: track.key,
          day_number: unlockedDay,
          hour_slot: 0,
          sent: deliverOk,
          dry_run: dryRun,
          preview: payload.text,
        });
      }
    }
  }

  return {
    date_iso: ist.dateIso,
    ist_hour: effHour,
    dry_run: dryRun,
    checked_students: seenPhones.size,
    sent_count: sentCount,
    results,
  };
}

async function sendTestTelegramStudyAlert(rawPhone) {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) throw new Error('Valid 10-digit student phone is required');

  const variants = [clean10, `91${clean10}`, `+91${clean10}`];
  const profRes = await pool
    .query(
      `SELECT p.telegram_chat_id,
              COALESCE(sp.academic_class, 'class_10') AS academic_class,
              COALESCE(sp.school_board, 'TNSB') AS school_board,
              COALESCE(sp.unlocked_day, 1)::int AS unlocked_day
       FROM public.profiles p
       LEFT JOIN public.tuto_student_profiles sp ON sp.user_phone = $1
       WHERE (p.phone = ANY($2::text[]) OR p.whatsapp = ANY($2::text[]))
         AND p.telegram_chat_id IS NOT NULL AND p.telegram_chat_id <> ''
       ORDER BY p.updated_at DESC NULLS LAST LIMIT 1`,
      [clean10, variants]
    )
    .catch(() => ({ rows: [] }));

  const row = profRes.rows[0] || {};
  const track = resolveExamTrack(row.academic_class || 'class_10', row.school_board || 'TNSB');
  const unlockedDay = Math.max(1, Math.min(365, Number(row.unlocked_day || 1)));
  const schedule = await get300x8DaySchedule({
    phone: clean10,
    trackInput: track.key,
    board: track.school_board,
    dayNumber: unlockedDay,
  });
  const ist = getIstClockParts();
  const slotNum = mapIstHourToSlot(ist.hour);
  const payload = buildHourlyAlertPayload(schedule, slotNum);

  if (!row.telegram_chat_id) {
    return {
      sent: false,
      telegram_linked: false,
      reason: 'telegram_not_linked',
      connect_url: `https://t.me/Aishleetech_bot?start=link_${clean10}`,
      track_label: schedule.track_label,
      unlocked_day: unlockedDay,
      preview: payload.text,
    };
  }

  const { sendTelegramMessage } = require('./telegramBotService');
  const out = await sendTelegramMessage(row.telegram_chat_id, payload.text, {
    reply_markup: payload.reply_markup,
  });

  return {
    sent: Boolean(out?.ok),
    telegram_linked: true,
    chat_id: row.telegram_chat_id,
    track_label: schedule.track_label,
    unlocked_day: unlockedDay,
    hour_slot: slotNum,
    preview: payload.text,
  };
}

module.exports = {
  getIstClockParts,
  mapIstHourToSlot,
  buildHourlyAlertPayload,
  buildDailyCatchupPayload,
  runClassWiseTelegramStudyAlertsTick,
  sendTestTelegramStudyAlert,
};
