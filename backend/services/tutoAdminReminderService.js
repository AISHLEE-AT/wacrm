const { pool } = require('../db');
const {
  resolvePlanStorageKeys,
  buildMergedHourlySlots,
  saveAdminHourlyPlan,
  sanitizeUrl,
} = require('./tutoHourlyPlanService');

let _adminReminderSchemaPromise = null;

function ensureAdminReminderSchema() {
  if (!_adminReminderSchemaPromise) {
    _adminReminderSchemaPromise = pool
      .query(`
        CREATE TABLE IF NOT EXISTS public.tuto_admin_tg_sessions (
          chat_id VARCHAR(64) PRIMARY KEY,
          admin_phone VARCHAR(20),
          target_app VARCHAR(16) NOT NULL DEFAULT 'tuto',
          track_key VARCHAR(40) NOT NULL DEFAULT 'class_10',
          school_board VARCHAR(24) NOT NULL DEFAULT 'TNSB',
          course_id VARCHAR(64) NOT NULL DEFAULT 'tnsb-ta-10',
          day_number INTEGER NOT NULL DEFAULT 1,
          hour_index INTEGER NOT NULL DEFAULT 1,
          draft_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE IF EXISTS public.tuto_admin_tg_sessions
          ADD COLUMN IF NOT EXISTS target_app VARCHAR(16) NOT NULL DEFAULT 'tuto',
          ADD COLUMN IF NOT EXISTS draft_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

        CREATE TABLE IF NOT EXISTS public.tuto_admin_telegram_alerts (
          id SERIAL PRIMARY KEY,
          admin_chat_id VARCHAR(64) NOT NULL,
          alert_date DATE NOT NULL DEFAULT CURRENT_DATE,
          course_id VARCHAR(64) NOT NULL,
          track_key VARCHAR(40) NOT NULL,
          school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
          day_number INTEGER NOT NULL,
          missing_hours JSONB NOT NULL DEFAULT '[]'::jsonb,
          sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (admin_chat_id, alert_date, course_id, day_number)
        );
      `)
      .catch((err) => {
        _adminReminderSchemaPromise = null;
        throw err;
      });
  }
  return _adminReminderSchemaPromise;
}

function getTodayIstDateStr() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function getIstHourNumber() {
  const hrStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).format(new Date());
  return Math.max(0, Math.min(23, parseInt(hrStr, 10) || 0));
}

function clearAllTutoReadCaches() {
  try {
    const teachoRouter = require('../routes/teacho');
    if (typeof teachoRouter?.clearTutoReadCache === 'function') {
      teachoRouter.clearTutoReadCache();
    }
  } catch {
    // Safe when imported standalone in unit tests
  }
}

function extractYouTubeVideoId(urlOrText = '') {
  const raw = String(urlOrText || '').trim();
  if (!raw) return '';
  const match = raw.match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s&#]*&)*v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
  );
  return match && /^[A-Za-z0-9_-]{11}$/.test(match[1]) ? match[1] : '';
}

