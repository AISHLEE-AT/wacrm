const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { getStudentDashboardPayload } = require('./educationDashboardService');
const { sendTelegramMessage } = require('./telegramBotService');

let _parentSchemaReady = false;

async function ensureParentReportSchema() {
  if (_parentSchemaReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.edu_weekly_parent_reports (
      user_phone TEXT NOT NULL,
      week_key TEXT NOT NULL,
      report_summary JSONB DEFAULT '{}'::jsonb,
      sent_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (user_phone, week_key)
    );
  `).catch(() => {});
  _parentSchemaReady = true;
}

function getCurrentIstIsoWeekKey() {
  const now = new Date(Date.now() + 330 * 60 * 1000);
  const startYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const dayOfYear = Math.floor((now - startYear) / 86400000) + 1;
  const weekNum = Math.ceil((dayOfYear + startYear.getUTCDay()) / 7);
  return `${now.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

async function buildWeeklyParentReport(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return null;

  const dash = await getStudentDashboardPayload(clean10);
  if (!dash) return null;

  const st = dash.student || {};
  const act7 = Array.isArray(dash.activity_7d) ? dash.activity_7d : [];
  const weeklyMinutes = act7.reduce((a, d) => a + Number(d.minutes_spent || 0), 0);
  const weeklyXp = act7.reduce((a, d) => a + Number(d.xp_earned || 0), 0);
  const weeklyTests = act7.reduce((a, d) => a + Number(d.tests_done || 0), 0);
  const activeDays = act7.filter((d) => Number(d.minutes_spent || 0) > 0).length;

  const name = st.full_name || 'AISOLOGY Learner';
  const trackLabel = st.track?.label || st.exam_goal || st.academic_class || 'Class 10';
  const unlockedDay = Number(dash.unlocked_day || st.unlocked_day || 1);
  const streak = Number(st.current_streak || 0);
  const avgAcc = Number(st.avg_accuracy || 0);
  const dueSm2 = Number(dash.due_revision_count || 0);
  const weakest = dash.weakest_subject?.subject_name
    ? `${dash.weakest_subject.subject_name} (${dash.weakest_subject.accuracy_pct || 0}%)`
    : 'All Core Subjects';
  const cutoffHint = st.cutoff_prediction?.band || 'Steady Progression';
  const hrsToday = Number(dash.hours_done_today || 0);
  const reqHrs = Number(dash.required_hours || 6);

  const summaryEn =
    `📊 *AISOLOGY Weekly Parent Report*\n` +
    `👤 Student: *${name}* (@${clean10})\n` +
    `🎯 Course: *${trackLabel}* · Day *${unlockedDay} / 365*\n` +
    `⚡ Today's Capacity: *${hrsToday} / ${reqHrs} hrs* (${activeDays}/7 active days this week)\n` +
    `⏱️ Weekly Study Time: *${weeklyMinutes} mins* (+${weeklyXp} XP)\n` +
    `🔥 Study Streak: *${streak} Days* · Tests This Week: *${weeklyTests}*\n` +
    `📝 Avg CBT Accuracy: *${avgAcc}%* · Band: *${cutoffHint}*\n` +
    `🔁 Pending SM-2 Mistake Cards: *${dueSm2}*\n` +
    `🎯 Focus Needed: *${weakest}*\n\n` +
    `_Powered by AISOLOGY · The Study of Super-Intelligence (aisology.win)_`;

  const summaryTa =
    `📊 *AISOLOGY வாராந்திர பெற்றோர் அறிக்கை*\n` +
    `👤 மாணவர்: *${name}*\n` +
    `🎯 பாடப்பிரிவு: *${trackLabel}* · நாள் *${unlockedDay} / 365*\n` +
    `⏱️ வாரப் பயிற்சி நேரம்: *${weeklyMinutes} நிமிடங்கள்* · தொடர்ச்சி: *${streak} நாட்கள்*\n` +
    `📝 சராசரி தேர்வுத் துல்லியம்: *${avgAcc}%* · கவனம் தேவை: *${weakest}*`;

  return {
    phone: clean10,
    week_key: getCurrentIstIsoWeekKey(),
    student_name: name,
    track_label: trackLabel,
    unlocked_day: unlockedDay,
    weekly_minutes: weeklyMinutes,
    weekly_xp: weeklyXp,
    weekly_tests: weeklyTests,
    active_days: activeDays,
    current_streak: streak,
    avg_accuracy_pct: avgAcc,
    due_revision_count: dueSm2,
    weakest_subject: weakest,
    cutoff_band: cutoffHint,
    report_en: summaryEn,
    report_ta: summaryTa,
    whatsapp_share_text: `${summaryEn}\n\n${summaryTa}`,
  };
}

async function sendWeeklyParentTelegramReport(rawPhone, { force = false } = {}) {
  await ensureParentReportSchema();
  const report = await buildWeeklyParentReport(rawPhone);
  if (!report) throw new Error('Valid 10-digit student phone required');

  const weekKey = report.week_key;
  if (!force) {
    const dup = await pool
      .query(`SELECT 1 FROM public.edu_weekly_parent_reports WHERE user_phone = $1 AND week_key = $2 LIMIT 1`, [
        report.phone,
        weekKey,
      ])
      .catch(() => ({ rows: [] }));
    if (dup.rows.length > 0) {
      return { ok: true, already_sent: true, week_key: weekKey, report };
    }
  }

  const profRes = await pool
    .query(
      `SELECT telegram_chat_id FROM public.profiles
       WHERE (phone LIKE $1 OR whatsapp LIKE $1) AND telegram_chat_id IS NOT NULL AND telegram_chat_id <> ''
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [`%${report.phone}%`]
    )
    .catch(() => ({ rows: [] }));
  const chatId = profRes.rows[0]?.telegram_chat_id;
  if (!chatId) {
    return {
      ok: false,
      sent: false,
      error: 'Telegram is not linked yet for this account. Use WhatsApp Share or link @Aishleetech_bot first.',
      report,
    };
  }

  await sendTelegramMessage(chatId, `${report.report_en.replace(/\*/g, '')}\n\n${report.report_ta.replace(/\*/g, '')}`, {
    reply_markup: {
      inline_keyboard: [[{ text: '🚀 Open AISOLOGY Dashboard', web_app: { url: 'https://aisology.win/?tg_mini=1' } }]],
    },
  });

  await pool
    .query(
      `INSERT INTO public.edu_weekly_parent_reports (user_phone, week_key, report_summary)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (user_phone, week_key) DO UPDATE SET report_summary = EXCLUDED.report_summary, sent_at = NOW()`,
      [report.phone, weekKey, JSON.stringify({ weekly_minutes: report.weekly_minutes, avg_accuracy_pct: report.avg_accuracy_pct })]
    )
    .catch(() => {});

  return { ok: true, sent: true, week_key: weekKey, report };
}

let _weeklyParentBusy = false;
async function processWeeklyParentReportsTick() {
  if (_weeklyParentBusy) return { checked: 0, sent: 0 };
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  // Sunday evening window (18:00 - 20:59 IST)
  if (istNow.getUTCDay() !== 0 || istNow.getUTCHours() < 18 || istNow.getUTCHours() >= 21) {
    return { checked: 0, sent: 0, skipped: 'outside_sunday_window' };
  }
  _weeklyParentBusy = true;
  let sent = 0;
  let checked = 0;
  try {
    await ensureParentReportSchema();
    const weekKey = getCurrentIstIsoWeekKey();
    const rowsRes = await pool
      .query(
        `SELECT DISTINCT RIGHT(REGEXP_REPLACE(COALESCE(phone, whatsapp, ''), '\\D', '', 'g'), 10) AS p
         FROM public.profiles
         WHERE telegram_chat_id IS NOT NULL AND telegram_chat_id <> ''
         LIMIT 250`
      )
      .catch(() => ({ rows: [] }));
    for (const r of rowsRes.rows || []) {
      const clean10 = r.p;
      if (!clean10 || clean10.length !== 10) continue;
      checked += 1;
      const out = await sendWeeklyParentTelegramReport(clean10, { force: false }).catch(() => null);
      if (out?.sent) sent += 1;
      void weekKey;
    }
    return { checked, sent };
  } finally {
    _weeklyParentBusy = false;
  }
}

module.exports = {
  buildWeeklyParentReport,
  sendWeeklyParentTelegramReport,
  processWeeklyParentReportsTick,
};
