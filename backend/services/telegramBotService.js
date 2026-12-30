const axios = require('axios');
const crypto = require('crypto');
const { pool } = require('../db');
const { normalizePhone, getPhoneVariants } = require('./geo');
const { quickSetupUserAndFamily } = require('./familyService');

const SEEN_TG_UPDATES = new Map();
const MAX_SEEN_TG_UPDATES = 10000;

function escapeTelegramHtml(str = '') {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getTelegramConfig() {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const botUsername = (process.env.TELEGRAM_BOT_USERNAME || 'Aishleetech_bot').replace(/^@/, '').trim();
  const defaultChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  const webAppUrl = (process.env.SUPRO_WEB_APP_URL || 'https://aisology.win').replace(/\/+$/, '');
  return { token, botUsername, defaultChatId, webAppUrl };
}

function isDuplicateTelegramUpdate(updateId) {
  if (!updateId) return false;
  const key = String(updateId);
  const now = Date.now();
  const prev = SEEN_TG_UPDATES.get(key);
  if (prev && now - prev < 15 * 60 * 1000) return true;
  if (SEEN_TG_UPDATES.size >= MAX_SEEN_TG_UPDATES) {
    const oldest = SEEN_TG_UPDATES.keys().next().value;
    if (oldest !== undefined) SEEN_TG_UPDATES.delete(oldest);
  }
  SEEN_TG_UPDATES.set(key, now);
  return false;
}

/**
 * Official Telegram Mini App `initData` HMAC-SHA256 verification.
 * Spec: secret = HMAC_SHA256("WebAppData", botToken), hash = HMAC_SHA256(secret, dataCheckString).
 */
function verifyTelegramInitData(initDataRaw, botTokenOverride = '') {
  const token = (botTokenOverride || getTelegramConfig().token || '').trim();
  if (!token || !initDataRaw) {
    return { valid: false, reason: 'missing_token_or_init_data' };
  }

  try {
    const params = new URLSearchParams(String(initDataRaw));
    const receivedHash = params.get('hash');
    if (!receivedHash || !/^[0-9a-f]{64}$/i.test(receivedHash)) {
      return { valid: false, reason: 'invalid_hash_format' };
    }

    const pairs = [];
    for (const [k, v] of params.entries()) {
      if (k === 'hash') continue;
      pairs.push(`${k}=${v}`);
    }
    pairs.sort();
    const dataCheckString = pairs.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
    const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const a = Buffer.from(receivedHash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, reason: 'invalid_signature' };
    }

    const authDate = parseInt(params.get('auth_date') || '0', 10);
    if (authDate > 0 && Math.floor(Date.now() / 1000) - authDate > 24 * 3600) {
      return { valid: false, reason: 'expired_init_data' };
    }

    let user = null;
    const rawUser = params.get('user');
    if (rawUser) {
      try {
        user = JSON.parse(rawUser);
      } catch (_) {}
    }

    return {
      valid: true,
      user,
      authDate,
      startParam: params.get('start_param') || '',
    };
  } catch (err) {
    return { valid: false, reason: err.message };
  }
}

async function callTelegramApi(method, payload = {}) {
  const { token } = getTelegramConfig();
  if (!token) return { ok: false, skipped: 'TELEGRAM_BOT_TOKEN not configured' };

  try {
    const res = await axios.post(`https://api.telegram.org/bot${token}/${method}`, payload, {
      timeout: 10000,
    });
    return res.data;
  } catch (err) {
    const detail = err.response?.data || err.message;
    console.warn(`[TELEGRAM API ${method} WARN]`, detail);
    return { ok: false, error: detail };
  }
}

async function sendTelegramMessage(chatId, text, extra = {}) {
  if (!chatId || !text) return { ok: false };
  return callTelegramApi('sendMessage', {
    chat_id: String(chatId),
    text: String(text).slice(0, 4096),
    parse_mode: extra.parse_mode || 'Markdown',
    disable_web_page_preview: extra.disable_web_page_preview ?? true,
    ...extra,
  });
}

async function sendTelegramDocumentBuffer(chatId, filename, buffer, caption = '') {
  const { token } = getTelegramConfig();
  if (!token || !chatId || !buffer) return { ok: false, skipped: 'missing_params' };

  try {
    const boundary = `----AisologyPdf${Date.now()}`;
    const safeFile = String(filename || 'aisology_study_sheet.pdf').replace(/[^a-zA-Z0-9_.-]+/g, '_');
    const parts = [
      `--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${String(chatId)}\r\n`,
      caption ? `--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${String(caption).slice(0, 1000)}\r\n` : '',
      `--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${safeFile}"\r\nContent-Type: application/pdf\r\n\r\n`,
    ].join('');
    const tail = `\r\n--${boundary}--\r\n`;
    const body = Buffer.concat([Buffer.from(parts, 'utf8'), buffer, Buffer.from(tail, 'utf8')]);
    const res = await axios.post(`https://api.telegram.org/bot${token}/sendDocument`, body, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      timeout: 15000,
    });
    return res.data;
  } catch (err) {
    console.warn('[TELEGRAM SEND DOCUMENT WARN]', err.response?.data || err.message);
    return { ok: false, error: err.message };
  }
}

async function downloadTelegramFileBase64(fileId) {
  const { token } = getTelegramConfig();
  if (!token || !fileId) return null;
  try {
    const gf = await callTelegramApi('getFile', { file_id: String(fileId) });
    const filePath = gf?.result?.file_path;
    if (!filePath) return null;
    const dl = await axios.get(`https://api.telegram.org/file/bot${token}/${filePath}`, {
      responseType: 'arraybuffer',
      timeout: 12000,
    });
    const ext = String(filePath).split('.').pop()?.toLowerCase() || 'jpg';
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return { base64: Buffer.from(dl.data).toString('base64'), mimeType: mime };
  } catch {
    return null;
  }
}

async function sendTelegramQuizPoll(chatId, q) {
  if (!chatId || !q) return { ok: false };
  const optsMap = q.options || {};
  const optionKeys = ['A', 'B', 'C', 'D'].filter((k) => optsMap[k]);
  if (optionKeys.length < 2) return { ok: false, error: 'insufficient_options' };
  const options = optionKeys.map((k) => String(optsMap[k]).slice(0, 100));
  const correctIdx = Math.max(0, optionKeys.indexOf(String(q.correct_option || 'A').toUpperCase()));
  const questionText = String(q.question_text_ta || q.question_text || 'AISOLOGY Daily Quiz').slice(0, 295);

  return callTelegramApi('sendPoll', {
    chat_id: String(chatId),
    question: questionText,
    options,
    type: 'quiz',
    correct_option_id: correctIdx,
    is_anonymous: false,
    explanation: q.explanation ? String(q.explanation).slice(0, 200) : undefined,
  });
}

function buildStudentMiniAppKeyboard(webAppUrl) {
  return {
    inline_keyboard: [
      [
        { text: '🚀 Open AISOLOGY Fullscreen App', web_app: { url: `${webAppUrl}/?tg_mini=1` } },
      ],
      [
        { text: '📝 Take TestO Exam', web_app: { url: `${webAppUrl}/testo/?tg_mini=1` } },
        { text: '🤖 Ask SIA AI', web_app: { url: `${webAppUrl}/sia/?tg_mini=1` } },
      ],
      [
        { text: '⚡ Daily Quiz Poll', callback_data: 'tg_quiz' },
        { text: '📚 Today Lesson', callback_data: 'tg_lesson' },
      ],
    ],
  };
}

async function syncTelegramMenuButton(customWebAppUrl) {
  const { webAppUrl } = getTelegramConfig();
  const baseUrl = (customWebAppUrl || webAppUrl || 'https://aisology.win').replace(/\/+$/, '');
  return callTelegramApi('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'AISOLOGY App',
      web_app: { url: `${baseUrl}/?tg_mini=1` },
    },
  });
}

