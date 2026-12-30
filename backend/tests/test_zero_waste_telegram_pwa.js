const assert = require('assert');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const express = require('express');

const dbPath = path.resolve(__dirname, '../db.js');
const waPath = path.resolve(__dirname, '../services/whatsapp.js');

const memProfiles = [
  {
    id: 'prof-tg-1',
    phone: '9876501234',
    whatsapp: '9876501234',
    full_name: 'Karthik Student',
    telegram_chat_id: '777888999',
    active_hub: 'student',
    pincode: '625001',
    last_whatsapp_inbound_at: new Date(Date.now() - 36 * 3600 * 1000).toISOString(),
  },
];
const webPushSubs = [];
const telegramCalls = [];

const fakePool = {
  async query(sql, params = []) {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM profiles WHERE telegram_chat_id = \$1/i.test(q)) {
      return { rows: memProfiles.filter((p) => p.telegram_chat_id === String(params[0])) };
    }
    if (/SELECT telegram_chat_id FROM profiles/i.test(q)) {
      const variants = params[0] || [];
      return {
        rows: memProfiles.filter((p) => variants.includes(p.phone) || variants.includes(p.whatsapp)),
      };
    }
    if (/SELECT .* FROM profiles/i.test(q)) {
      const variants = Array.isArray(params[0]) ? params[0] : [params[0]];
      return {
        rows: memProfiles.filter((p) => variants.includes(p.phone) || variants.includes(p.whatsapp)),
      };
    }
    if (/INSERT INTO web_push_subscriptions/i.test(q)) {
      webPushSubs.push({ phone: params[0], endpoint: params[1] });
      return { rows: [{ endpoint: params[1] }] };
    }
    if (/SELECT COUNT\(\*\)::int AS cnt FROM web_push_subscriptions/i.test(q)) {
      return { rows: [{ cnt: webPushSubs.filter((s) => s.phone === params[0]).length }] };
    }
    if (/INSERT INTO profiles/i.test(q)) {
      const row = {
        id: params[0],
        full_name: params[1],
        telegram_chat_id: params[2],
        telegram_username: params[3],
      };
      memProfiles.push(row);
      return { rows: [row] };
    }
    return { rows: [], rowCount: 0 };
  },
};

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: { pool: fakePool, initDB: async () => {} },
};

require.cache[waPath] = {
  id: waPath,
  filename: waPath,
  loaded: true,
  exports: {
    upload: { single: () => (_req, _res, next) => next() },
    sendWhatsAppMessage: async () => ({ success: true, messageId: 'wamid-1' }),
    sendInteractiveButtons: async () => ({ success: true, messageId: 'wamid-2' }),
    sendInteractiveList: async () => ({ success: true }),
    sendCtaUrlButton: async () => ({ success: true }),
    downloadMetaMedia: async () => null,
  },
};

process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_TELEGRAM_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'AishleeQuizBot';

const tgSvc = require('../services/telegramBotService');
// Stub Telegram HTTP calls deterministically
const axios = require('axios');
axios.post = async (url, payload) => {
  if (url.includes('api.telegram.org')) {
    telegramCalls.push({ url, payload });
    return { data: { ok: true, result: { message_id: telegramCalls.length } } };
  }
  throw new Error('Unexpected external POST: ' + url);
};

const authRouter = require('../routes/auth');
const telegramRouter = require('../routes/telegram');
const queueSvc = require('../services/waMissedQueueService');

function buildSignedInitData(tgUserObj, botToken) {
  const authDate = String(Math.floor(Date.now() / 1000));
  const userStr = JSON.stringify(tgUserObj);
  const pairs = [`auth_date=${authDate}`, `user=${userStr}`].sort();
  const dataCheckString = pairs.join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');
  return `auth_date=${authDate}&user=${encodeURIComponent(userStr)}&hash=${hash}`;
}

async function runTests() {
  console.log('1. Testing Telegram Mini App initData HMAC-SHA256 verification...');
  const validInit = buildSignedInitData({ id: 777888999, first_name: 'Karthik', username: 'karthik_tn' }, process.env.TELEGRAM_BOT_TOKEN);
  const verified = tgSvc.verifyTelegramInitData(validInit);
  assert.strictEqual(verified.valid, true);
  assert.strictEqual(verified.user.id, 777888999);

  const tampered = tgSvc.verifyTelegramInitData(validInit + 'x');
  assert.strictEqual(tampered.valid, false);

  console.log('2. Testing free Telegram alert routing over expired WhatsApp window (₹0 Meta cost)...');
  const alertRes = await queueSvc.enqueueOrSendWhatsApp({
    phone: '9876501234',
    category: 'TUITION',
    title: 'Day 12 Lesson Ready',
    body: 'Complete your 365x8 module in AISOLOGY Mini App!',
  });
  assert.strictEqual(alertRes.action, 'SENT_FREE_TELEGRAM');
  assert.strictEqual(alertRes.channel, 'telegram');
  assert.strictEqual(alertRes.sent, true);
  assert.strictEqual(telegramCalls.length, 1);

  console.log('3. Testing Express /api/telegram webhook, Mini App auth & Web Push endpoints...');
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/telegram', telegramRouter);

  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const stRes = await fetch(`${base}/api/telegram/status`);
    assert.strictEqual(stRes.status, 200);
    const stJson = await stRes.json();
    assert.strictEqual(stJson.configured, true);
    assert.strictEqual(stJson.bot_username, 'AishleeQuizBot');

    // Test Telegram /quiz webhook immediate ACK + poll dispatch
    const preCalls = telegramCalls.length;
    const whRes = await fetch(`${base}/api/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        update_id: 9001,
        message: { chat: { id: 777888999 }, from: { id: 777888999, first_name: 'Karthik' }, text: '/quiz' },
      }),
    });
    assert.strictEqual(whRes.status, 200);
    await new Promise((r) => setTimeout(r, 80));
    assert(telegramCalls.length > preCalls, 'Telegram /quiz must dispatch native Quiz Poll');
    assert(telegramCalls[telegramCalls.length - 1].url.endsWith('/sendPoll'));

    // Test Mini App auth for unknown student (creates tg_ profile & returns JWT)
    const newStudentInit = buildSignedInitData({ id: 555444333, first_name: 'Anitha', username: 'anitha_neet' }, process.env.TELEGRAM_BOT_TOKEN);
    const miniRes = await fetch(`${base}/api/auth/telegram/miniapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData: newStudentInit }),
    });
    assert.strictEqual(miniRes.status, 200);
    const miniJson = await miniRes.json();
    assert.strictEqual(miniJson.authenticated, true);
    assert.strictEqual(miniJson.user.id, 'tg_555444333');
    assert(miniJson.token);

    // Test Web Push subscription endpoint
    const pushRes = await fetch(`${base}/api/auth/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876501234',
        subscription: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/test-sub-1',
          keys: { p256dh: 'test-p256dh', auth: 'test-auth' },
        },
      }),
    });
    assert.strictEqual(pushRes.status, 200);
    const pushStatus = await fetch(`${base}/api/auth/push/status?phone=9876501234`);
    const pushStatusJson = await pushStatus.json();
    assert.strictEqual(pushStatusJson.subscribed_devices, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('ALL ZERO-WASTE TELEGRAM + MINI APP + PWA PUSH TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
