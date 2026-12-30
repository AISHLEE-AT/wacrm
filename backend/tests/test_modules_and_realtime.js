const assert = require('assert');
const http = require('http');
const { pool } = require('../db');

// Stub DB queries cleanly for offline deterministic unit/integration testing
const seededJobs = [
  { id: 'job_tnpsc_g4', title: 'TNPSC Group 4', org: 'TNPSC', location: 'TN', category: 'TN Govt', badge_color: '#10B981', vacancies: '6,244', deadline: 'Live', qualification: '10th', apply_url: 'https://www.tnpsc.gov.in' },
];
const seededTours = [
  { id: 'tour_girivalam', segment: 'temple', title: 'Thiruvannamalai Girivalam', tamil_title: 'திருவண்ணாமலை', duration: '1N/2D', price_label: '₹3,800', price_inr: 3800, inclusions: 'Cab', description: 'Girivalam', tag: 'POPULAR', icon_name: 'sun' },
];
const seededChannels = [
  { id: 'tvo_aishlee_official', segment: 'news', title: 'Aisology Masterclasses', tamil_title: 'ஐசாலஜி', category: 'Official Channel', description: 'Live', video_url: 'https://www.youtube.com/@aishleetechnology', is_live: true, viewers_label: 'Live', icon_name: 'radio' },
];

pool.query = async (sql, params = []) => {
  const q = String(sql).trim();
  if (q.startsWith('CREATE TABLE')) return { rows: [] };
  if (q.includes('COUNT(*)::int AS c FROM')) return { rows: [{ c: 1 }] };
  if (q.includes('FROM career_jobs')) return { rows: seededJobs };
  if (q.includes('FROM touro_packages')) return { rows: seededTours };
  if (q.includes('INSERT INTO touro_bookings')) {
    return { rows: [{ booking_ref: params[0], package_id: params[1], package_title: params[2], user_phone: params[3], user_name: params[4], amount_label: params[7], status: 'requested' }] };
  }
  if (q.includes('FROM tvo_channels')) return { rows: seededChannels };
  if (q.includes('FROM profiles')) return { rows: [{ full_name: 'Test User', upi_id: 'test@upi' }] };
  if (q.includes('FROM supro_360_ledger')) {
    return {
      rows: [
        { id: 1, entry_type: 'income', category: 'salary', title: 'Allowance', amount: 5000, payment_mode: 'UPI', created_at: '2026-12-29T00:00:00Z' },
        { id: 2, entry_type: 'expense', category: 'ride', title: 'Auto Ride', amount: 150, payment_mode: 'UPI', created_at: '2026-12-29T01:00:00Z' },
      ],
    };
  }
  if (q.includes('FROM supro_shop_orders')) return { rows: [] };
  if (q.includes('FROM moneyo_requests')) return { rows: [] };
  if (q.includes('INSERT INTO moneyo_requests')) {
    return { rows: [{ request_ref: params[0], user_phone: params[1], request_type: params[3], title: params[4], amount_inr: params[5], status: 'submitted' }] };
  }
  return { rows: [] };
};

const app = require('../app');
const { publishEvent } = require('../services/realtimeHub');

async function run() {
  console.log('🧪 Running Modules & SSE Realtime Tests...');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Live MoneyO summary
    const mRes = await fetch(`${base}/api/moneyo/summary?phone=9123596988`);
    assert.strictEqual(mRes.status, 200);
    const mJson = await mRes.json();
    assert.strictEqual(mJson.wallet_balance, 4850);
    assert.strictEqual(mJson.transactions.length, 2);
    assert.strictEqual(mJson.user_upi, 'test@upi');

    // 2. Career Jobs, TourO Packages, TvO Channels
    const cRes = await (await fetch(`${base}/api/career/jobs`)).json();
    assert.strictEqual(cRes.jobs[0].id, 'job_tnpsc_g4');

    const tRes = await (await fetch(`${base}/api/touro/packages`)).json();
    assert.strictEqual(tRes.packages[0].id, 'tour_girivalam');

    const tvRes = await (await fetch(`${base}/api/tvo/channels`)).json();
    assert.strictEqual(tvRes.channels[0].id, 'tvo_aishlee_official');

    const pRes = await (await fetch(`${base}/api/system/parity`)).json();
    assert.strictEqual(pRes.status, 'success');
    assert(pRes.module_count >= 8);
    assert.strictEqual(pRes.official_emails.support, 'support@aisology.win');

    // 3. Bookings & MoneyO requests
    const bk = await (await fetch(`${base}/api/touro/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ package_id: 'tour_girivalam', package_title: 'Girivalam', phone: '9123596988', user_name: 'Aishu', amount_label: '₹3,800' }),
    })).json();
    assert.strictEqual(bk.status, 'success');
    assert(bk.booking.booking_ref.startsWith('TOUR-'));

    // 4. Real-Time SSE stream + publishEvent
    const ac = new AbortController();
    const sseRes = await fetch(`${base}/api/events/stream?channels=rides`, { signal: ac.signal });
    assert.strictEqual(sseRes.status, 200);
    assert(sseRes.headers.get('content-type').includes('text/event-stream'));

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let collected = '';

    // Read initial connected frame
    const firstChunk = await reader.read();
    collected += decoder.decode(firstChunk.value || new Uint8Array());
    assert(collected.includes('event: connected'));

    // Publish event and verify delivery
    const delivered = publishEvent(['rides'], 'ride:created', { id: 'ride-99', status: 'pending' });
    assert.strictEqual(delivered, 1);

    const secondChunk = await reader.read();
    collected += decoder.decode(secondChunk.value || new Uint8Array());
    assert(collected.includes('event: ride:created'));
    assert(collected.includes('ride-99'));
    ac.abort();

    console.log('✅ Modules & SSE Realtime Tests Passed!');
  } finally {
    await new Promise((r) => server.close(r));
  }
}

run().catch((err) => {
  console.error('❌ Modules & Realtime Test Failed:', err);
  process.exit(1);
});
