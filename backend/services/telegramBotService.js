const axios = require('axios');
const crypto = require('crypto');
const { pool } = require('../db');
const { normalizePhone, getPhoneVariants } = require('./geo');
const { quickSetupUserAndFamily } = require('./familyService');

const SEEN_TG_UPDATES = new Map();
const MAX_SEEN_TG_UPDATES = 10000;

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

async function sendTelegramQuizPoll(chatId, q) {
  if (!chatId || !q) return { ok: false };
  const optsMap = q.options || {};
  const optionKeys = ['A', 'B', 'C', 'D'].filter((k) => optsMap[k]);
  if (optionKeys.length < 2) return { ok: false, error: 'insufficient_options' };
  const options = optionKeys.map((k) => String(optsMap[k]).slice(0, 100));
  const correctIdx = Math.max(0, optionKeys.indexOf(String(q.correct_option || 'A').toUpperCase()));
  const questionText = String(q.question_text_ta || q.question_text || 'SuprO Daily Quiz').slice(0, 295);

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
    if (data === 'tg_pause_today') {
      const linked = await findLinkedPhoneByTelegramChatId(chatId);
      if (linked?.phone) {
        const { updateTelegramAlertSettings } = require('./academicCalendarService');
        await updateTelegramAlertSettings({ phone: linked.phone, pause_today: true }).catch(() => {});
      }
      await sendTelegramMessage(chatId, '🔕 *Study reminders paused for today (IST).* Your class-wise 365×8 alerts will resume automatically tomorrow morning.');
      return { action: 'tg_pause_today' };
    }
    return { action: 'tg_callback_ignored' };
  }

  const msg = update.message;
  if (!msg || !msg.chat?.id) return { ignored: true };

  const chatId = String(msg.chat.id);
  const username = msg.from?.username || '';
  const firstName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim();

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
        `🆓 All your SuprO Student 300×8 reminders, quiz alerts & family updates arrive here on Telegram at *₹0 fee*.` +
        otpNote +
        `\n\n👇 Open the full interactive SuprO Web App right inside Telegram:`,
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
          `🔐 *SuprO First-Time Login OTP*\n\n` +
            `📱 Mobile: *+91 ${activated.phone}*\n` +
            `🔢 *6-Digit OTP:* *${activated.otp}*\n\n` +
            `✅ _Your SuprO Web / Mobile App login screen will unlock automatically, OR enter *${activated.otp}* on screen._\n` +
            `🔑 Next step: Set your *4-Digit PIN* so you can open both Web & Android App directly next time!`,
          { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
        );
        return { action: 'tg_first_time_otp', phone: activated.phone };
      }
    }

    const linkArgMatch = startArg.match(/^link_(\d{10,12})$/i);
    if (linkArgMatch) {
      const linked = await linkTelegramUser({ chatId, username, firstName, rawPhone: linkArgMatch[1] });
      if (linked?.phone) {
        const { updateTelegramAlertSettings } = require('./academicCalendarService');
        await updateTelegramAlertSettings({
          phone: linked.phone,
          tg_alerts_enabled: true,
          tg_hourly_alerts: true,
          tg_daily_alerts: true,
        }).catch(() => {});
      }
      await sendTelegramMessage(
        chatId,
        `✅ *AISOLOGY Class-Wise Alerts Activated!*\n` +
          `📱 Linked Mobile: *+91 ${linked?.phone || linkArgMatch[1]}*\n` +
          `⏰ You will now receive ₹0 hourly slot nudges & nightly catch-up checklists tuned to your Class/Exam 365-Day Plan.\n\n` +
          `Try \`/today\` anytime to check today's unlocked hours!`,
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
      lesson?.reply || `📚 Tap below to open today's *300×8 TutO Lesson* inside the SuprO Mini App:`,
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
      `🌐 *SuprO Mini App & Study Tools*\nTap any button below to launch instantly inside Telegram (₹0 messaging cost):`,
      { reply_markup: buildStudentMiniAppKeyboard(webAppUrl) }
    );
    return { action: 'tg_menu' };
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

  const msgText = `🔔 *${title || 'SuprO Update'}*\n\n${body || ''}`;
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
  sendTelegramQuizPoll,
  syncTelegramMenuButton,
  handleTelegramUpdate,
  tryDeliverFreeTelegramAlert,
  linkTelegramUser,
};