function extractTitleFromSegment(segment = '', matchedUrl = '') {
  let cleaned = String(segment || '')
    .replace(matchedUrl, ' ')
    .replace(/^(?:hour|hr|h)\s*[1-8]\s*[:\-–.]?\s*/i, '')
    .replace(/^(?:watch\s+on\s+youtube|youtube|video)\s*[:\-–]?\s*/i, '')
    .replace(/[|\-–]+\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 3 || /^https?:\/\//i.test(cleaned)) return '';
  return cleaned.slice(0, 120);
}

function extractYouTubeInfo(rawText = '', defaultStartHour = 1) {
  const text = String(rawText || '').trim();
  if (!text) return { items: [], singleVideo: null };

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const urlRegex = /https?:\/\/[^\s<>()]+/gi;
  const items = [];
  let pendingTitle = '';
  let seqOffset = 0;
  const baseHour = Math.max(1, Math.min(8, Number(defaultStartHour) || 1));

  for (const line of lines) {
    const urls = line.match(urlRegex) || [];
    if (urls.length === 0) {
      if (!line.startsWith('/')) pendingTitle = line.slice(0, 120);
      continue;
    }

    const explicitHourMatch = line.match(/^(?:hour|hr|h)\s*([1-8])\b/i);
    for (const url of urls) {
      const videoId = extractYouTubeVideoId(url);
      if (!videoId) continue;

      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const explicitHour = explicitHourMatch ? parseInt(explicitHourMatch[1], 10) : null;
      const assignedHour = explicitHour || Math.min(8, baseHour + seqOffset);
      seqOffset += explicitHour ? 0 : 1;

      const inlineTitle = extractTitleFromSegment(line, url);
      const title = inlineTitle || pendingTitle;
      pendingTitle = '';

      items.push({
        hourIndex: Math.max(1, Math.min(8, assignedHour)),
        videoId,
        canonicalUrl,
        title,
      });
    }
  }

  return {
    items,
    singleVideo: items[0] || null,
  };
}

async function getAdminTelegramRecipients() {
  const recipients = new Map();

  try {
    const res = await pool.query(`
      SELECT DISTINCT TRIM(telegram_chat_id::text) AS chat_id,
             COALESCE(phone, '') AS phone,
             COALESCE(full_name, 'Admin') AS full_name
      FROM public.profiles
      WHERE (LOWER(COALESCE(role, '')) = 'admin' OR LOWER(COALESCE(active_hub, '')) = 'admin')
        AND telegram_chat_id IS NOT NULL
        AND TRIM(telegram_chat_id::text) <> ''
    `);
    for (const row of res.rows || []) {
      const cid = String(row.chat_id || '').trim();
      if (cid) {
        recipients.set(cid, {
          chatId: cid,
          phone: String(row.phone || '').trim(),
          fullName: String(row.full_name || 'Admin').trim(),
        });
      }
    }
  } catch {
    // Fallback cleanly to env TELEGRAM_CHAT_ID if DB lookup fails
  }

  const envAdminChatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (envAdminChatId && !recipients.has(envAdminChatId)) {
    recipients.set(envAdminChatId, {
      chatId: envAdminChatId,
      phone: 'env_admin',
      fullName: 'Lead Admin',
    });
  }

  return Array.from(recipients.values());
}

async function isTelegramAdminChat(chatId) {
  const cleanChat = String(chatId || '').trim();
  if (!cleanChat) return null;
  const admins = await getAdminTelegramRecipients();
  return admins.find((a) => String(a.chatId) === cleanChat) || null;
}

async function findCoursesMissingNextDayVideos({ maxCourses = 20, lookbackDays = 45 } = {}) {
  await ensureAdminReminderSchema();
  const safeLookback = Math.max(1, Math.min(365, parseInt(lookbackDays, 10) || 45));
  const safeMax = Math.max(1, Math.min(50, parseInt(maxCourses, 10) || 20));

  const targetsMap = new Map();

  // 1. Active family learners from multi-learner profiles (edu_family_learners)
  try {
    const flRes = await pool.query(
      `SELECT COALESCE(NULLIF(TRIM(track_key), ''), 'class_10') AS track_key,
              COALESCE(NULLIF(TRIM(school_board), ''), 'ALL') AS school_board,
              LEAST(365, GREATEST(1, COALESCE(unlocked_day, 1)::int) + 1) AS next_day,
              COUNT(*)::int AS learner_count
       FROM public.edu_family_learners
       WHERE COALESCE(is_active, TRUE) = TRUE
         AND updated_at >= NOW() - ($1::text || ' days')::interval
       GROUP BY 1, 2, 3`,
      [safeLookback]
    );
    for (const r of flRes.rows || []) {
      const resolved = resolvePlanStorageKeys({ trackInput: r.track_key, board: r.school_board });
      const key = `${resolved.writeKey}:${r.next_day}`;
      const prev = targetsMap.get(key);
      targetsMap.set(key, {
        trackKey: resolved.track.key,
        trackLabel: resolved.track.label,
        board: resolved.normBoard,
        courseId: resolved.writeKey,
        dayNumber: Number(r.next_day),
        learnerCount: (prev?.learnerCount || 0) + Number(r.learner_count || 1),
      });
    }
  } catch {
    // Table may not exist on isolated DB runs
  }

  // 2. Fallback / single-profile logged-in students (tuto_student_profiles)
  try {
    const spRes = await pool.query(
      `SELECT COALESCE(NULLIF(TRIM(academic_class), ''), NULLIF(TRIM(exam_goal), ''), 'class_10') AS track_key,
              COALESCE(NULLIF(TRIM(school_board), ''), 'ALL') AS school_board,
              LEAST(365, GREATEST(1, COALESCE(unlocked_day, 1)::int) + 1) AS next_day,
              COUNT(*)::int AS learner_count
       FROM public.tuto_student_profiles
       WHERE updated_at >= NOW() - ($1::text || ' days')::interval
       GROUP BY 1, 2, 3`,
      [safeLookback]
    );
    for (const r of spRes.rows || []) {
      const resolved = resolvePlanStorageKeys({ trackInput: r.track_key, board: r.school_board });
      const key = `${resolved.writeKey}:${r.next_day}`;
      if (!targetsMap.has(key)) {
        targetsMap.set(key, {
          trackKey: resolved.track.key,
          trackLabel: resolved.track.label,
          board: resolved.normBoard,
          courseId: resolved.writeKey,
          dayNumber: Number(r.next_day),
          learnerCount: Number(r.learner_count || 1),
        });
      }
    }
  } catch {
    // Safe fallback
  }

  const candidates = Array.from(targetsMap.values()).sort(
    (a, b) => b.learnerCount - a.learnerCount || a.dayNumber - b.dayNumber
  );

  const missingCourses = [];
  for (const cand of candidates) {
    if (missingCourses.length >= safeMax) break;
    const plan = await buildMergedHourlySlots({
      trackInput: cand.trackKey,
      board: cand.board,
      dayNumber: cand.dayNumber,
    });
    const slots = Array.isArray(plan?.slots) ? plan.slots : [];
    const missingHours = !plan.is_custom
      ? [1, 2, 3, 4, 5, 6, 7, 8]
      : slots
          .filter((s) => !extractYouTubeVideoId(s.youtube_url || ''))
          .map((s) => Number(s.hour_number || s.session_number))
          .filter((n) => n >= 1 && n <= 8);

    if (missingHours.length > 0) {
      missingCourses.push({
        ...cand,
        courseId: plan.write_course_id || cand.courseId,
        isCustomPlanCreated: Boolean(plan.is_custom),
        missingHours,
        firstMissingHour: missingHours[0],
        completedVideoCount: 8 - missingHours.length,
      });
    }
  }

  return missingCourses;
}

async function setAdminTgSession({
  chatId,
  adminPhone = '',
  targetApp = 'tuto',
  trackKey = 'class_10',
  board = 'TNSB',
  dayNumber = 1,
  hourIndex = 1,
}) {
  await ensureAdminReminderSchema();
  const { track, normBoard, writeKey } = resolvePlanStorageKeys({ trackInput: trackKey, board });
  const cleanDay = Math.max(1, Math.min(365, parseInt(dayNumber, 10) || 1));
  const cleanHour = Math.max(1, Math.min(8, parseInt(hourIndex, 10) || 1));
  const cleanTarget = String(targetApp || 'tuto').toLowerCase() === 'testo' ? 'testo' : 'tuto';

  const res = await pool.query(
    `INSERT INTO public.tuto_admin_tg_sessions (
       chat_id, admin_phone, target_app, track_key, school_board, course_id, day_number, hour_index, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     ON CONFLICT (chat_id) DO UPDATE SET
       admin_phone = COALESCE(NULLIF(EXCLUDED.admin_phone, ''), tuto_admin_tg_sessions.admin_phone),
       target_app = EXCLUDED.target_app,
       track_key = EXCLUDED.track_key,
       school_board = EXCLUDED.school_board,
       course_id = EXCLUDED.course_id,
       day_number = EXCLUDED.day_number,
       hour_index = EXCLUDED.hour_index,
       updated_at = NOW()
     RETURNING *`,
    [String(chatId), String(adminPhone || ''), cleanTarget, track.key, normBoard, writeKey, cleanDay, cleanHour]
  );
  return res.rows[0];
}

async function getAdminTgSession(chatId) {
  await ensureAdminReminderSchema();
  const res = await pool.query(
    `SELECT * FROM public.tuto_admin_tg_sessions
     WHERE chat_id = $1 AND updated_at >= NOW() - INTERVAL '48 hours'
     LIMIT 1`,
    [String(chatId)]
  );
  return res.rows[0] || null;
}

async function clearAdminTgSession(chatId) {
  await ensureAdminReminderSchema();
  await pool.query(`DELETE FROM public.tuto_admin_tg_sessions WHERE chat_id = $1`, [String(chatId)]);
}

function escapeTgHtml(str = '') {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildMissingVideosTelegramCard(missingList = [], istDate = getTodayIstDateStr()) {
  const lines = [
    `📢 <b>AISOLOGY Admin — Next-Day Video Alert</b>`,
    `📅 <b>Alert Date:</b> ${escapeTgHtml(istDate)} (Tomorrow's Unlock Preparation)`,
    ``,
  ];

  const keyboardRows = [];
  const topItems = missingList.slice(0, 6);

  for (const item of topItems) {
    const hrsLabel =
      item.missingHours.length === 8
        ? 'Hours 1–8 (Full Day Missing)'
        : `Missing Hours: ${item.missingHours.map((h) => `H${h}`).join(', ')}`;
    lines.push(
      `🎓 <b>${escapeTgHtml(item.trackLabel)}</b> (${escapeTgHtml(item.board)}) · <b>Day ${item.dayNumber}</b> · ${item.learnerCount} active learner(s)`
    );
    lines.push(`   ⏳ ${hrsLabel}`);
    keyboardRows.push([
      {
        text: `🎥 Set ${String(item.trackLabel || '').slice(0, 16)} (${item.board}) D${item.dayNumber} · H${item.firstMissingHour}`,
        callback_data: `adm_p:${item.trackKey}:${item.board}:${item.dayNumber}:${item.firstMissingHour}`.slice(0, 64),
      },
    ]);
  }

  lines.push(``);
  lines.push(`Tap any button below and paste a YouTube share link (single or <code>H1: url</code> batch). Updates appear instantly for every logged-in learner!`);
  keyboardRows.push([{ text: '🔄 Refresh Missing List', callback_data: 'tg_adm_check' }]);

  return {
    text: lines.join('\n'),
    replyMarkup: { inline_keyboard: keyboardRows },
  };
}

function buildAdminSlotPromptMessage({ session, trackLabel, slots }) {
  const lines = [
    `🎬 <b>Editing ${escapeTgHtml(trackLabel)} (${escapeTgHtml(session.school_board)}) — Day ${session.day_number}</b>`,
    `👉 <b>Selected Slot: Hour ${session.hour_index} of 8</b>`,
    ``,
    ...slots.map((s) => {
      const hr = Number(s.hour_number);
      const hasYt = Boolean(extractYouTubeVideoId(s.youtube_url || ''));
      const mark = hr === Number(session.hour_index) ? '🟡' : hasYt ? '✅' : '⬜';
      return `${mark} <b>H${hr}</b>: ${escapeTgHtml(String(s.topic_title || s.subject || 'Lesson').slice(0, 38))}`;
    }),
    ``,
    `📎 <b>Now paste any YouTube share link</b> (e.g. <code>https://youtu.be/...</code> or <code>Lesson Title https://youtu.be/...</code>) to update <b>Hour ${session.hour_index}</b>.`,
    `<i>Batch tip: send multiple lines like <code>H1: url</code> and <code>H2: url</code> to update several hours in one message.</i>`,
  ];

  const row1 = [1, 2, 3, 4].map((h) => ({
    text: `${h === Number(session.hour_index) ? '👉 ' : ''}H${h}`,
    callback_data: `adm_h:${session.track_key}:${session.school_board}:${session.day_number}:${h}`.slice(0, 64),
  }));
  const row2 = [5, 6, 7, 8].map((h) => ({
    text: `${h === Number(session.hour_index) ? '👉 ' : ''}H${h}`,
    callback_data: `adm_h:${session.track_key}:${session.school_board}:${session.day_number}:${h}`.slice(0, 64),
  }));

  return {
    text: lines.join('\n'),
    replyMarkup: {
      inline_keyboard: [row1, row2, [{ text: '📋 All Missing Courses', callback_data: 'tg_adm_check' }]],
    },
  };
}

async function sendOneDayBeforeMissingVideoAlerts({
  dryRun = false,
  force = false,
  targetChatId = null,
  respectActiveWindow = false,
} = {}) {
  await ensureAdminReminderSchema();

  if (respectActiveWindow && !force) {
    const istHr = getIstHourNumber();
    if (istHr < 8 || istHr > 21) {
      return { ok: true, skipped: 'outside_ist_window', istHour: istHr, alertedCount: 0, courses: [] };
    }
  }

  const missingCourses = await findCoursesMissingNextDayVideos();
  if (missingCourses.length === 0) {
    return { ok: true, missingCount: 0, alertedCount: 0, courses: [] };
  }

  let recipients = await getAdminTelegramRecipients();
  if (targetChatId) {
    const explicit = String(targetChatId).trim();
    recipients = recipients.filter((r) => r.chatId === explicit);
    if (recipients.length === 0) {
      recipients = [{ chatId: explicit, phone: 'admin', fullName: 'Admin' }];
    }
  }

  if (recipients.length === 0) {
    return { ok: false, error: 'No admin Telegram chat linked or configured in TELEGRAM_CHAT_ID', courses: missingCourses };
  }

  if (dryRun) {
    return { ok: true, dryRun: true, recipientCount: recipients.length, courses: missingCourses, alertedCount: 0 };
  }

  const { sendTelegramMessage } = require('./telegramBotService');
  const istDate = getTodayIstDateStr();
  let alertedCount = 0;

  for (const admin of recipients) {
    const coursesToSend = [];

    for (const course of missingCourses) {
      if (!force) {
        const existing = await pool.query(
          `SELECT id FROM public.tuto_admin_telegram_alerts
           WHERE admin_chat_id = $1 AND alert_date = $2::date AND course_id = $3 AND day_number = $4
           LIMIT 1`,
          [admin.chatId, istDate, course.courseId, course.dayNumber]
        );
        if (existing.rows.length > 0) continue;
      }
      coursesToSend.push(course);
    }

    if (coursesToSend.length === 0) continue;

    const card = buildMissingVideosTelegramCard(coursesToSend, istDate);
    const sendRes = await sendTelegramMessage(admin.chatId, card.text, {
      parse_mode: 'HTML',
      reply_markup: card.replyMarkup,
    });

    if (sendRes?.ok) {
      alertedCount += 1;
      for (const c of coursesToSend) {
        await pool
          .query(
            `INSERT INTO public.tuto_admin_telegram_alerts (
               admin_chat_id, alert_date, course_id, track_key, school_board, day_number, missing_hours, sent_at
             ) VALUES ($1, $2::date, $3, $4, $5, $6, $7::jsonb, NOW())
             ON CONFLICT (admin_chat_id, alert_date, course_id, day_number) DO UPDATE SET
               missing_hours = EXCLUDED.missing_hours,
               sent_at = NOW()`,
            [admin.chatId, istDate, c.courseId, c.trackKey, c.board, c.dayNumber, JSON.stringify(c.missingHours)]
          )
          .catch(() => {});
      }
    }
  }

  return {
    ok: true,
    istDate,
    recipientCount: recipients.length,
    alertedCount,
    courses: missingCourses,
  };
}

async function applyAdminTelegramYouTubeLinks({ chatId, adminPhone = '', text = '' }) {
  const adminMatch = await isTelegramAdminChat(chatId);
  if (!adminMatch) {
    return { handled: false, unauthorized: true };
  }

  const session = await getAdminTgSession(chatId);
  const startHour = session?.hour_index || 1;
  const parsed = extractYouTubeInfo(text, startHour);
  if (!parsed.items.length) {
    return { handled: false, reason: 'no_youtube_url', hasSession: Boolean(session) };
  }

  if (!session) {
    // Allow quick inline syntax like "class_10 tnsb d2 h1 https://youtu.be/..." even without tapping a button first
    return { handled: false, needsCourseSelection: true, video: parsed.singleVideo };
  }

  if (String(session.target_app || 'tuto') === 'testo') {
    const { getTestoDaySchedule, saveAdminTestoHourExam } = require('./testoCbtService');
    const sched = await getTestoDaySchedule({
      trackInput: session.track_key,
      board: session.school_board,
      dayNumber: session.day_number,
    });
    const appliedHours = [];
    for (const item of parsed.items) {
      const existingSlot = (sched.slots || []).find((s) => Number(s.hour_number) === Number(item.hourIndex));
      await saveAdminTestoHourExam({
        trackInput: session.track_key,
        board: session.school_board,
        dayNumber: session.day_number,
        hourNumber: item.hourIndex,
        examTitle: item.title || existingSlot?.exam_title,
        examTitleTa: existingSlot?.exam_title_ta || item.title,
        subject: existingSlot?.subject || 'General',
        syllabusScope: existingSlot?.syllabus_scope || '',
        youtubeUrl: item.canonicalUrl,
        questions: existingSlot?.questions || [],
        updatedBy: `telegram:${adminPhone || adminMatch.phone || chatId}`,
      });
      appliedHours.push(item.hourIndex);
    }
    const refreshed = await getTestoDaySchedule({
      trackInput: session.track_key,
      board: session.school_board,
      dayNumber: session.day_number,
    });
    const nextMissing = (refreshed.slots || []).find(
      (s) => !extractYouTubeVideoId(s.youtube_url || '') && Number(s.hour_number) > appliedHours[appliedHours.length - 1]
    ) || (refreshed.slots || []).find((s) => !extractYouTubeVideoId(s.youtube_url || ''));
    const nextHour = nextMissing ? Number(nextMissing.hour_number) : Math.min(8, appliedHours[appliedHours.length - 1] + 1);
    const updatedSession = await setAdminTgSession({
      chatId,
      adminPhone: adminPhone || adminMatch.phone,
      targetApp: 'testo',
      trackKey: session.track_key,
      board: session.school_board,
      dayNumber: session.day_number,
      hourIndex: nextHour,
    });
    return {
      handled: true,
      targetApp: 'testo',
      appliedHours,
      trackLabel: refreshed.track?.label || session.track_key,
      session: updatedSession,
      slots: refreshed.slots || [],
    };
  }

  const mergedPlan = await buildMergedHourlySlots({
    trackInput: session.track_key,
    board: session.school_board,
    dayNumber: session.day_number,
  });

  // Preserve previously saved admin slots or initialize clean empty URLs for unedited slots
  const updatedSlots = (mergedPlan.slots || []).map((slot) => ({
    ...slot,
    youtube_url: mergedPlan.is_custom ? sanitizeUrl(slot.youtube_url || '') : '',
  }));

  const appliedHours = [];
  for (const item of parsed.items) {
    const idx = updatedSlots.findIndex((s) => Number(s.hour_number) === Number(item.hourIndex));
    if (idx >= 0) {
      updatedSlots[idx] = {
        ...updatedSlots[idx],
        youtube_url: item.canonicalUrl,
        ...(item.title ? { topic_title: item.title } : {}),
      };
      appliedHours.push(item.hourIndex);
    }
  }

  await saveAdminHourlyPlan({
    trackInput: session.track_key,
    board: session.school_board,
    dayNumber: session.day_number,
    hourlySlots: updatedSlots,
    updatedBy: `telegram:${adminPhone || adminMatch.phone || chatId}`,
  });

  clearAllTutoReadCaches();

  const refreshedPlan = await buildMergedHourlySlots({
    trackInput: session.track_key,
    board: session.school_board,
    dayNumber: session.day_number,
  });
  const nextMissingSlot = (refreshedPlan.slots || []).find(
    (s) => !extractYouTubeVideoId(s.youtube_url || '') && Number(s.hour_number) > appliedHours[appliedHours.length - 1]
  ) || (refreshedPlan.slots || []).find((s) => !extractYouTubeVideoId(s.youtube_url || ''));

  const nextHour = nextMissingSlot ? Number(nextMissingSlot.hour_number) : Math.min(8, appliedHours[appliedHours.length - 1] + 1);
  const updatedSession = await setAdminTgSession({
    chatId,
    adminPhone: adminPhone || adminMatch.phone,
    trackKey: session.track_key,
    board: session.school_board,
    dayNumber: session.day_number,
    hourIndex: nextHour,
  });

  const missingCount = (refreshedPlan.slots || []).filter((s) => !extractYouTubeVideoId(s.youtube_url || '')).length;

  return {
    handled: true,
    appliedHours,
    missingCount,
    trackLabel: refreshedPlan.track?.label || session.track_key,
    session: updatedSession,
    slots: refreshedPlan.slots || [],
  };
}

function buildMissingTestoTelegramCard(missingList = [], istDate = getTodayIstDateStr()) {
  const lines = [
    `📝 <b>AISOLOGY TestO Admin — Next-Day CBT Exam Alert</b>`,
    `📅 <b>Alert Date:</b> ${escapeTgHtml(istDate)} (Tomorrow's Unlock CBT Prep)`,
    ``,
  ];
  const keyboardRows = [];
  for (const item of missingList.slice(0, 6)) {
    const qNeed = item.unconfiguredHours?.length ? `CBT Qs: ${item.unconfiguredHours.slice(0, 4).map((h) => `H${h}`).join(',')}` : 'CBTs ready';
    const vNeed = item.missingVideoHours?.length ? `Videos: ${item.missingVideoHours.slice(0, 4).map((h) => `H${h}`).join(',')}` : 'Videos ready';
    lines.push(`🎓 <b>${escapeTgHtml(item.trackLabel)}</b> (${escapeTgHtml(item.board)}) · <b>Day ${item.dayNumber}</b> · ${item.learnerCount} learner(s)`);
    lines.push(`   ⏳ ${qNeed} · ${vNeed}`);
    keyboardRows.push([
      {
        text: `📝 Setup TestO ${String(item.trackLabel || '').slice(0, 14)} D${item.dayNumber}·H${item.firstMissingHour}`,
        callback_data: `tadm_p:${item.trackKey}:${item.board}:${item.dayNumber}:${item.firstMissingHour}`.slice(0, 64),
      },
    ]);
  }
  lines.push(``);
  lines.push(`Tap any course button below to generate CBT exams via Gemini AI or attach a YouTube Solution Video link.`);
  keyboardRows.push([{ text: '🔄 Refresh Missing TestO Exams', callback_data: 'tadm_check' }]);
  return { text: lines.join('\n'), replyMarkup: { inline_keyboard: keyboardRows } };
}

function buildAdminTestoSlotPromptMessage({ session, trackLabel, slots }) {
  const activeSlot = (slots || []).find((s) => Number(s.hour_number) === Number(session.hour_index)) || {};
  const activeStrict = activeSlot.strict_cbt !== false;
  const lines = [
    `📝 <b>TestO CBT Studio: ${escapeTgHtml(trackLabel)} (${escapeTgHtml(session.school_board)}) · Day ${session.day_number}</b>`,
    `👉 <b>Selected Hour: H${session.hour_index}/8</b> · Security: ${activeStrict ? '🔒 Strict CBT' : '🔓 Open Practice'}`,
    ``,
    ...slots.map((s) => {
      const hr = Number(s.hour_number);
      const qIcon = s.has_custom_questions ? '✅' : '⬜';
      const vIcon = extractYouTubeVideoId(s.youtube_url || '') ? '🎥' : '▫';
      const secIcon = s.strict_cbt === false ? '🔓' : '🔒';
      const active = hr === Number(session.hour_index) ? '👉 ' : '';
      return `${active}${qIcon}${vIcon}${secIcon} <b>H${hr}</b>: ${escapeTgHtml(String(s.exam_title || s.subject || 'CBT').slice(0, 32))}`;
    }),
    ``,
    `📎 <b>Paste any YouTube Solution Video URL</b> to attach an exam explanation video to <b>Hour ${session.hour_index}</b>, toggle Strict/Open security, or tap <b>✨ AI Create CBT</b> below!`,
  ];
  const row1 = [1, 2, 3, 4].map((h) => ({
    text: `${h === Number(session.hour_index) ? '👉 ' : ''}H${h}`,
    callback_data: `tadm_h:${session.track_key}:${session.school_board}:${session.day_number}:${h}`.slice(0, 64),
  }));
  const row2 = [5, 6, 7, 8].map((h) => ({
    text: `${h === Number(session.hour_index) ? '👉 ' : ''}H${h}`,
    callback_data: `tadm_h:${session.track_key}:${session.school_board}:${session.day_number}:${h}`.slice(0, 64),
  }));
  const secLabel = activeStrict
    ? `🔒 H${session.hour_index} Strict CBT -> Switch Open`
    : `🔓 H${session.hour_index} Open Practice -> Switch Strict`;
  const actionRow = [
    {
      text: `✨ AI Create H${session.hour_index} CBT Qs (Gemini)`,
      callback_data: `tadm_ai:${session.track_key}:${session.school_board}:${session.day_number}:${session.hour_index}`.slice(0, 64),
    },
  ];
  const secRow = [
    {
      text: secLabel,
      callback_data: `tadm_sec:${session.track_key}:${session.school_board}:${session.day_number}:${session.hour_index}`.slice(0, 64),
    },
  ];
  return {
    text: lines.join('\n'),
    replyMarkup: {
      inline_keyboard: [actionRow, secRow, row1, row2, [{ text: '📋 All Missing TestO Exams', callback_data: 'tadm_check' }]],
    },
  };
}

async function sendOneDayBeforeTestoAlerts({
  dryRun = false,
  force = false,
  targetChatId = null,
  respectActiveWindow = false,
} = {}) {
  await ensureAdminReminderSchema();
  if (respectActiveWindow && !force) {
    const istHr = getIstHourNumber();
    if (istHr < 8 || istHr > 21) {
      return { ok: true, skipped: 'outside_ist_window', istHour: istHr, alertedCount: 0, courses: [] };
    }
  }
  const { findCoursesMissingNextDayTestoExams } = require('./testoCbtService');
  const missingCourses = await findCoursesMissingNextDayTestoExams();
  if (missingCourses.length === 0) {
    return { ok: true, missingCount: 0, alertedCount: 0, courses: [] };
  }
  let recipients = await getAdminTelegramRecipients();
  if (targetChatId) {
    const explicit = String(targetChatId).trim();
    recipients = recipients.filter((r) => r.chatId === explicit);
    if (!recipients.length) recipients = [{ chatId: explicit, phone: 'admin', fullName: 'Admin' }];
  }
  if (!recipients.length) {
    return { ok: false, error: 'No admin Telegram chat linked or configured in TELEGRAM_CHAT_ID', courses: missingCourses };
  }
  if (dryRun) {
    return { ok: true, dryRun: true, recipientCount: recipients.length, courses: missingCourses, alertedCount: 0 };
  }
  const { sendTelegramMessage } = require('./telegramBotService');
  const istDate = getTodayIstDateStr();
  let alertedCount = 0;

  for (const admin of recipients) {
    const toSend = [];
    for (const c of missingCourses) {
      const dedupId = `testo::${c.courseId}`.slice(0, 64);
      if (!force) {
        const ex = await pool.query(
          `SELECT id FROM public.tuto_admin_telegram_alerts
           WHERE admin_chat_id = $1 AND alert_date = $2::date AND course_id = $3 AND day_number = $4 LIMIT 1`,
          [admin.chatId, istDate, dedupId, c.dayNumber]
        );
        if (ex.rows.length > 0) continue;
      }
      toSend.push({ ...c, dedupId });
    }
    if (!toSend.length) continue;

    const card = buildMissingTestoTelegramCard(toSend, istDate);
    const sent = await sendTelegramMessage(admin.chatId, card.text, {
      parse_mode: 'HTML',
      reply_markup: card.replyMarkup,
    });
    if (sent?.ok) {
      alertedCount += 1;
      for (const c of toSend) {
        await pool
          .query(
            `INSERT INTO public.tuto_admin_telegram_alerts (
               admin_chat_id, alert_date, course_id, track_key, school_board, day_number, missing_hours, sent_at
             ) VALUES ($1, $2::date, $3, $4, $5, $6, $7::jsonb, NOW())
             ON CONFLICT (admin_chat_id, alert_date, course_id, day_number) DO UPDATE SET
               missing_hours = EXCLUDED.missing_hours,
               sent_at = NOW()`,
            [admin.chatId, istDate, c.dedupId, c.trackKey, c.board, c.dayNumber, JSON.stringify(c.unconfiguredHours || [])]
          )
          .catch(() => {});
      }
    }
  }
  return { ok: true, istDate, recipientCount: recipients.length, alertedCount, courses: missingCourses };
}

async function setAdminTgDraft(chatId, draftObj = {}, targetMeta = {}) {
  await ensureAdminReminderSchema();
  let cur = await getAdminTgSession(chatId);
  if (!cur || targetMeta.trackKey || targetMeta.board || targetMeta.dayNumber || targetMeta.hourIndex) {
    cur = await setAdminTgSession({
      chatId,
      adminPhone: targetMeta.adminPhone || cur?.admin_phone || '',
      targetApp: targetMeta.targetApp || cur?.target_app || 'tuto',
      trackKey: targetMeta.trackKey || cur?.track_key || 'class_10',
      board: targetMeta.board || cur?.school_board || 'TNSB',
      dayNumber: targetMeta.dayNumber || cur?.day_number || 1,
      hourIndex: targetMeta.hourIndex || cur?.hour_index || 1,
    });
  }
  const mergedDraft = {
    ...(cur?.draft_payload && typeof cur.draft_payload === 'object' ? cur.draft_payload : {}),
    ...(draftObj && typeof draftObj === 'object' ? draftObj : {}),
    updated_at: new Date().toISOString(),
  };
  await pool.query(
    `UPDATE public.tuto_admin_tg_sessions SET draft_payload = $2::jsonb, updated_at = NOW() WHERE chat_id = $1`,
    [String(chatId), JSON.stringify(mergedDraft)]
  ).catch(() => {});
  return { session: { ...cur, draft_payload: mergedDraft }, draft: mergedDraft };
}

function buildAdminIdeaStudioMessage({ session = {}, draft = {} }) {
  const { resolveExamTrack } = require('./waExamCoachingService');
  const resolved = resolveExamTrack(session.track_key || 'class_10', session.school_board || 'TNSB');
  const kindEmoji = {
    youtube: '🎬 YouTube Video',
    facebook: '📘 Facebook Share',
    instagram: '📸 Instagram Post/Reel',
    google_form: '📋 Google Form Test',
    image: '🖼️ Shared Photo / Sheet',
    pdf: '📄 PDF Document',
    article: '🌐 Web Link',
    ai_lesson: '💡 Topic / Idea',
  }[draft.kind || 'article'] || '💡 Shared Idea';

  const previewTitle = draft.title || draft.fetched_title || draft.caption || (draft.url ? draft.url : 'Ready for AI Creation');
  const lines = [
    `🤖 <b>AISOLOGY Admin AI Creator Studio</b>`,
    `📥 <b>Captured:</b> ${escapeTgHtml(kindEmoji)}`,
    `📝 <b>Context:</b> ${escapeTgHtml(String(previewTitle).slice(0, 140))}`,
    draft.url ? `🔗 ${escapeTgHtml(String(draft.url).slice(0, 120))}` : '',
    ``,
    `🎯 <b>Target:</b> ${escapeTgHtml(resolved.label)} (${escapeTgHtml(session.school_board || 'ALL')}) · <b>Day ${Number(session.day_number || 1)} · Hour ${Number(session.hour_index || 1)}/8</b>`,
    ``,
    `Tap how AI should turn this content into live material for your learners:`,
  ].filter((x) => x !== '');

  const rows = [
    [
      { text: `✨ Class of H${Number(session.hour_index || 1)} (TutO)`, callback_data: 'admd_pub:tuto_hour' },
      { text: `🗓️ Full 8-Hour Day Plan`, callback_data: 'admd_pub:full_day_8h' },
    ],
    [
      { text: `📄 One-Liner + MCQ PDF`, callback_data: 'admd_pub:pdf_oneliner' },
      { text: `📝 Online CBT Test (TestO)`, callback_data: 'admd_pub:testo_cbt' },
    ],
    [
      { text: `🚀 ALL-IN-ONE (TutO Class + CBT + PDF)`, callback_data: 'admd_pub:all_in_one' },
    ],
  ];

  if (draft.kind === 'google_form') {
    rows.push([
      { text: `📋 Attach Google Form -> TestO H${Number(session.hour_index || 1)}`, callback_data: 'admd_pub:google_form' },
      { text: `📌 Save Media Resource Only`, callback_data: 'admd_pub:save_only' },
    ]);
  } else {
    rows.push([
      { text: `📌 Attach Resource Only (No AI)`, callback_data: 'admd_pub:save_only' },
    ]);
  }

  rows.push([
    { text: `🎯 Course`, callback_data: 'admd_courses' },
    { text: `📅 Day ${Number(session.day_number || 1)} ▶`, callback_data: 'admd_nextd' },
    { text: `⏰ H${Number(session.hour_index || 1)} ▶`, callback_data: 'admd_nexth' },
  ]);

  return { text: lines.join('\n'), replyMarkup: { inline_keyboard: rows } };
}

function buildAdminTelegramCoursePicker(courses = []) {
  const priorityKeys = [
    'lkg', 'ukg', 'class_5', 'class_10', 'class_12',
    'neet', 'jee', 'tnpsc_4', 'tnpsc_2', 'banking', 'upsc', 'college_engg',
  ];
  const byKey = new Map((courses || []).map((c) => [c.key, c]));
  const picked = [];
  for (const k of priorityKeys) {
    if (byKey.has(k)) picked.push(byKey.get(k));
  }
  for (const c of courses || []) {
    if (c.is_adhoc && !picked.some((p) => p.key === c.key)) {
      picked.unshift(c);
    }
  }
  const rows = [];
  for (let i = 0; i < picked.length && i < 16; i += 2) {
    const chunk = picked.slice(i, i + 2).map((c) => ({
      text: `${c.is_adhoc ? '⭐ ' : ''}${String(c.short || c.label || c.key).slice(0, 20)}`,
      callback_data: `admd_trk:${c.key}:${c.board_default || 'ALL'}`.slice(0, 64),
    }));
    rows.push(chunk);
  }
  return {
    text: `🎯 <b>Select Target Course for Your Shared Content / Idea:</b>`,
    replyMarkup: { inline_keyboard: rows },
  };
}

module.exports = {
  ensureAdminReminderSchema,
  extractYouTubeVideoId,
  extractYouTubeInfo,
  getAdminTelegramRecipients,
  isTelegramAdminChat,
  findCoursesMissingNextDayVideos,
  setAdminTgSession,
  getAdminTgSession,
  setAdminTgDraft,
  clearAdminTgSession,
  buildMissingVideosTelegramCard,
  buildAdminSlotPromptMessage,
  buildMissingTestoTelegramCard,
  buildAdminTestoSlotPromptMessage,
  buildAdminIdeaStudioMessage,
  buildAdminTelegramCoursePicker,
  sendOneDayBeforeMissingVideoAlerts,
  sendOneDayBeforeTestoAlerts,
  applyAdminTelegramYouTubeLinks,
  clearAllTutoReadCaches,
};
