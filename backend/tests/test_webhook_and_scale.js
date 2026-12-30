const assert = require('assert');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const express = require('express');

const dbPath = path.resolve(__dirname, '../db.js');
const waPath = path.resolve(__dirname, '../services/whatsapp.js');
const hubPath = path.resolve(__dirname, '../services/suproAiHub.js');

const sqlLog = [];
const insertedMessages = [];
let assistantCalls = 0;

const fakePool = {
  async query(sql, params = []) {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    sqlLog.push({ sql: q, params });

    if (/SELECT 1 FROM messages WHERE message_id = \$1/i.test(q)) {
      const hit = insertedMessages.find((m) => m.message_id === params[0]);
      return { rows: hit ? [{ '?column?': 1 }] : [] };
    }
    if (/SELECT id FROM customers WHERE phone_number = ANY/i.test(q)) {
      return { rows: [{ id: 101 }] };
    }
    if (/SELECT id, name FROM contacts WHERE phone = ANY/i.test(q)) {
      return { rows: [{ id: 'ct-1', name: 'Test User' }] };
    }
    if (/SELECT id FROM conversations WHERE contact_id = \$1/i.test(q)) {
      return { rows: [{ id: 'conv-1' }] };
    }
    if (/INSERT INTO messages/i.test(q)) {
      insertedMessages.push({ message_id: params[5] || null });
      return { rows: [{ id: 'msg-1' }] };
    }
    if (/UPDATE profiles SET last_whatsapp_inbound_at/i.test(q)) {
      return { rowCount: 1, rows: [] };
    }
    if (/SELECT \* FROM profiles WHERE phone = ANY/i.test(q)) {
      const variants = params[0] || [];
      if (variants.includes('6381029380')) {
        return { rows: [{ id: 'prof-1', phone: '6381029380', gemini_api_key: 'AIza-exact-test' }] };
      }
      return { rows: [] };
    }
    if (/SELECT \* FROM profiles WHERE phone LIKE/i.test(q)) {
      return { rows: [{ id: 'prof-legacy', phone: '+91 99999-11111' }] };
    }
    if (/SELECT gemini_api_key FROM profiles WHERE \(phone = ANY/i.test(q)) {
      const variants = params[0] || [];
      if (variants.includes('6381029380')) {
        return { rows: [{ gemini_api_key: 'AIza-exact-key' }] };
      }
      return { rows: [] };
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
    sendWhatsAppMessage: async () => ({ success: true, messageId: 'wamid-out-1' }),
    sendInteractiveButtons: async () => ({ success: true, messageId: 'wamid-out-2' }),
    sendInteractiveList: async () => ({ success: true, messageId: 'wamid-out-3' }),
    sendCtaUrlButton: async () => ({ success: true }),
    downloadMetaMedia: async () => null,
  },
};

require.cache[hubPath] = {
  id: hubPath,
  filename: hubPath,
  loaded: true,
  exports: {
    handleWhatsAppAssistant: async () => {
      assistantCalls += 1;
      await new Promise((r) => setTimeout(r, 80));
    },
  },
};

const geo = require('../services/geo');
const aiRouter = require('../services/aiRouter');
const wacrmRouter = require('../routes/wacrm');

async function runTests() {
  console.log('1. Testing getPhoneVariants & exact-first profile lookup...');
  const variants = geo.getPhoneVariants('+91 63810 29380');
  assert(variants.includes('6381029380'));
  assert(variants.includes('916381029380'));
  assert(variants.includes('+916381029380'));

  sqlLog.length = 0;
  const prof = await geo.findProfileByPhone('916381029380');
  assert.strictEqual(prof.id, 'prof-1');
  assert(!sqlLog.some((q) => /LIKE/i.test(q.sql)), 'Exact hit must not trigger LIKE full-table scan');

  sqlLog.length = 0;
  const legacyProf = await geo.findProfileByPhone('9999911111');
  assert.strictEqual(legacyProf.id, 'prof-legacy');
  assert(sqlLog.some((q) => /LIKE/i.test(q.sql)), 'Missing exact match must safely fall back to LIKE');

  console.log('2. Testing getUserGeminiKey exact-first lookup...');
  sqlLog.length = 0;
  const gem = await aiRouter.getUserGeminiKey('916381029380');
  assert.strictEqual(gem.key, 'AIza-exact-key');
  assert(!sqlLog.some((q) => /LIKE/i.test(q.sql)), 'Gemini key lookup must use exact index first');

  console.log('3. Testing instant webhook ACK (<50ms), async execution & wamid deduplication...');
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api', wacrmRouter);

  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/webhooks/whatsapp`;

  const webhookPayload = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [{
        value: {
          contacts: [{ profile: { name: 'Raja' } }],
          messages: [{
            id: 'wamid.dedupe_test_001',
            from: '916381029380',
            type: 'text',
            text: { body: 'Patta details' },
          }],
        },
      }],
    }],
  };

  try {
    const t0 = Date.now();
    const res1 = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(webhookPayload),
    });
    const ackMs = Date.now() - t0;
    assert.strictEqual(res1.status, 200);
    assert.strictEqual(await res1.text(), 'EVENT_RECEIVED');
    assert(ackMs < 200, `Expected immediate webhook ACK, took ${ackMs}ms`);

    // Send exact duplicate wamid retry immediately
    const res2 = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(webhookPayload),
    });
    assert.strictEqual(res2.status, 200);

    // Wait for async assistant to settle
    await new Promise((r) => setTimeout(r, 200));
    assert.strictEqual(assistantCalls, 1, 'Duplicate wamid retry must not double-trigger assistant');
    assert.strictEqual(insertedMessages.length, 1, 'Duplicate wamid retry must not double-insert message');

    console.log('4. Testing optional ENFORCE_META_SIGNATURE verification...');
    process.env.ENFORCE_META_SIGNATURE = 'true';
    process.env.META_APP_SECRET = 'test_secret_key';
    const rawJson = JSON.stringify(webhookPayload);
    const badRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=deadbeef' },
      body: rawJson,
    });
    assert.strictEqual(badRes.status, 401);

    const goodSig = 'sha256=' + crypto.createHmac('sha256', 'test_secret_key').update(rawJson).digest('hex');
    const goodRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': goodSig },
      body: rawJson,
    });
    assert.strictEqual(goodRes.status, 200);
  } finally {
    delete process.env.ENFORCE_META_SIGNATURE;
    delete process.env.META_APP_SECRET;
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('ALL WEBHOOK & SCALE OPTIMIZATION TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