async function findLinkedPhoneByTelegramChatId(chatId) {
  if (!chatId) return null;
  const r = await pool
    .query(
      `SELECT phone, full_name, pincode, active_hub FROM profiles
       WHERE telegram_chat_id = $1
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [String(chatId)]
    )
    .catch(() => ({ rows: [] }));
  return r.rows[0] || null;
}

async function linkTelegramUser({ chatId, username = '', firstName = '', rawPhone = '' }) {
  const tgId = String(chatId || '').trim();
  if (!tgId) return null;
  const { clean10 } = normalizePhone(rawPhone);

  if (clean10 && clean10.length === 10) {
    await quickSetupUserAndFamily({
      phone: clean10,
      full_name: firstName || undefined,
      hub_category: 'student',
    }).catch(() => {});

    const variants = getPhoneVariants(clean10);
    await pool
      .query(
        `UPDATE profiles
         SET telegram_chat_id = $1,
             telegram_username = COALESCE(NULLIF($2, ''), telegram_username),
             updated_at = NOW()
         WHERE phone = ANY($3::text[]) OR whatsapp = ANY($3::text[])`,
        [tgId, String(username || ''), variants]
      )
      .catch(() => {});

    return { phone: clean10, telegram_chat_id: tgId, linked: true };
  }

  return { phone: null, telegram_chat_id: tgId, linked: false };
}

async function fetchSingleQuizQuestion() {
  try {
    const { fetchTargetedQuizQuestion } = require('./autoBotEngine');
    const q = await fetchTargetedQuizQuestion('TNPSC');
    if (q && q.options) return q;
  } catch (_) {}

  return {
    question_text: 'Which Article of the Indian Constitution is known as the "Heart and Soul of the Constitution"?',
    question_text_ta: 'இந்திய அரசியலமைப்பின் "இதயம் மற்றும் ஆன்மா" என டாக்டர் அம்பேத்கர் கூறிய பிரிவு எது?',
    options: {
      A: 'Article 14',
      B: 'Article 19',
      C: 'Article 21',
      D: 'Article 32',
    },
    correct_option: 'D',
    explanation: 'Article 32 provides the Right to Constitutional Remedies.',
  };
}

async function handleTelegramUpdate(update) {
  if (!update || isDuplicateTelegramUpdate(update.update_id)) return { skipped: true };

  const { webAppUrl } = getTelegramConfig();

  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = cb.message?.chat?.id || cb.from?.id;
    const data = String(cb.data || '');
    await callTelegramApi('answerCallbackQuery', { callback_query_id: cb.id });

    if (data === 'tg_quiz') {
      const q = await fetchSingleQuizQuestion();
      await sendTelegramQuizPoll(chatId, q);
      return { action: 'tg_quiz' };
    }
    if (data === 'tg_lesson') {
      const linked = await findLinkedPhoneByTelegramChatId(chatId);
      const { getDailyTutoLesson } = require('./waExamCoachingService');
      const lesson = await getDailyTutoLesson(linked?.phone || '6381029380').catch(() => null);
      const text = lesson?.reply || `📚 Open *AISOLOGY 365×8 Daily Lessons* directly in the Mini App below!`;
      await sendTelegramMessage(chatId, text, { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) });
      return { action: 'tg_lesson' };
    }
    if (data.startsWith('tg_done_hr:')) {
      const [, cId, dStr, sStr] = data.split(':');
      const linked = await findLinkedPhoneByTelegramChatId(chatId);
      if (!linked?.phone) {
        await sendTelegramMessage(chatId, '📲 Link your 10-digit mobile first via /start so we can save your 365×8 progress!');
        return { action: 'tg_done_hr_unlinked' };
      }
      const { complete300x8Session } = require('./waExamCoachingService');
      const resDone = await complete300x8Session({
        phone: linked.phone,
        courseId: cId || 'school-std-10',
        dayNumber: Number(dStr) || 1,
        sessionNumber: Number(sStr) || 1,
        notes: 'Completed via Telegram 1-Tap Hourly Reminder',
      }).catch(() => null);
      if (resDone) {
        const msgText = resDone.day_completed && resDone.unlocked_next
          ? `✅ *Hour ${resDone.session_number} Saved!* (+20 XP)\n\n🎉 *DAY ${resDone.day_number} COMPLETED!*\n🔓 *Day ${resDone.unlocked_day} of 365* is now UNLOCKED on your AISOLOGY Portal & Android App!`
          : `✅ *Hour ${resDone.session_number} Marked Done!* (+20 XP)\n📊 *Day ${resDone.day_number} Progress:* ${resDone.completed_hours_today}/${resDone.required_hours} hours toward unlocking Day ${Math.min(365, resDone.day_number + 1)}.`;
        await sendTelegramMessage(chatId, msgText, { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) });
      }
      return { action: 'tg_done_hr', ok: Boolean(resDone) };
    }
    if (data === 'tg_adm_check') {
      const {
        isTelegramAdminChat,
        findCoursesMissingNextDayVideos,
        buildMissingVideosTelegramCard,
      } = require('./tutoAdminReminderService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const missing = await findCoursesMissingNextDayVideos();
      if (!missing.length) {
        await sendTelegramMessage(
          chatId,
          `✅ <b>All Next-Day Course Videos Updated!</b>\nEvery active learner's upcoming day already has curated YouTube links.`,
          {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: '🎬 Edit Class 10 (TNSB) Day 1', callback_data: 'adm_p:class_10:TNSB:1:1' }],
                [{ text: '🎬 Edit Class 12 (TNSB) Day 1', callback_data: 'adm_p:class_12:TNSB:1:1' }],
              ],
            },
          }
        );
        return { action: 'tg_adm_check', missingCount: 0 };
      }
      const card = buildMissingVideosTelegramCard(missing);
      await sendTelegramMessage(chatId, card.text, {
        parse_mode: 'HTML',
        reply_markup: card.replyMarkup,
      });
      return { action: 'tg_adm_check', missingCount: missing.length };
    }
    if (
      data.startsWith('adm_p:') ||
      data.startsWith('adm_h:') ||
      data.startsWith('tg_adm_pick:') ||
      data.startsWith('tg_adm_hour:')
    ) {
      const [, trackKey, board, dayStr, hrStr] = data.split(':');
      const {
        isTelegramAdminChat,
        setAdminTgSession,
        buildAdminSlotPromptMessage,
      } = require('./tutoAdminReminderService');
      const { buildMergedHourlySlots } = require('./tutoHourlyPlanService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };

      const session = await setAdminTgSession({
        chatId,
        adminPhone: adminInfo.phone,
        trackKey: trackKey || 'class_10',
        board: board || 'TNSB',
        dayNumber: Number(dayStr) || 1,
        hourIndex: Number(hrStr) || 1,
      });
      const merged = await buildMergedHourlySlots({
        trackInput: session.track_key,
        board: session.school_board,
        dayNumber: session.day_number,
      });
      const prompt = buildAdminSlotPromptMessage({
        session,
        trackLabel: merged.track?.label || session.track_key,
        slots: merged.slots || [],
      });
      await sendTelegramMessage(chatId, prompt.text, {
        parse_mode: 'HTML',
        reply_markup: prompt.replyMarkup,
      });
      return {
        action: data.startsWith('adm_h:') || data.startsWith('tg_adm_hour:') ? 'tg_adm_hour' : 'tg_adm_pick',
        trackKey: session.track_key,
        dayNumber: session.day_number,
        hourIndex: session.hour_index,
      };
    }
    if (data === 'tadm_check') {
      const {
        isTelegramAdminChat,
        buildMissingTestoTelegramCard,
      } = require('./tutoAdminReminderService');
      const { findCoursesMissingNextDayTestoExams } = require('./testoCbtService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const missing = await findCoursesMissingNextDayTestoExams();
      if (!missing.length) {
        await sendTelegramMessage(
          chatId,
          `✅ <b>All Next-Day TestO CBT Exams &amp; Solution Videos Ready!</b>`,
          {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: '📝 Setup Banking CBT D1·H1', callback_data: 'tadm_p:banking:ALL:1:1' }],
                [{ text: '📝 Setup Class 10 TNSB D1·H1', callback_data: 'tadm_p:class_10:TNSB:1:1' }],
              ],
            },
          }
        );
        return { action: 'tg_testo_adm_check', missingCount: 0 };
      }
      const card = buildMissingTestoTelegramCard(missing);
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_testo_adm_check', missingCount: missing.length };
    }
    if (data.startsWith('tadm_p:') || data.startsWith('tadm_h:')) {
      const [, trackKey, board, dayStr, hrStr] = data.split(':');
      const {
        isTelegramAdminChat,
        setAdminTgSession,
        buildAdminTestoSlotPromptMessage,
      } = require('./tutoAdminReminderService');
      const { getTestoDaySchedule } = require('./testoCbtService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const session = await setAdminTgSession({
        chatId,
        adminPhone: adminInfo.phone,
        targetApp: 'testo',
        trackKey: trackKey || 'class_10',
        board: board || 'TNSB',
        dayNumber: Number(dayStr) || 1,
        hourIndex: Number(hrStr) || 1,
      });
      const sched = await getTestoDaySchedule({
        trackInput: session.track_key,
        board: session.school_board,
        dayNumber: session.day_number,
      });
      const prompt = buildAdminTestoSlotPromptMessage({
        session,
        trackLabel: sched.track?.label || session.track_key,
        slots: sched.slots || [],
      });
      await sendTelegramMessage(chatId, prompt.text, { parse_mode: 'HTML', reply_markup: prompt.replyMarkup });
      return { action: 'tg_testo_adm_pick', trackKey: session.track_key, dayNumber: session.day_number, hourIndex: session.hour_index };
    }
    if (data.startsWith('tadm_ai:')) {
      const [, trackKey, board, dayStr, hrStr] = data.split(':');
      const {
        isTelegramAdminChat,
        setAdminTgSession,
        buildAdminTestoSlotPromptMessage,
      } = require('./tutoAdminReminderService');
      const { generateAdminAiCbtExam, getTestoDaySchedule } = require('./testoCbtService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      try {
        const gen = await generateAdminAiCbtExam({
          trackInput: trackKey || 'class_10',
          board: board || 'TNSB',
          dayNumber: Number(dayStr) || 1,
          hourNumber: Number(hrStr) || 1,
          questionCount: 10,
          phone: adminInfo.phone,
          autoPublish: true,
        });
        const session = await setAdminTgSession({
          chatId,
          adminPhone: adminInfo.phone,
          targetApp: 'testo',
          trackKey: trackKey || 'class_10',
          board: board || 'TNSB',
          dayNumber: Number(dayStr) || 1,
          hourIndex: Number(hrStr) || 1,
        });
        const sched = await getTestoDaySchedule({
          trackInput: session.track_key,
          board: session.school_board,
          dayNumber: session.day_number,
        });
        const prompt = buildAdminTestoSlotPromptMessage({
          session,
          trackLabel: sched.track?.label || session.track_key,
          slots: sched.slots || [],
        });
        await sendTelegramMessage(
          chatId,
          `✨ <b>Generated &amp; Published ${gen.question_count} Bilingual CBT Questions!</b>\nModel: ${gen.model} (${gen.gemini_source})\n\n${prompt.text}`,
          { parse_mode: 'HTML', reply_markup: prompt.replyMarkup }
        );
        return { action: 'tg_testo_ai_generated', count: gen.question_count };
      } catch (err) {
        await sendTelegramMessage(chatId, `⚠️ Gemini CBT Generation failed: ${err.message}`);
        return { action: 'tg_testo_ai_error', error: err.message };
      }
    }
    if (data.startsWith('tadm_sec:')) {
      const [, trackKey, board, dayStr, hrStr] = data.split(':');
      const {
        isTelegramAdminChat,
        setAdminTgSession,
        buildAdminTestoSlotPromptMessage,
      } = require('./tutoAdminReminderService');
      const { getTestoDaySchedule, saveAdminTestoHourExam } = require('./testoCbtService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const dayNumber = Number(dayStr) || 1;
      const hourNumber = Number(hrStr) || 1;
      const beforeSched = await getTestoDaySchedule({
        trackInput: trackKey || 'class_10',
        board: board || 'TNSB',
        dayNumber,
      });
      const existingSlot = (beforeSched.slots || []).find((s) => Number(s.hour_number) === hourNumber) || {};
      const nextStrict = existingSlot.strict_cbt === false;
      await saveAdminTestoHourExam({
        trackInput: trackKey || 'class_10',
        board: board || 'TNSB',
        dayNumber,
        hourNumber,
        examTitle: existingSlot.exam_title,
        examTitleTa: existingSlot.exam_title_ta,
        subject: existingSlot.subject || 'General',
        syllabusScope: existingSlot.syllabus_scope || '',
        examPattern: existingSlot.mode,
        durationMinutes: existingSlot.duration_minutes,
        positiveMark: existingSlot.positive_mark,
        negativeMark: existingSlot.negative_mark,
        passingPct: existingSlot.passing_pct,
        strictCbt: nextStrict,
        enforceFullscreen: nextStrict,
        blockCopyPaste: nextStrict,
        trackTabSwitches: nextStrict,
        maxViolations: nextStrict ? Math.max(1, Number(existingSlot.max_violations || 3)) : 0,
        shuffleQuestions: existingSlot.shuffle_questions,
        shuffleOptions: existingSlot.shuffle_options,
        allowCalculator: existingSlot.allow_calculator,
        youtubeUrl: existingSlot.youtube_url || '',
        notesUrl: existingSlot.notes_url || '',
        questions: Array.isArray(existingSlot.questions) ? existingSlot.questions : [],
        aiGenerated: Boolean(existingSlot.ai_generated),
        updatedBy: adminInfo.phone,
      });
      const session = await setAdminTgSession({
        chatId,
        adminPhone: adminInfo.phone,
        targetApp: 'testo',
        trackKey: trackKey || 'class_10',
        board: board || 'TNSB',
        dayNumber,
        hourIndex: hourNumber,
      });
      const afterSched = await getTestoDaySchedule({
        trackInput: session.track_key,
        board: session.school_board,
        dayNumber: session.day_number,
      });
      const prompt = buildAdminTestoSlotPromptMessage({
        session,
        trackLabel: afterSched.track?.label || session.track_key,
        slots: afterSched.slots || [],
      });
      await sendTelegramMessage(
        chatId,
        `${nextStrict ? '🔒 <b>Strict CBT Security ENABLED</b>' : '🔓 <b>Open Practice Mode ENABLED (Security OFF)</b>'} for <b>Hour ${hourNumber}</b>\n\n${prompt.text}`,
        { parse_mode: 'HTML', reply_markup: prompt.replyMarkup }
      );
      return { action: 'tg_testo_sec_toggled', hourNumber, strictCbt: nextStrict };
    }
    if (data === 'tg_pause_today') {
      const linked = await findLinkedPhoneByTelegramChatId(chatId);
      if (linked?.phone) {
        const { updateTelegramAlertSettings } = require('./academicCalendarService');
        await updateTelegramAlertSettings({ phone: linked.phone, pause_today: true }).catch(() => {});
      }
      await sendTelegramMessage(chatId, '🔕 *Study reminders paused for today (IST).* Your class-wise 365×8 alerts will resume automatically tomorrow morning.');
      return { action: 'tg_pause_today' };
    }
    if (data === 'admd_courses') {
      const { isTelegramAdminChat, buildAdminTelegramCoursePicker } = require('./tutoAdminReminderService');
      const { listUnifiedCourses } = require('./testoCbtService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const courses = await listUnifiedCourses({ includeUnpublished: false });
      const card = buildAdminTelegramCoursePicker(courses);
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_admd_courses' };
    }
    if (data.startsWith('admd_trk:')) {
      const [, trk, brd] = data.split(':');
      const { isTelegramAdminChat, setAdminTgDraft, buildAdminIdeaStudioMessage } = require('./tutoAdminReminderService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const { session, draft } = await setAdminTgDraft(chatId, {}, { adminPhone: adminInfo.phone, trackKey: trk || 'class_10', board: brd || 'ALL' });
      const card = buildAdminIdeaStudioMessage({ session, draft });
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_admd_track_set', trackKey: session.track_key };
    }
    if (data === 'admd_nextd' || data === 'admd_nexth') {
      const { isTelegramAdminChat, getAdminTgSession, setAdminTgDraft, buildAdminIdeaStudioMessage } = require('./tutoAdminReminderService');
      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const cur = await getAdminTgSession(chatId);
      const nextDay = data === 'admd_nextd' ? ((Number(cur?.day_number || 1) % 365) + 1) : Number(cur?.day_number || 1);
      const nextHour = data === 'admd_nexth' ? ((Number(cur?.hour_index || 1) % 8) + 1) : Number(cur?.hour_index || 1);
      const { session, draft } = await setAdminTgDraft(chatId, {}, { adminPhone: adminInfo.phone, dayNumber: nextDay, hourIndex: nextHour });
      const card = buildAdminIdeaStudioMessage({ session, draft });
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_admd_slot_shifted', dayNumber: nextDay, hourIndex: nextHour };
    }
    if (data.startsWith('admd_pub:')) {
      const mode = data.split(':')[1] || 'all_in_one';
      const { isTelegramAdminChat, getAdminTgSession, clearAllTutoReadCaches } = require('./tutoAdminReminderService');
      const {
        saveAdminResource,
        saveAdminTestoHourExam,
        generateAiContentFromAdminMedia,
      } = require('./testoCbtService');
      const { saveAdminHourlyPlan } = require('./tutoHourlyPlanService');
      const { buildMergedHourlySlots } = require('./tutoHourlyPlanService');
      const { buildStudySheetPdfBuffer } = require('./studyPdfGenerator');

      const adminInfo = await isTelegramAdminChat(chatId);
      if (!adminInfo) return { action: 'tg_adm_forbidden' };
      const sess = await getAdminTgSession(chatId);
      const draft = sess?.draft_payload && typeof sess.draft_payload === 'object' ? sess.draft_payload : {};
      const trackKey = sess?.track_key || 'class_10';
      const board = sess?.school_board || 'TNSB';
      const dayNum = Number(sess?.day_number || 1);
      const hourNum = Number(sess?.hour_index || 1);

      try {
        if (mode === 'save_only') {
          const savedRes = await saveAdminResource({
            trackInput: trackKey,
            board,
            dayNumber: dayNum,
            hourNumber: hourNum,
            targetApp: draft.kind === 'google_form' ? 'testo' : 'both',
            resourceKind: draft.kind || '',
            title: draft.title || draft.fetched_title || draft.caption || `Shared ${draft.kind || 'Study'} Resource`,
            url: draft.url || '',
            imageDataUrl: draft.image_base64 ? `data:${draft.image_mime || 'image/jpeg'};base64,${draft.image_base64}` : '',
            notes: draft.caption || draft.fetched_description || '',
            updatedBy: `telegram:${adminInfo.phone || chatId}`,
          });
          if (draft.url && ['youtube', 'facebook', 'instagram', 'article'].includes(draft.kind || '')) {
            const merged = await buildMergedHourlySlots({ trackInput: trackKey, board, dayNumber: dayNum });
            const nextSlots = (merged.slots || []).map((s, i) =>
              Number(s.hour_number || i + 1) === hourNum
                ? {
                    ...s,
                    topic_title: savedRes.title || s.topic_title,
                    ...(draft.kind === 'youtube' ? { youtube_url: draft.url } : { content_url: draft.url }),
                  }
                : s
            );
            await saveAdminHourlyPlan({ trackInput: trackKey, board, dayNumber: dayNum, hourlySlots: nextSlots, updatedBy: `telegram:${adminInfo.phone}` }).catch(() => {});
          }
          clearAllTutoReadCaches();
          await sendTelegramMessage(
            chatId,
            `✅ <b>Published "${String(savedRes.title || '')}"!</b>\nCourse: <b>${trackKey.toUpperCase()}</b> · Day ${dayNum} · Hour ${hourNum}\nStudents see this live on TutO &amp; TestO!`,
            { parse_mode: 'HTML' }
          );
          return { action: 'tg_admd_saved_only', resourceId: savedRes.id };
        }

        if (mode === 'google_form') {
          await saveAdminTestoHourExam({
            trackInput: trackKey,
            board,
            dayNumber: dayNum,
            hourNumber: hourNum,
            examTitle: draft.title || draft.caption || `Day ${dayNum} Hour ${hourNum} Form Test`,
            googleFormUrl: draft.url || '',
            updatedBy: `telegram:${adminInfo.phone || chatId}`,
          });
          const resRec = await saveAdminResource({
            trackInput: trackKey,
            board,
            dayNumber: dayNum,
            hourNumber: hourNum,
            targetApp: 'testo',
            resourceKind: 'google_form',
            title: draft.title || draft.caption || `Google Form Test (D${dayNum}·H${hourNum})`,
            url: draft.url || '',
            updatedBy: `telegram:${adminInfo.phone || chatId}`,
          });
          await sendTelegramMessage(
            chatId,
            `✅ <b>Google Form Test Published to TestO!</b>\nCourse: <b>${trackKey.toUpperCase()}</b> · Day ${dayNum} Hour ${hourNum}\n🔗 Form: ${draft.url}`,
            { parse_mode: 'HTML' }
          );
          return { action: 'tg_admd_google_form_saved', resourceId: resRec.id };
        }

        const aiOut = await generateAiContentFromAdminMedia({
          trackInput: trackKey,
          board,
          dayNumber: dayNum,
          hourNumber: hourNum,
          mode,
          title: draft.title || draft.fetched_title || '',
          promptText: draft.caption || draft.fetched_description || '',
          sourceUrl: draft.url || '',
          imageBase64: draft.image_base64 || '',
          imageMimeType: draft.image_mime || 'image/jpeg',
          questionCount: 8,
          phone: adminInfo.phone,
          autoPublish: true,
          updatedBy: `telegram:${adminInfo.phone || chatId}`,
        });
        clearAllTutoReadCaches();

        const apiBase = (process.env.PUBLIC_API_BASE || 'https://api.aisology.win').replace(/\/+$/, '');
        const printUrl = aiOut.print_sheet_path ? `${apiBase}${aiOut.print_sheet_path}` : '';
        const pdfUrl = aiOut.pdf_download_path ? `${apiBase}${aiOut.pdf_download_path}` : '';

        if (['pdf_oneliner', 'all_in_one'].includes(mode)) {
          const pdfBuf = buildStudySheetPdfBuffer({
            title: aiOut.title_en,
            courseLabel: `${trackKey.toUpperCase()} (${board}) · Day ${dayNum} Hour ${hourNum}`,
            subject: aiOut.subject,
            sourceUrl: draft.url || '',
            summaryEn: aiOut.summary_en,
            oneLiners: aiOut.one_liners || [],
            questions: aiOut.questions || [],
          });
          await sendTelegramDocumentBuffer(
            chatId,
            `AISOLOGY_${trackKey}_D${dayNum}_H${hourNum}.pdf`,
            pdfBuf,
            `📄 ${aiOut.title_en} — One-Liners + ${aiOut.questions?.length || 0} MCQs & Answer Key`
          );
        }

        const olPreview = (aiOut.one_liners || []).slice(0, 3).map((x, idx) => `${idx + 1}. ${typeof x === 'object' ? (x.en || '') : x}`).join('\n');
        await sendTelegramMessage(
          chatId,
          `✨ <b>AI Created &amp; Published (${mode.toUpperCase()})!</b>\n` +
            `📚 <b>${aiOut.title_en}</b>\n` +
            `🎯 ${trackKey.toUpperCase()} (${board}) · Day ${dayNum} · Hour ${hourNum}\n` +
            (aiOut.saved_tuto_plan ? `✅ Updated TutO Hourly Class\n` : '') +
            (aiOut.saved_testo_exam ? `✅ Published TestO CBT (${aiOut.questions?.length || 0} MCQs)\n` : '') +
            (olPreview ? `\n<b>⚡ One-Liners Sample:</b>\n${olPreview}\n` : '') +
            (printUrl ? `\n🖨️ Bilingual Tamil+EN Sheet: ${printUrl}` : '') +
            (pdfUrl ? `\n📥 PDF Link: ${pdfUrl}` : ''),
          { parse_mode: 'HTML' }
        );
        return { action: 'tg_admd_ai_published', mode, resourceId: aiOut.saved_resource?.id || null };
      } catch (err) {
        await sendTelegramMessage(chatId, `⚠️ AI Publish error: ${err.message}`);
        return { action: 'tg_admd_ai_error', error: err.message };
      }
    }
    return { action: 'tg_callback_ignored' };
  }

  const msg = update.message;
  if (!msg || !msg.chat?.id) return { ignored: true };

  const chatId = String(msg.chat.id);
  const username = msg.from?.username || '';
  const firstName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim();

  // Admin photo / image share -> capture image & show AI Creation Studio menu
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const { isTelegramAdminChat, setAdminTgDraft, buildAdminIdeaStudioMessage } = require('./tutoAdminReminderService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (adminInfo) {
      const largest = msg.photo[msg.photo.length - 1];
      const imgData = await downloadTelegramFileBase64(largest.file_id);
      const caption = String(msg.caption || '').trim();
      const { session, draft } = await setAdminTgDraft(
        chatId,
        {
          kind: 'image',
          title: caption.slice(0, 100) || 'Shared Educational Visual / Worksheet',
          caption,
          image_base64: imgData?.base64 || '',
          image_mime: imgData?.mimeType || 'image/jpeg',
        },
        { adminPhone: adminInfo.phone }
      );
      const card = buildAdminIdeaStudioMessage({ session, draft });
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_adm_photo_captured' };
    }
  }

  // 1. Contact sharing (links Telegram Chat ID AND activates any pending first-time OTP session!)
  if (msg.contact?.phone_number) {
    const linked = await linkTelegramUser({
      chatId,
      username,
      firstName,
      rawPhone: msg.contact.phone_number,
    });
    let otpNote = '';
    if (linked?.phone) {
      const { activateTelegramFirstTimeOtp } = require('./waAuthService');
      const pend = await pool.query(
        `SELECT 1 FROM magic_login_tokens WHERE phone = $1 AND status = 'PENDING' AND source LIKE 'telegram%' AND expires_at > NOW() LIMIT 1`,
        [linked.phone]
      ).catch(() => ({ rows: [] }));
      if (pend.rows.length > 0) {
        const otpRes = await activateTelegramFirstTimeOtp({
          phone: linked.phone,
          telegramChatId: chatId,
          telegramUsername: username,
          fullName: firstName,
        }).catch(() => null);
        if (otpRes?.otp) {
          otpNote = `\n\n🔐 *Your 6-Digit First-Time Login OTP:* *${otpRes.otp}*\n_(Your waiting Web / Android App screen has also been unlocked — set your 4-digit PIN next!)_`;
        }
      }
    }
    await sendTelegramMessage(
      chatId,
      `✅ *Phone Linked Successfully (+91 ${linked.phone})!*\n\n` +
        `🆓 All your AISOLOGY Student 365×8 reminders, quiz alerts & family updates arrive here on Telegram at *₹0 fee*.` +
        otpNote +
        `\n\n👇 Open the full interactive AISOLOGY Web App right inside Telegram:`,
      {
        reply_markup: {
          remove_keyboard: true,
          ...buildStudentMiniAppKeyboard(webAppUrl),
        },
      }
    );
    return { action: 'tg_contact_linked', phone: linked.phone };
  }

  const text = String(msg.text || '').trim();
  const lower = text.toLowerCase();

  // Handle /start otp_<10digits> (First-Time Login OTP Fallback) or /start <optional_phone>
  if (lower.startsWith('/start')) {
    const startArg = text.replace(/^\/start\s*/i, '').trim();
    const otpArgMatch = startArg.match(/^otp_(\d{10,12})$/i);
    if (otpArgMatch) {
      const targetPhone = otpArgMatch[1].replace(/\D/g, '').slice(-10);
      const { activateTelegramFirstTimeOtp } = require('./waAuthService');
      const activated = await activateTelegramFirstTimeOtp({
        phone: targetPhone,
        telegramChatId: chatId,
        telegramUsername: username,
        fullName: firstName,
      }).catch(() => null);
      if (activated?.otp) {
        await sendTelegramMessage(
          chatId,
          `🔐 *AISOLOGY First-Time Login OTP*\n\n` +
            `📱 Mobile: *+91 ${activated.phone}*\n` +
            `🔢 *6-Digit OTP:* *${activated.otp}*\n\n` +
            `✅ _Your AISOLOGY Web / Mobile App login screen will unlock automatically, OR enter *${activated.otp}* on screen._\n` +
            `🔑 Next step: Set your *4-Digit PIN* so you can open both Web & Android App directly next time!`,
          { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
        );
        return { action: 'tg_first_time_otp', phone: activated.phone };
      }
    }

    const adminLinkMatch = startArg.match(/^admin_link_(\d{10,12})$/i);
    if (adminLinkMatch) {
      const linked = await linkTelegramUser({ chatId, username, firstName, rawPhone: adminLinkMatch[1] });
      const { isTelegramAdminChat } = require('./tutoAdminReminderService');
      const adminCheck = await isTelegramAdminChat(chatId);
      await sendTelegramMessage(
        chatId,
        adminCheck
          ? `🔐 *AISOLOGY Admin Telegram Connected!*\n` +
              `📱 Linked Mobile: *+91 ${linked?.phone || adminLinkMatch[1]}*\n` +
              `📢 You will now receive automatic *1-Day-Ahead Missing Video Alerts* and can paste YouTube share links directly here.\n\n` +
              `Use \`/adminplan\` anytime to update any course & hour.`
          : `✅ *Telegram Linked to +91 ${linked?.phone || adminLinkMatch[1]}*\n_(Note: Admin Studio features require an Admin profile role.)_`,
        adminCheck
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: '📋 Check Next-Day Missing Videos', callback_data: 'tg_adm_check' }]],
              },
            }
          : { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
      );
      return { action: 'tg_admin_linked', isAdmin: Boolean(adminCheck), phone: linked?.phone || null };
    }

    const linkArgMatch = startArg.match(/^link_(\d{10,12})$/i);
    if (linkArgMatch) {
      const linked = await linkTelegramUser({ chatId, username, firstName, rawPhone: linkArgMatch[1] });
      if (linked?.phone) {
        const { updateTelegramAlertSettings } = require('./academicCalendarService');
        await updateTelegramAlertSettings({
          phone: linked.phone,
          tg_alerts_enabled: true,
          tg_hourly_alerts: false,
          tg_daily_alerts: false,
        }).catch(() => {});
      }
      await sendTelegramMessage(
        chatId,
        `✅ *AISOLOGY Telegram Helper Connected!*\n` +
          `📱 Linked Mobile: *+91 ${linked?.phone || linkArgMatch[1]}*\n` +
          `🤖 Ask any subject doubt, cutoff question, or tap below to open AISOLOGY in full screen.`,
        { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
      );
      return { action: 'tg_linked_alerts', phone: linked?.phone || null };
    }

    if (/^\d{10,12}$/.test(startArg.replace(/\D/g, ''))) {
      await linkTelegramUser({ chatId, username, firstName, rawPhone: startArg });
    }
    const existing = await findLinkedPhoneByTelegramChatId(chatId);
    const intro =
      `🎓 *வணக்கம் ${firstName || 'Learner'}! Welcome to AISOLOGY (aisology.win)!*\n` +
      `_The Study of Super-Intelligence · by Aishlee Technology_\n\n` +
      `✅ *100% Free Unlimited Quizzes, LKG–12, College, Sports, NEET, JEE, IAS, IFS, TNPSC, MBA & Banking Alerts.*\n` +
      (existing?.phone
        ? `🔗 Linked Mobile: *+91 ${existing.phone}*\n\n`
        : `📲 Tap *Share Mobile Number* below once to sync your AISOLOGY progress & unlock free class-wise alerts:\n\n`) +
      `Commands: \`/today\` • \`/quiz\` • \`/tuto\` • \`/app\` — or ask any study doubt!`;

    if (!existing?.phone) {
      await sendTelegramMessage(chatId, intro, {
        reply_markup: {
          keyboard: [[{ text: '📲 Share Mobile Number (Free Alerts)', request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      });
    }
    await sendTelegramMessage(chatId, `🚀 *Launch AISOLOGY Mini App (No Install Needed):*`, {
      reply_markup: buildStudentMiniAppKeyboard(webAppUrl),
    });
    return { action: 'tg_start' };
  }

  if (lower === '/today' || lower === '/plan' || lower === 'today') {
    const existing = await findLinkedPhoneByTelegramChatId(chatId);
    if (!existing?.phone) {
      await sendTelegramMessage(
        chatId,
        '📲 Link your 10-digit mobile number with `/start link_9876543210` or tap Share Mobile Number so we can load your Class-Wise 365×8 schedule!'
      );
      return { action: 'tg_today_unlinked' };
    }
    const { get300x8DaySchedule } = require('./waExamCoachingService');
    const { getUnlockedDayAndProgress } = require('./academicCalendarService');
    const prog = await getUnlockedDayAndProgress(existing.phone, 'school-std-10').catch(() => ({ unlocked_day: 1 }));
    const sched = await get300x8DaySchedule({
      phone: existing.phone,
      dayNumber: prog.unlocked_day || 1,
    }).catch(() => null);
    if (sched) {
      const slotLines = (sched.sessions || [])
        .map((s) => `${s.completed ? '✅' : '⏳'} *Hr ${s.session_number}* (${s.slot_time}): ${s.mode}`)
        .join('\n');
      const nextTodo = (sched.sessions || []).find((s) => !s.completed) || (sched.sessions || [])[0];
      await sendTelegramMessage(
        chatId,
        `📅 *AISOLOGY ${sched.track_label} — Day ${sched.day_number}/365*\n` +
          `📊 Completed: *${sched.hours_done_today}/${sched.required_hours} req hrs*\n\n${slotLines}`,
        {
          reply_markup: nextTodo
            ? {
                inline_keyboard: [
                  [
                    {
                      text: `✅ Mark Hour ${nextTodo.session_number} Done`,
                      callback_data: `tg_done_hr:${sched.course_id}:${sched.day_number}:${nextTodo.session_number}`,
                    },
                  ],
                  [{ text: '🚀 Open 365×8 Planner', web_app: { url: `${webAppUrl}/#eduLessons` } }],
                ],
              }
            : buildStudentMiniAppKeyboard(webAppUrl),
        }
      );
    }
    return { action: 'tg_today' };
  }

  if (lower === '/quiz' || lower === 'quiz') {
    const q = await fetchSingleQuizQuestion();
    await sendTelegramQuizPoll(chatId, q);
    return { action: 'tg_quiz' };
  }

  if (lower === '/tuto' || lower === '/lesson' || lower === 'tuto' || lower === 'lesson') {
    const existing = await findLinkedPhoneByTelegramChatId(chatId);
    const { getDailyTutoLesson } = require('./waExamCoachingService');
    const lesson = await getDailyTutoLesson(existing?.phone || '6381029380').catch(() => null);
    await sendTelegramMessage(
      chatId,
      lesson?.reply || `📚 Tap below to open today's *365×8 TutO Lesson* inside the AISOLOGY Mini App:`,
      { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
    );
    return { action: 'tg_lesson' };
  }

  if (lower === '/mock' || lower === 'mock') {
    const existing = await findLinkedPhoneByTelegramChatId(chatId);
    const { startWhatsAppMockExam } = require('./waExamCoachingService');
    const mockRes = await startWhatsAppMockExam(existing?.phone || '6381029380').catch(() => null);
    await sendTelegramMessage(
      chatId,
      mockRes?.reply || `📝 Open the *TestO 30,000+ MCQ Exam Portal* below:`,
      { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
    );
    return { action: 'tg_mock' };
  }

  if (lower === '/app' || lower === '/web' || lower === '/menu' || lower === '/help') {
    await sendTelegramMessage(
      chatId,
      `🌐 *AISOLOGY Mini App & Study Tools*\nTap any button below to launch instantly inside Telegram (₹0 messaging cost):`,
      { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
    );
    return { action: 'tg_menu' };
  }

  if (lower.startsWith('/adminplan') || lower === '/missingvideos') {
    const {
      isTelegramAdminChat,
      findCoursesMissingNextDayVideos,
      buildMissingVideosTelegramCard,
      setAdminTgSession,
      buildAdminSlotPromptMessage,
    } = require('./tutoAdminReminderService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (!adminInfo) {
      return { action: 'tg_adm_forbidden' };
    }
    const parts = text.trim().split(/\s+/);
    if (parts.length >= 2 && parts[1] && !parts[1].startsWith('/')) {
      const argTrack = parts[1];
      const argBoard = parts[2] && isNaN(Number(parts[2])) ? parts[2].toUpperCase() : 'TNSB';
      const argDay = parts[2] && !isNaN(Number(parts[2])) ? Number(parts[2]) : Number(parts[3]) || 1;
      const argHour = parts[2] && !isNaN(Number(parts[2])) ? Number(parts[3]) || 1 : Number(parts[4]) || 1;
      const { buildMergedHourlySlots } = require('./tutoHourlyPlanService');
      const session = await setAdminTgSession({
        chatId,
        adminPhone: adminInfo.phone,
        trackKey: argTrack,
        board: argBoard,
        dayNumber: argDay,
        hourIndex: argHour,
      });
      const merged = await buildMergedHourlySlots({
        trackInput: session.track_key,
        board: session.school_board,
        dayNumber: session.day_number,
      });
      const prompt = buildAdminSlotPromptMessage({
        session,
        trackLabel: merged.track?.label || session.track_key,
        slots: merged.slots || [],
      });
      await sendTelegramMessage(chatId, prompt.text, {
        parse_mode: 'HTML',
        reply_markup: prompt.replyMarkup,
      });
      return { action: 'tg_adminplan_direct', trackKey: session.track_key };
    }

    const missing = await findCoursesMissingNextDayVideos();
    if (missing.length > 0) {
      const card = buildMissingVideosTelegramCard(missing);
      await sendTelegramMessage(chatId, card.text, {
        parse_mode: 'HTML',
        reply_markup: card.replyMarkup,
      });
      return { action: 'tg_adminplan_missing', count: missing.length };
    }

    await sendTelegramMessage(
      chatId,
      `✅ <b>All active courses already have Next-Day videos!</b>\nSelect any quick course below to update a lesson hour via YouTube share link:`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🎬 LKG (ALL) Day 1 · H1', callback_data: 'adm_p:lkg:ALL:1:1' }],
            [{ text: '🎬 Class 10 (TNSB) Day 1 · H1', callback_data: 'adm_p:class_10:TNSB:1:1' }],
            [{ text: '🎬 Class 12 (TNSB) Day 1 · H1', callback_data: 'adm_p:class_12:TNSB:1:1' }],
            [{ text: '🎬 NEET UG (NCERT) Day 1 · H1', callback_data: 'adm_p:neet_ug:ALL:1:1' }],
            [{ text: '🎬 TNPSC Gr4 (TNSB) Day 1 · H1', callback_data: 'adm_p:tnpsc_gr4:TNSB:1:1' }],
          ],
        },
      }
    );
    return { action: 'tg_adminplan_picker' };
  }

  if (lower.startsWith('/admintesto') || lower === '/missingexams') {
    const {
      isTelegramAdminChat,
      buildMissingTestoTelegramCard,
    } = require('./tutoAdminReminderService');
    const { findCoursesMissingNextDayTestoExams } = require('./testoCbtService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (!adminInfo) return { action: 'tg_adm_forbidden' };
    const missing = await findCoursesMissingNextDayTestoExams();
    if (missing.length > 0) {
      const card = buildMissingTestoTelegramCard(missing);
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_admintesto_missing', count: missing.length };
    }
    await sendTelegramMessage(
      chatId,
      `✅ <b>All Next-Day TestO CBT Exams Configured!</b>\nPick any course below to generate CBT tests or attach YouTube Solution Videos:`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📝 Banking (IBPS/SBI) D1 · H1', callback_data: 'tadm_p:banking:ALL:1:1' }],
            [{ text: '📝 Class 10 (TNSB) D1 · H1', callback_data: 'tadm_p:class_10:TNSB:1:1' }],
            [{ text: '📝 NEET UG D1 · H1', callback_data: 'tadm_p:neet:ALL:1:1' }],
            [{ text: '📝 TNPSC Group 4 D1 · H1', callback_data: 'tadm_p:tnpsc_4:TNSB:1:1' }],
          ],
        },
      }
    );
    return { action: 'tg_admintesto_picker' };
  }

  // Admin Important Notification Broadcast via Telegram: `/alert Title | Message` or `/notify Message`
  if (lower.startsWith('/alert') || lower.startsWith('/notify')) {
    const { isTelegramAdminChat } = require('./tutoAdminReminderService');
    const { sendAdminBroadcastAlert } = require('./adminAlertService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (!adminInfo) return { action: 'tg_adm_forbidden' };
    const rawArgs = text.replace(/^\/(?:alert|notify)\s*/i, '').trim();
    if (!rawArgs) {
      await sendTelegramMessage(
        chatId,
        `📢 <b>Send Important Alert to All Students:</b>\nSend:\n<code>/alert Exam Notice | Tomorrow TestO CBT starts at 9 AM</code>\n(Appears in the Alert Area across ALL Web, TestO & Mobile modules immediately!)`,
        { parse_mode: 'HTML' }
      );
      return { action: 'tg_admin_alert_help' };
    }
    const segs = rawArgs.split('|').map((x) => x.trim()).filter(Boolean);
    const title = segs.length > 1 ? segs[0] : 'Important Admin Announcement';
    const body = segs.length > 1 ? segs.slice(1).join(' | ') : rawArgs;
    const out = await sendAdminBroadcastAlert({
      title,
      message: body,
      priority: lower.startsWith('/alert') ? 'urgent' : 'important',
      targetTrack: 'ALL',
      targetModule: 'all',
      sendTelegram: true,
      sentBy: `tg_${chatId}`,
    });
    await sendTelegramMessage(
      chatId,
      `📢 <b>Admin Alert Published to All Modules!</b>\n🔔 Title: <b>${escapeTelegramHtml(out.alert.title)}</b>\n📝 ${escapeTelegramHtml(out.alert.message)}\n✈️ Direct Telegram alerts sent: <b>${out.telegram_notified_count}</b> students`,
      { parse_mode: 'HTML' }
    );
    return { action: 'tg_admin_alert_sent', alertId: out.alert?.id, telegramCount: out.telegram_notified_count };
  }

  // Admin quick ad-hoc course creation via Telegram: `/addcourse Spoken English Pro | ALL | 1/0`
  if (lower.startsWith('/addcourse')) {
    const { isTelegramAdminChat, setAdminTgDraft, buildAdminIdeaStudioMessage } = require('./tutoAdminReminderService');
    const { saveAdminAdhocCourse } = require('./testoCbtService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (!adminInfo) return { action: 'tg_adm_forbidden' };
    const rawArgs = text.replace(/^\/addcourse\s*/i, '').trim();
    if (!rawArgs) {
      await sendTelegramMessage(
        chatId,
        `➕ <b>Create / Edit Course via Telegram:</b>\nSend:\n<code>/addcourse Spoken English Mastery | ALL | 1/0</code>`,
        { parse_mode: 'HTML' }
      );
      return { action: 'tg_addcourse_help' };
    }
    const segs = rawArgs.split('|').map((x) => x.trim());
    const cTitle = segs[0] || 'Custom Course';
    const cBoard = (segs[1] || 'ALL').toUpperCase();
    const markParts = (segs[2] || '1/0').split('/');
    const mRight = Number(markParts[0] || 1) || 1;
    const mWrong = Number(markParts[1] || 0) || 0;
    const saved = await saveAdminAdhocCourse({
      label: cTitle,
      boardDefault: cBoard,
      marksRight: mRight,
      marksWrong: mWrong,
      updatedBy: `telegram:${adminInfo.phone || chatId}`,
    });
    const { session, draft } = await setAdminTgDraft(
      chatId,
      { kind: 'ai_lesson', title: cTitle },
      { adminPhone: adminInfo.phone, trackKey: saved.catalog_entry.key, board: cBoard, dayNumber: 1, hourIndex: 1 }
    );
    const card = buildAdminIdeaStudioMessage({ session, draft });
    await sendTelegramMessage(
      chatId,
      `🎓 <b>Ad-Hoc Course Live: "${cTitle}" (${saved.catalog_entry.key})!</b>\nAlready selected below — create Day 1 classes, One-Liner PDFs &amp; CBTs right now:\n\n${card.text}`,
      { parse_mode: 'HTML', reply_markup: card.replyMarkup }
    );
    return { action: 'tg_addcourse_saved', trackKey: saved.catalog_entry.key };
  }

  // Admin AI Idea / Studio command: `/ai <topic or caption>` or `/adminstudio`
  if (lower.startsWith('/ai ') || lower === '/adminstudio') {
    const { isTelegramAdminChat, setAdminTgDraft, buildAdminIdeaStudioMessage } = require('./tutoAdminReminderService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (adminInfo) {
      const idea = text.replace(/^\/(?:ai|adminstudio)\s*/i, '').trim();
      const { session, draft } = await setAdminTgDraft(
        chatId,
        { kind: 'ai_lesson', title: idea.slice(0, 110) || 'Admin AI Study Plan', caption: idea },
        { adminPhone: adminInfo.phone }
      );
      const card = buildAdminIdeaStudioMessage({ session, draft });
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_adm_idea_captured' };
    }
  }

  // Intercept YouTube share links ONLY from verified Admin Telegram chats (fast-path + AI capture)
  if (text && /https?:\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\//i.test(text)) {
    const {
      isTelegramAdminChat,
      applyAdminTelegramYouTubeLinks,
      setAdminTgDraft,
      buildAdminSlotPromptMessage,
      buildAdminTestoSlotPromptMessage,
      findCoursesMissingNextDayVideos,
      buildMissingVideosTelegramCard,
      buildAdminIdeaStudioMessage,
      extractYouTubeInfo,
    } = require('./tutoAdminReminderService');
    const { fetchUrlMetadataSafe } = require('./testoCbtService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (adminInfo) {
      const ytParsed = extractYouTubeInfo(text, 1);
      const firstYtUrl = ytParsed.singleVideo?.canonicalUrl || '';
      const meta = firstYtUrl ? await fetchUrlMetadataSafe(firstYtUrl).catch(() => ({})) : {};
      const updateRes = await applyAdminTelegramYouTubeLinks({
        chatId,
        adminPhone: adminInfo.phone,
        text,
      });
      await setAdminTgDraft(
        chatId,
        {
          kind: 'youtube',
          url: firstYtUrl,
          title: meta.fetched_title || ytParsed.singleVideo?.title || 'YouTube Lesson Video',
          fetched_title: meta.fetched_title || '',
          fetched_description: meta.fetched_description || '',
          caption: text.replace(firstYtUrl, '').trim(),
        },
        updateRes.session
          ? {
              adminPhone: adminInfo.phone,
              targetApp: updateRes.targetApp || updateRes.session.target_app,
              trackKey: updateRes.session.track_key,
              board: updateRes.session.school_board,
              dayNumber: updateRes.session.day_number,
              hourIndex: updateRes.appliedHours?.[0] || updateRes.session.hour_index,
            }
          : { adminPhone: adminInfo.phone }
      );
      if (updateRes.handled) {
        const prompt = updateRes.targetApp === 'testo'
          ? buildAdminTestoSlotPromptMessage({
              session: updateRes.session,
              trackLabel: updateRes.trackLabel,
              slots: updateRes.slots,
            })
          : buildAdminSlotPromptMessage({
              session: updateRes.session,
              trackLabel: updateRes.trackLabel,
              slots: updateRes.slots,
            });
        const labelApp = updateRes.targetApp === 'testo' ? 'TestO CBT Video' : 'TutO Lesson';
        prompt.replyMarkup.inline_keyboard.unshift([
          { text: '🚀 AI Notes + CBT + PDF from this Video', callback_data: 'admd_pub:all_in_one' },
        ]);
        await sendTelegramMessage(
          chatId,
          `✅ <b>Updated ${labelApp} Hour(s) ${updateRes.appliedHours.join(', ')}!</b>\nSynced immediately to every logged-in <b>${updateRes.trackLabel}</b> learner.\n\n${prompt.text}`,
          { parse_mode: 'HTML', reply_markup: prompt.replyMarkup }
        );
        return { action: updateRes.targetApp === 'testo' ? 'tg_testo_video_saved' : 'tg_adm_video_saved', appliedHours: updateRes.appliedHours };
      }
      if (updateRes.needsCourseSelection) {
        const sess = await require('./tutoAdminReminderService').getAdminTgSession(chatId);
        const ideaCard = buildAdminIdeaStudioMessage({ session: sess || {}, draft: sess?.draft_payload || { kind: 'youtube', url: firstYtUrl } });
        const missing = await findCoursesMissingNextDayVideos();
        if (missing.length > 0) {
          const card = buildMissingVideosTelegramCard(missing);
          await sendTelegramMessage(
            chatId,
            `${ideaCard.text}\n\n<b>Or update a Missing Video course:</b>`,
            { parse_mode: 'HTML', reply_markup: { inline_keyboard: [...ideaCard.replyMarkup.inline_keyboard, ...card.replyMarkup.inline_keyboard.slice(0, 3)] } }
          );
        } else {
          await sendTelegramMessage(chatId, ideaCard.text, { parse_mode: 'HTML', reply_markup: ideaCard.replyMarkup });
        }
        return { action: 'tg_adm_select_course_first' };
      }
    }
  }

  // Intercept ANY Facebook, Instagram, Google Form, PDF, or Social/Web URL shared by verified Admin!
  if (text && /https?:\/\/[^\s<>()]+/i.test(text)) {
    const { isTelegramAdminChat, setAdminTgDraft, buildAdminIdeaStudioMessage } = require('./tutoAdminReminderService');
    const { detectResourceKind, fetchUrlMetadataSafe } = require('./testoCbtService');
    const adminInfo = await isTelegramAdminChat(chatId);
    if (adminInfo) {
      const urlMatch = text.match(/https?:\/\/[^\s<>()]+/i);
      const sharedUrl = urlMatch ? urlMatch[0] : '';
      const caption = text.replace(sharedUrl, '').trim();
      const kind = detectResourceKind(sharedUrl);
      const meta = await fetchUrlMetadataSafe(sharedUrl).catch(() => ({ fetched_title: '', fetched_description: '' }));
      const { session, draft } = await setAdminTgDraft(
        chatId,
        {
          kind,
          url: sharedUrl,
          title: caption.slice(0, 110) || meta.fetched_title || `${kind.toUpperCase()} Shared Study Post`,
          fetched_title: meta.fetched_title || '',
          fetched_description: meta.fetched_description || '',
          caption,
        },
        { adminPhone: adminInfo.phone }
      );
      const card = buildAdminIdeaStudioMessage({ session, draft });
      await sendTelegramMessage(chatId, card.text, { parse_mode: 'HTML', reply_markup: card.replyMarkup });
      return { action: 'tg_adm_media_captured', kind, url: sharedUrl };
    }
  }

  // Natural language study / citizen doubt via SIA AI cascade
  if (text) {
    const existing = await findLinkedPhoneByTelegramChatId(chatId);
    const { askSiaAi } = require('./suproAiHub');
    const aiRes = await askSiaAi(text, {
      phone: existing?.phone || '6381029380',
      pincode: existing?.pincode || undefined,
      active_hub: existing?.active_hub || 'student',
    });
    await sendTelegramMessage(chatId, aiRes?.reply || 'Ask me any Study, Exam, or Tamil Nadu question!', {
      reply_markup: buildStudentMiniAppKeyboard(webAppUrl),
    });
    return { action: 'tg_ai_reply' };
  }

  return { ok: true };
}

/**
 * Helper used by missed-queue / reminder dispatcher to deliver notifications via Telegram (₹0)
 * whenever the user has linked a Telegram chat_id.
 */
async function tryDeliverFreeTelegramAlert(rawPhone, title, body) {
  const { token, webAppUrl } = getTelegramConfig();
  if (!token) return { sent: false, reason: 'telegram_token_missing' };

  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return { sent: false, reason: 'invalid_phone' };

  const variants = getPhoneVariants(clean10);
  const profRes = await pool
    .query(
      `SELECT telegram_chat_id FROM profiles
       WHERE (phone = ANY($1::text[]) OR whatsapp = ANY($1::text[]))
         AND telegram_chat_id IS NOT NULL AND telegram_chat_id != ''
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [variants]
    )
    .catch(() => ({ rows: [] }));

  const chatId = profRes.rows[0]?.telegram_chat_id;
  if (!chatId) return { sent: false, reason: 'telegram_not_linked' };

  const msgText = `🔔 *${title || 'AISOLOGY Update'}*\n\n${body || ''}`;
  const out = await sendTelegramMessage(chatId, msgText, {
    reply_markup: {
      inline_keyboard: [[{ text: '🚀 Open AISOLOGY Fullscreen App', web_app: { url: `${webAppUrl}/?tg_mini=1` } }]],
    },
  });

  return {
    sent: Boolean(out?.ok),
    channel: 'telegram',
    chat_id: chatId,
    message_id: out?.result?.message_id || null,
  };
}

module.exports = {
  getTelegramConfig,
  verifyTelegramInitData,
  callTelegramApi,
  sendTelegramMessage,
  sendTelegramDocumentBuffer,
  sendTelegramQuizPoll,
  syncTelegramMenuButton,
  handleTelegramUpdate,
  tryDeliverFreeTelegramAlert,
  linkTelegramUser,
};
