const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const {
  getTelegramConfig,
  callTelegramApi,
  sendTelegramMessage,
  sendTelegramQuizPoll,
  syncTelegramMenuButton,
  handleTelegramUpdate,
} = require('../services/telegramBotService');
const { fetchTargetedQuizQuestion } = require('../services/autoBotEngine');

// 1. Telegram Bot Status (Safe metadata only)
router.get('/status', async (_req, res) => {
  const cfg = getTelegramConfig();
  res.json({
    configured: Boolean(cfg.token),
    bot_username: cfg.botUsername,
    bot_link: `https://t.me/${cfg.botUsername}`,
    mini_app_url: `${cfg.webAppUrl}/?tg_mini=1`,
    webhook_endpoint: '/api/telegram/webhook',
  });
});

// 2. Register Telegram Webhook URL (Admin / Authenticated)
router.post('/set-webhook', authenticateToken, async (req, res) => {
  const cfg = getTelegramConfig();
  if (!cfg.token) {
    return res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN is not configured on backend.' });
  }
  const baseUrl = String(req.body?.base_url || process.env.PUBLIC_API_BASE || 'https://api.aisology.win').replace(/\/+$/, '');
  const webhookUrl = `${baseUrl}/api/telegram/webhook`;
  const secretToken = process.env.TELEGRAM_WEBHOOK_SECRET || undefined;

  const out = await callTelegramApi('setWebhook', {
    url: webhookUrl,
    ...(secretToken ? { secret_token: secretToken } : {}),
    allowed_updates: ['message', 'callback_query'],
  });
  const menuOut = await syncTelegramMenuButton(cfg.webAppUrl).catch(() => null);
  return res.json({ success: Boolean(out?.ok), webhook_url: webhookUrl, telegram_response: out, menu_response: menuOut });
});

// 3. Telegram Webhook Receiver (Instant <5ms ACK, async processing)
router.post('/webhook', (req, res) => {
  const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (expectedSecret) {
    const provided = req.headers['x-telegram-bot-api-secret-token'];
    if (provided !== expectedSecret) {
      return res.sendStatus(401);
    }
  }

  res.status(200).json({ ok: true });
  setImmediate(() => {
    handleTelegramUpdate(req.body).catch((err) => {
      console.error('[TELEGRAM WEBHOOK ASYNC ERROR]', err.message);
    });
  });
});

// 4. Daily Quiz Channel Publisher (mirrors Next.js /api/telegram/daily-quiz cleanly on OCI)
router.all('/daily-quiz', async (req, res) => {
  const secret = req.query.secret || req.headers['x-cron-secret'];
  const expectedSecret = process.env.CRON_SECRET || process.env.TELEGRAM_CRON_SECRET;
  if (expectedSecret && secret !== expectedSecret) {
    return res.status(401).json({ error: 'Unauthorized: Invalid cron secret' });
  }

  const cfg = getTelegramConfig();
  const chatId = req.query.chat_id || req.body?.chat_id || cfg.defaultChatId;
  if (!cfg.token || !chatId) {
    return res.status(400).json({ error: 'TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID required' });
  }

  const category = String(req.query.category || req.body?.category || 'TNPSC');
  const count = Math.min(Math.max(parseInt(req.query.count || req.body?.count || '5', 10) || 5, 1), 10);

  let sent = 0;
  try {
    await sendTelegramMessage(chatId, `☀️ *AISOLOGY Daily ${category} Quiz Challenge!*`);
    for (let i = 0; i < count; i++) {
      const q = await fetchTargetedQuizQuestion(category);
      if (q) {
        const out = await sendTelegramQuizPoll(chatId, q);
        if (out?.ok) sent += 1;
      }
    }
    return res.json({ success: true, sent, category, chat_id: chatId });
  } catch (err) {
    return res.status(500).json({ error: err.message, sent });
  }
});

module.exports = router;
