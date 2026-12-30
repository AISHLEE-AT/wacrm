const assert = require('assert');
const http = require('http');
const app = require('../app');
const { OFFICIAL_EMAILS, ADMIN_EMAILS } = require('../config/emails');
const { sendTransactionalEmail } = require('../services/cloudflareEmail');

async function run() {
  console.log('🧪 Running Official Email & Brand Config Verification...');

  // 1. Validate official @aisology.win email taxonomy
  const requiredKeys = ['hello', 'support', 'admin', 'privacy', 'legal', 'partners', 'grievance', 'security', 'info', 'noreply'];
  for (const key of requiredKeys) {
    assert(OFFICIAL_EMAILS[key], `Missing official email key: ${key}`);
    assert(OFFICIAL_EMAILS[key].endsWith('@aisology.win'), `${key} must use @aisology.win`);
  }
  assert(ADMIN_EMAILS.includes('admin@aisology.win'), 'ADMIN_EMAILS must include admin@aisology.win');
  assert(ADMIN_EMAILS.includes('aishleetechnology@gmail.com'), 'ADMIN_EMAILS must retain Gmail fallback');

  // 2. Validate transactional email sender guard when token missing
  const prevId = process.env.CF_ACCOUNT_ID;
  const prevTok = process.env.CF_EMAIL_API_TOKEN;
  const prevCfTok = process.env.CF_API_TOKEN;
  delete process.env.CF_ACCOUNT_ID;
  delete process.env.CF_EMAIL_API_TOKEN;
  delete process.env.CF_API_TOKEN;
  const unconfigured = await sendTransactionalEmail({
    to: OFFICIAL_EMAILS.support,
    subject: 'Test',
    text: 'Test body',
  });
  assert.strictEqual(unconfigured.sent, false);
  assert.strictEqual(unconfigured.configured, false);
  if (prevId) process.env.CF_ACCOUNT_ID = prevId;
  if (prevTok) process.env.CF_EMAIL_API_TOKEN = prevTok;
  if (prevCfTok) process.env.CF_API_TOKEN = prevCfTok;

  // 3. Validate /api/health and /api/config/official routes
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.strictEqual(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.strictEqual(healthJson.domain, 'aisology.win');
    assert.strictEqual(healthJson.contact.support, 'support@aisology.win');

    const cfgRes = await fetch(`http://127.0.0.1:${port}/api/config/official`);
    assert.strictEqual(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.strictEqual(cfgJson.emails.grievance, 'grievance@aisology.win');
    assert.strictEqual(cfgJson.emails.privacy, 'privacy@aisology.win');
    assert.strictEqual(cfgJson.emails.legal, 'legal@aisology.win');
    console.log('✅ All Official Email & Endpoint assertions passed!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((err) => {
  console.error('❌ Official Email test failed:', err);
  process.exit(1);
});
