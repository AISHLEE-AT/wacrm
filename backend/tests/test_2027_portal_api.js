const assert = require('node:assert');
const { createGuestAiQuota } = require('../middleware/guestAiQuota');

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(k, v) {
      headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function testGuestAiQuota() {
  const mw = createGuestAiQuota({ windowMs: 60000, max: 2 });

  // 1st unauthenticated guest call passes
  const res1 = createMockRes();
  let next1 = false;
  mw({ headers: {}, ip: '10.0.0.5' }, res1, () => {
    next1 = true;
  });
  assert.strictEqual(next1, true, 'First guest call should pass');
  assert.strictEqual(res1.headers['X-Supro-Guest-Remaining'], '1');

  // 2nd unauthenticated guest call passes
  const res2 = createMockRes();
  let next2 = false;
  mw({ headers: {}, ip: '10.0.0.5' }, res2, () => {
    next2 = true;
  });
  assert.strictEqual(next2, true, 'Second guest call should pass');
  assert.strictEqual(res2.headers['X-Supro-Guest-Remaining'], '0');

  // 3rd unauthenticated guest call returns 429 unlock prompt
  const res3 = createMockRes();
  let next3 = false;
  mw({ headers: {}, ip: '10.0.0.5' }, res3, () => {
    next3 = true;
  });
  assert.strictEqual(next3, false, 'Third guest call should be rate limited');
  assert.strictEqual(res3.statusCode, 429);
  assert.strictEqual(res3.body.needs_unlock, true);
  assert.ok(res3.body.wa_link.includes('wa.me/916381029380'));

  // Authenticated Bearer user from same IP bypasses guest limit cleanly
  const resAuth = createMockRes();
  let nextAuth = false;
  mw(
    { headers: { authorization: 'Bearer valid_jwt_token_123456' }, ip: '10.0.0.5' },
    resAuth,
    () => {
      nextAuth = true;
    }
  );
  assert.strictEqual(nextAuth, true, 'Authenticated Bearer token must bypass guest limit');

  // Distinct X-Forwarded-For IP gets its own independent guest budget
  const resOtherIp = createMockRes();
  let nextOther = false;
  mw({ headers: { 'x-forwarded-for': '203.0.113.42, 172.70.1.1' }, ip: '127.0.0.1' }, resOtherIp, () => {
    nextOther = true;
  });
  assert.strictEqual(nextOther, true, 'Distinct XFF guest IP should have independent quota');

  console.log('✅ Guest AI Quota Middleware assertions passed!');
}

function testOnboardingAndTelegramRules() {
  const { ONBOARDING_SCHEMA, buildNextStepsForRole } = require('../services/onboardingFlowService');
  const waAuthService = require('../services/waAuthService');

  assert.strictEqual(ONBOARDING_SCHEMA.version, '2027.1');
  const roleIds = ONBOARDING_SCHEMA.roles.map((r) => r.id);
  for (const requiredRole of ['student', 'parent', 'educator', 'counselor']) {
    assert.ok(roleIds.includes(requiredRole), `Schema must include role: ${requiredRole}`);
  }

  // Student role must have exam_goal chips + academic_class dropdown
  const studentRole = ONBOARDING_SCHEMA.roles.find((r) => r.id === 'student');
  assert.ok(studentRole.chip_groups.some((g) => g.key === 'exam_goal' && g.options.length >= 3));
  assert.ok(studentRole.dropdown && studentRole.dropdown.key === 'academic_class' && studentRole.dropdown.options.length >= 4);

  // Parent & Counselor roles must expose focused education/admissions options
  const counselorRole = ONBOARDING_SCHEMA.roles.find((r) => r.id === 'counselor');
  assert.ok(counselorRole.chip_groups.some((g) => g.key === 'counseling_track'));

  // Next steps must adapt per role and embed pincode/district context
  const studentNext = buildNextStepsForRole('student', { exam_goal: 'neet_jee' }, { district: 'Salem', pincode: '636001' });
  assert.strictEqual(studentNext.length, 3);
  assert.ok(studentNext[0].desc_en.includes('636001'), 'Student next step should carry district/pincode');
  assert.ok(studentNext.some((s) => s.flutter_route === '/testo'), 'Student next steps should link TestO');

  const parentNext = buildNextStepsForRole('parent', { child_stage: 'teen_11_17' }, { district: 'Thanjavur', pincode: '613001' });
  assert.strictEqual(parentNext.length, 3);
  assert.ok(parentNext.some((s) => s.flutter_route === '/admissions'), 'Parent next steps should link Admissions');

  const educatorNext = buildNextStepsForRole('educator', { teaching_subject: 'Physics' }, { district: 'Erode', pincode: '638001' });
  assert.strictEqual(educatorNext.length, 3);
  assert.ok(educatorNext.some((s) => s.web_url === '/admin/tuto'), 'Educator next steps should link TutO Admin Studio');

  const counselorNext = buildNextStepsForRole('counselor', {}, { district: 'Madurai', pincode: '625001' });
  assert.strictEqual(counselorNext.length, 3);
  assert.ok(counselorNext.some((s) => s.flutter_route === '/admissions'), 'Counselor next steps should link Admissions Desk');

  assert.strictEqual(typeof waAuthService.initTelegramFirstTimeOtp, 'function');
  assert.strictEqual(typeof waAuthService.activateTelegramFirstTimeOtp, 'function');
  assert.strictEqual(typeof waAuthService.buildAuthenticatedSessionPayload, 'function');

  console.log('✅ Onboarding Schema & Role Next-Steps assertions passed!');
}

async function testTelegramFirstTimeOnlyGuard() {
  const { pool } = require('../db');
  const waAuthService = require('../services/waAuthService');
  const origQuery = pool.query;
  try {
    pool.query = async () => ({
      rows: [{ id: 99, phone: '9876543210', pin_hash: 'already_set_sha256_hash' }],
    });
    let blockedErr = null;
    try {
      await waAuthService.initTelegramFirstTimeOtp({ phone: '9876543210' });
    } catch (e) {
      blockedErr = e;
    }
    assert.ok(blockedErr, 'User with PIN must be blocked from Telegram OTP fallback');
    assert.strictEqual(blockedErr.code, 'PIN_ALREADY_SET');
    assert.strictEqual(blockedErr.status, 403);
    console.log('✅ Telegram First-Time-Only PIN Guard assertions passed!');
  } finally {
    pool.query = origQuery;
  }
}

async function testOneTapZeroInputWhatsApp() {
  const { pool } = require('../db');
  const waAuthService = require('../services/waAuthService');
  const origQuery = pool.query;
  const inserted = [];
  try {
    pool.query = async (sql, params) => {
      if (String(sql).includes('INSERT INTO magic_login_tokens')) {
        inserted.push({ token: params[0], phone: params[1], otp_code: params[2] });
      }
      if (String(sql).includes('FROM magic_login_tokens WHERE token = $1')) {
        const hit = inserted[0];
        return {
          rows: hit ? [{ token: hit.token, phone: hit.phone, otp_code: hit.otp_code, status: 'PENDING', expires_at: new Date(Date.now() + 600000).toISOString() }] : [],
        };
      }
      return { rows: [] };
    };
    const init = await waAuthService.initWhatsAppLogin({ phone: '', source: 'flutter' });
    assert.strictEqual(init.zero_input, true);
    assert.ok(/^WIN[A-F0-9]{6}$/.test(init.login_code), 'Must return WINxxxxxx 1-tap code');
    assert.ok(init.token.startsWith('aisology_'), 'Must return aisology_ token');
    assert.ok(init.wa_deep_link.includes(init.login_code), 'Deep link must pre-fill login_code');
    const st = await waAuthService.checkWhatsAppLoginStatus({ token: init.token });
    assert.strictEqual(st.authenticated, false);
    assert.strictEqual(st.status, 'PENDING');
    console.log('✅ Zero-Input 1-Tap WhatsApp Login assertions passed!');
  } finally {
    pool.query = origQuery;
  }
}

async function testGeoAndPinSecurityEndpoints() {
  const { resolvePincode } = require('../services/geo');
  const geo = await resolvePincode('606703');
  assert.ok(geo && geo.pincode === '606703', 'Pincode 606703 should resolve');
  assert.ok(geo.district, 'Resolved geo must include district');
  assert.ok(geo.full_address && geo.full_address.includes('606703'), 'Resolved geo must include full_address');

  const http = require('http');
  const app = require('../app');
  const { pool } = require('../db');
  const origQuery = pool.query;
  const origAllowTest = process.env.ALLOW_TEST_OTP;
  process.env.ALLOW_TEST_OTP = 'true';

  const otps = new Map();
  let lockState = true;
  let storedPinHash = null;

  pool.query = async (sql, params) => {
    const q = String(sql);
    if (q.includes('INSERT INTO whatsapp_otps')) {
      otps.set(String(params[0]), params[1]);
      return { rows: [] };
    }
    if (q.includes('SELECT otp FROM whatsapp_otps')) {
      const code = otps.get(String(params[0])) || otps.get(String(params[1]));
      return { rows: code ? [{ otp: code }] : [] };
    }
    if (q.includes('SELECT * FROM profiles')) {
      return {
        rows: [{
          id: 'user_9876543210',
          phone: '9876543210',
          whatsapp: '9876543210',
          username: '9876543210',
          pin_hash: storedPinHash,
          pin_lock_enabled: lockState,
        }],
      };
    }
    if (q.includes('UPDATE profiles SET pin_lock_enabled = $2')) {
      lockState = Boolean(params[1]);
      return { rowCount: 1, rows: [] };
    }
    if (q.includes('UPDATE profiles SET pin_hash = $1')) {
      storedPinHash = params[0];
      lockState = Boolean(params[2]);
      return { rowCount: 1, rows: [] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const pinGeo = await fetch(`http://127.0.0.1:${port}/api/geo/pincode/606703`).then((r) => r.json());
    assert.strictEqual(pinGeo.status, 'success');
    assert.ok(pinGeo.geo.full_address, '/api/geo/pincode/:pincode must return full_address');

    const lockRes = await fetch(`http://127.0.0.1:${port}/api/auth/pin/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', pin_lock_enabled: false }),
    }).then((r) => r.json());
    assert.strictEqual(lockRes.success, true);
    assert.strictEqual(lockRes.pin_lock_enabled, false);

    const otpReq = await fetch(`http://127.0.0.1:${port}/api/auth/pin/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210' }),
    }).then((r) => r.json());
    assert.strictEqual(otpReq.success, true);
    assert.ok(otpReq._test_otp && otpReq._test_otp.length === 6);

    const otpVer = await fetch(`http://127.0.0.1:${port}/api/auth/pin/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', otp: otpReq._test_otp }),
    }).then((r) => r.json());
    assert.strictEqual(otpVer.verified, true);
    assert.ok(otpVer.security_ticket, 'Verify must issue security_ticket');

    const otpUpd = await fetch(`http://127.0.0.1:${port}/api/auth/pin/otp/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        security_ticket: otpVer.security_ticket,
        new_pin: '4321',
        confirm_pin: '4321',
        pin_lock_enabled: true,
      }),
    }).then((r) => r.json());
    assert.strictEqual(otpUpd.success, true);
    assert.strictEqual(otpUpd.pin_lock_enabled, true);
    assert.ok(storedPinHash, 'PIN hash must be stored');
    console.log('✅ Geo Full Address, PIN Lock Toggle & WhatsApp OTP PIN Edit assertions passed!');
  } finally {
    pool.query = origQuery;
    if (origAllowTest === undefined) delete process.env.ALLOW_TEST_OTP;
    else process.env.ALLOW_TEST_OTP = origAllowTest;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testGeminiOnboardingAndBilingualGuide() {
  const { ONBOARDING_SCHEMA } = require('../services/onboardingFlowService');
  const { GEMINI_KEY_ACCESS_URL, GEMINI_SETUP_GUIDE, askAiCascade } = require('../services/aiRouter');

  assert.strictEqual(ONBOARDING_SCHEMA.gemini_guide.url, 'https://aistudio.google.com/apikey');
  assert.ok(Array.isArray(ONBOARDING_SCHEMA.gemini_guide.steps_en) && ONBOARDING_SCHEMA.gemini_guide.steps_en.length >= 3);
  assert.ok(Array.isArray(ONBOARDING_SCHEMA.gemini_guide.steps_ta) && ONBOARDING_SCHEMA.gemini_guide.steps_ta.length >= 3);
  assert.ok(/[\u0B80-\u0BFF]/.test(ONBOARDING_SCHEMA.gemini_guide.steps_ta.join(' ')), 'Onboarding guide must contain Tamil instructions');

  assert.strictEqual(GEMINI_SETUP_GUIDE.url, GEMINI_KEY_ACCESS_URL);
  assert.ok(Array.isArray(GEMINI_SETUP_GUIDE.steps_en) && GEMINI_SETUP_GUIDE.steps_en.length >= 3);
  assert.ok(/[\u0B80-\u0BFF]/.test(GEMINI_SETUP_GUIDE.steps_ta.join(' ')), 'AI guide must contain Tamil instructions');

  const prevGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const out = await askAiCascade({
      prompt: 'Explain form',
      docBase64: Buffer.from('%PDF-1.4 test').toString('base64'),
      docMimeType: 'application/pdf',
      userGeminiKey: '',
    });
    assert.strictEqual(out.needs_gemini_key, true);
    assert.ok(out.reply.includes('https://aistudio.google.com/apikey'), 'Prompt must include Gemini Studio URL');
    assert.ok(out.reply.includes('English Steps') && /[\u0B80-\u0BFF]/.test(out.reply), 'Prompt must include both English and Tamil methods');
    assert.ok(out.gemini_setup_guide && out.gemini_setup_guide.url === GEMINI_KEY_ACCESS_URL);
  } finally {
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
  }
  console.log('✅ Gemini onboarding schema & bilingual EN/TA AI prompt assertions passed!');
}

function testCanonicalRoleResolutionAndWorkflowSync() {
  const { resolveCanonicalRoleId, buildNextStepsForRole } = require('../services/onboardingFlowService');
  const counselRole = resolveCanonicalRoleId({
    onboardingAnswers: { role_id: 'counselor' },
    activeHub: 'counselor',
    mainCategory: 'Counselor',
    role: 'counselor',
  });
  assert.strictEqual(counselRole, 'counselor');
  const counselSteps = buildNextStepsForRole(counselRole, { counseling_track: 'tnea_eng' }, { district: 'Tiruvannamalai', pincode: '606703' });
  assert.strictEqual(counselSteps[0].id, 'admissions_desk');

  const eduRole = resolveCanonicalRoleId({
    onboardingAnswers: { role_id: 'educator' },
    activeHub: 'educator',
    mainCategory: 'Teacher',
    role: 'educator',
  });
  assert.strictEqual(eduRole, 'educator');
  const eduSteps = buildNextStepsForRole(eduRole, { teaching_subject: 'Maths' }, { district: 'Tiruvannamalai', pincode: '606703' });
  assert.strictEqual(eduSteps[0].id, 'teach_hub');
  console.log('✅ Canonical role & workflow synchronization assertions passed!');
}

async function testEducationOsEndpointsAndMastery() {
  const {
    getDefaultSubjectsForTrack,
    mapOnboardingSelectionsToTrack,
  } = require('../services/educationDashboardService');
  assert.deepStrictEqual(getDefaultSubjectsForTrack('neet'), ['Biology', 'Physics', 'Chemistry']);
  assert.deepStrictEqual(getDefaultSubjectsForTrack('tnpsc_4'), ['General Tamil', 'Polity & History', 'Aptitude', 'General Science']);
  const mappedNeet = mapOnboardingSelectionsToTrack({ exam_goal: 'neet_jee', academic_class: 'class_11_12' });
  assert.strictEqual(mappedNeet.trackKey, 'neet');
  assert.strictEqual(mappedNeet.board, 'CBSE');

  const http = require('http');
  const app = require('../app');
  const { pool } = require('../db');
  const origQuery = pool.query;

  const savedBookmarks = [];
  const savedDoubts = [];
  let targetMinutes = 45;

  pool.query = async (sql, params) => {
    const q = String(sql);
    if (q.includes('SELECT * FROM public.tuto_student_profiles')) {
      return {
        rows: [{
          user_phone: '9876543210',
          full_name: 'Deepika',
          academic_class: 'NEET',
          school_board: 'CBSE',
          exam_goal: 'neet',
          daily_target_minutes: targetMinutes,
          current_streak: 3,
          longest_streak: 5,
          total_xp: 250,
          active_course_id: 'entrance-neet',
        }],
      };
    }
    if (q.includes('UPDATE public.tuto_student_profiles SET daily_target_minutes')) {
      targetMinutes = Number(params[1] || 45);
      return { rowCount: 1, rows: [] };
    }
    if (q.includes('INSERT INTO public.tuto_student_test_results')) {
      return { rows: [{ id: 'test-1', user_phone: params[0], subject: params[4], accuracy_percentage: params[10] }] };
    }
    if (q.includes('INSERT INTO public.edu_subject_mastery')) {
      return { rows: [{ subject_name: params[2], attempted_count: 5, correct_count: 4, accuracy_pct: 80 }] };
    }
    if (q.includes('INSERT INTO public.edu_study_activity_log')) {
      return { rows: [{ user_phone: params[0], minutes_spent: params[1], tests_done: params[3], xp_earned: params[5] }] };
    }
    if (q.includes('FROM public.edu_study_activity_log') && q.includes('activity_date::text')) {
      const todayIso = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      return { rows: [{ d: todayIso, date: todayIso, minutes_spent: 25, lessons_done: 1, tests_done: 1, doubts_asked: 1, xp_earned: 100 }] };
    }
    if (q.includes('INSERT INTO public.edu_saved_bookmarks')) {
      const row = { id: `bm-${savedBookmarks.length + 1}`, item_type: params[1], item_ref_id: params[2], subject: params[3], title: params[4] };
      savedBookmarks.push(row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.edu_saved_bookmarks')) {
      return { rows: savedBookmarks };
    }
    if (q.includes('DELETE FROM public.edu_saved_bookmarks')) {
      const idx = savedBookmarks.findIndex((b) => b.id === params[0]);
      if (idx >= 0) savedBookmarks.splice(idx, 1);
      return { rowCount: 1, rows: [] };
    }
    if (q.includes('INSERT INTO public.edu_doubt_threads')) {
      const row = { id: `dbt-${savedDoubts.length + 1}`, subject: params[2], question_text: params[3], ai_answer: params[5] };
      savedDoubts.push(row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.edu_doubt_threads')) {
      return { rows: savedDoubts };
    }
    if (q.includes('INSERT INTO public.edu_scholarships_saved')) {
      return { rows: [{ user_phone: params[0], scholarship_code: params[1], status: params[2] }] };
    }
    if (q.includes('FROM public.edu_subject_mastery')) {
      return { rows: [{ subject_name: 'Physics', attempted_count: 10, correct_count: 5, accuracy_pct: 50 }] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const testSub = await fetch(`http://127.0.0.1:${port}/api/edu/test/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        test_title: 'Physics Mechanics Quiz',
        track: 'neet',
        subject: 'Physics',
        total_questions: 5,
        correct_count: 4,
        wrong_count: 1,
        time_spent_seconds: 240,
      }),
    }).then((r) => r.json());
    assert.strictEqual(testSub.status, 'success');
    assert.strictEqual(testSub.track, 'neet');

    const bmPost = await fetch(`http://127.0.0.1:${port}/api/edu/bookmarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        item_type: 'formula',
        item_ref_id: 'newton-2',
        subject: 'Physics',
        title: 'F = m * a (Second Law)',
      }),
    }).then((r) => r.json());
    assert.strictEqual(bmPost.status, 'success');

    const dbtPost = await fetch(`http://127.0.0.1:${port}/api/edu/doubts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        track_key: 'neet',
        subject: 'Physics',
        question_text: 'What is escape velocity?',
        ai_answer: 'v = sqrt(2gR) = 11.2 km/s on Earth',
      }),
    }).then((r) => r.json());
    assert.strictEqual(dbtPost.status, 'success');

    const dash = await fetch(`http://127.0.0.1:${port}/api/edu/dashboard?phone=9876543210`).then((r) => r.json());
    assert.strictEqual(dash.status, 'success');
    assert.strictEqual(dash.student.exam_goal, 'neet');
    assert.strictEqual(dash.activity_7d.length, 7);
    assert.strictEqual(dash.bookmarks.length, 1);
    assert.strictEqual(dash.doubts.length, 1);
    assert.ok(Array.isArray(dash.scholarships) && dash.scholarships.length >= 3);
    console.log('✅ Education OS DB Dashboard, Mastery, Bookmarks & Doubts assertions passed!');
  } finally {
    pool.query = origQuery;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testEducationV4ShankarSpoonFeedAndTelemetry() {
  const http = require('http');
  const { pool } = require('../db');
  const app = require('../app');
  const origQuery = pool.query.bind(pool);

  const v4State = {
    completedSteps: [],
    testResults: [],
    qLogs: [],
    mainsSubs: [],
    revQueue: [
      { id: 'rev-1', user_phone: '9876543210', item_kind: 'wrong_mcq', ref_id: 'q1', subject: 'Polity', front_text: 'Is FinComm binding?', back_text: 'No, advisory under Art 280', source_ref: 'Laxmikanth Ch 4', interval_days: 1, ease_factor: 2.5, repetitions: 0 },
    ],
  };

  pool.query = async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE') || q.includes('ALTER TABLE') || q.includes('CREATE INDEX')) return { rows: [], rowCount: 0 };
    if (q.includes('FROM public.tuto_student_profiles')) {
      return { rows: [{ user_phone: '9876543210', full_name: 'Kavin IAS', academic_class: 'UPSC', exam_goal: 'upsc', school_board: 'CBSE', active_course_id: 'upsc-cse', daily_target_minutes: 60, current_streak: 4, total_xp: 220 }] };
    }
    if (q.includes('FROM public.edu_spoonfeed_daily_plans')) {
      return { rows: [{ completed_step_keys: v4State.completedSteps }] };
    }
    if (q.includes('INSERT INTO public.edu_spoonfeed_daily_plans')) return { rows: [] };
    if (q.includes('UPDATE public.edu_spoonfeed_daily_plans')) {
      v4State.completedSteps = params[3] || [];
      return { rows: [] };
    }
    if (q.includes('FROM public.edu_current_affairs_feed')) {
      return { rows: [{ feed_date: '2026-12-29', scope: 'upsc', category_tag: 'Polity', title_en: 'Finance Commission Devolution', title_ta: 'நிதி ஆணையம்', prelim_bits_json: ['Art 280 advisory'], mains_insights_json: { paper: 'GS-II' }, book_ref: 'NCERT Ch. 5' }] };
    }
    if (q.includes('INSERT INTO public.edu_test_series ')) return { rows: [{ id: 'series-1' }] };
    if (q.includes('FROM public.edu_test_series ')) {
      return { rows: [{ id: 'series-1', series_code: 'UPSC_PREFIT_DAILY_2027', track_key: 'upsc', series_type: 'prefit_daily', title_en: 'PREFIT Daily 2027' }] };
    }
    if (q.includes('FROM public.edu_test_series_items')) {
      return { rows: [{ id: 'item-1', series_id: 'series-1', test_number: 1, title_en: 'PREFIT Day 1', syllabus_scope: 'Federalism', question_count: 10 }] };
    }
    if (q.includes('FROM public.edu_question_bank') && q.includes('pyq_exam')) {
      return { rows: [{ id: 'pyq-1', subject: 'Polity', question_format: 'assertion_reason', question_text: 'Is Art 280 binding?', options: { A: 'Yes', D: 'No' }, correct_option: 'D', explanation: 'Advisory', book_source_ref: 'Laxmikanth', pyq_year: 2024, pyq_exam: 'UPSC_CSE' }] };
    }
    if (q.includes('INSERT INTO public.tuto_student_test_results')) {
      const row = { id: 'tr-1', test_title: params[2], score: params[9], accuracy_percentage: params[10] };
      v4State.testResults.push(row);
      return { rows: [row] };
    }
    if (q.includes('INSERT INTO public.edu_test_question_logs')) {
      v4State.qLogs.push({ subject: params[3], is_correct: params[6], time_spent_ms: params[7], marks_delta: params[9] });
      return { rows: [] };
    }
    if (q.includes('FROM public.edu_test_question_logs') && q.includes('GROUP BY subject')) {
      return { rows: [{ subject: 'Polity', total: 2, correct: 1, avg_ms: 14500, neg_lost: 0.66 }] };
    }
    if (q.includes('FROM public.edu_test_question_logs')) {
      return { rows: [{ total_logged: 2, correct_cnt: 1, wrong_cnt: 1, avg_time_ms: 14500, negative_lost: 0.66, changed_right: 0, changed_wrong: 0, rushed_errors: 1 }] };
    }
    if (q.includes('INSERT INTO public.edu_mains_submissions')) {
      const row = { id: 'm-1', user_phone: params[0], track_key: params[1], paper_code: params[2], max_marks: params[4], score_awarded: params[7], rubric_breakdown: JSON.parse(params[8]), ai_feedback: params[9], model_answer: params[10], status: 'ai_graded' };
      v4State.mainsSubs.unshift(row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.edu_mains_submissions')) return { rows: v4State.mainsSubs };
    if (q.includes('SELECT * FROM public.edu_revision_queue WHERE id = $1')) return { rows: v4State.revQueue };
    if (q.includes('UPDATE public.edu_revision_queue')) {
      v4State.revQueue[0].interval_days = params[2];
      v4State.revQueue[0].next_due_date = params[5];
      return { rows: [v4State.revQueue[0]] };
    }
    if (q.includes('FROM public.edu_revision_queue')) return { rows: v4State.revQueue };
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const sf = await fetch(`http://127.0.0.1:${port}/api/edu/spoonfeed/today?phone=9876543210&track=upsc`).then((r) => r.json());
    assert.strictEqual(sf.status, 'success');
    assert.strictEqual(sf.mission.steps.length, 5);

    const sfDone = await fetch(`http://127.0.0.1:${port}/api/edu/spoonfeed/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', track: 'upsc', step_key: 'feed' }),
    }).then((r) => r.json());
    assert.strictEqual(sfDone.status, 'success');
    assert.ok(sfDone.mission.completed_step_keys.includes('feed'));

    const ca = await fetch(`http://127.0.0.1:${port}/api/edu/current-affairs?track=upsc`).then((r) => r.json());
    assert.strictEqual(ca.status, 'success');
    assert.ok(ca.items.length >= 1);

    const ts = await fetch(`http://127.0.0.1:${port}/api/edu/test-series?track=upsc&phone=9876543210`).then((r) => r.json());
    assert.strictEqual(ts.status, 'success');
    assert.ok(ts.series.length >= 1);

    const pyq = await fetch(`http://127.0.0.1:${port}/api/edu/pyq?exam=UPSC_CSE&year=2024`).then((r) => r.json());
    assert.strictEqual(pyq.status, 'success');
    assert.ok(pyq.questions.length >= 1 && pyq.questions[0].book_source_ref);

    const subDet = await fetch(`http://127.0.0.1:${port}/api/edu/test/submit-detailed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        test_title: 'PREFIT Day 1',
        track: 'upsc',
        positive_mark: 2.0,
        negative_mark: 0.66,
        complete_step: true,
        answers: [
          { question_id: 'q1', subject: 'Polity', picked_option: 'D', correct_option: 'D', time_spent_ms: 12000 },
          { question_id: 'q2', subject: 'Polity', picked_option: 'A', correct_option: 'D', time_spent_ms: 8000, question_text: 'Is FinComm binding?' },
        ],
      }),
    }).then((r) => r.json());
    assert.strictEqual(subDet.status, 'success', JSON.stringify(subDet));
    assert.strictEqual(subDet.negative_marks_lost, 0.66);
    assert.strictEqual(subDet.wrong_queued_for_revision, 1);

    const psycho = await fetch(`http://127.0.0.1:${port}/api/edu/analytics/psychometric?phone=9876543210`).then((r) => r.json());
    assert.strictEqual(psycho.status, 'success');
    assert.strictEqual(psycho.summary.negative_marks_lost, 0.66);

    const mainsRes = await fetch(`http://127.0.0.1:${port}/api/edu/mains/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876543210',
        track: 'upsc',
        question_text: 'Discuss Article 280 federalism.',
        max_marks: 15,
        answer_text: 'Under Article 280, the Finance Commission balances vertical and horizontal devolution across states.',
      }),
    }).then((r) => r.json());
    assert.strictEqual(mainsRes.status, 'success');
    assert.ok(mainsRes.submission.score_awarded > 0 && mainsRes.submission.ai_feedback);

    const revRes = await fetch(`http://127.0.0.1:${port}/api/edu/revision/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', revision_id: 'rev-1', quality: 'good' }),
    }).then((r) => r.json());
    assert.strictEqual(revRes.status, 'success');
    assert.strictEqual(revRes.item.interval_days, 3);
    console.log('✅ Education OS v4 Spoon-Feed, CA, Test Series, PYQ, Psychometric Telemetry, Mains & SM-2 assertions passed!');
  } finally {
    pool.query = origQuery;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testEducationV5AcademicCalendarUnlockAndTelegramAlerts() {
  const express = require('express');
  const { pool } = require('../db');
  const eduRouter = require('../routes/education');
  const curriculum365 = require('../curriculum365');
  const { resolveExamTrack, get300x8DaySchedule } = require('../services/waExamCoachingService');
  const {
    FESTIVAL_DAY_MAP,
    getDayCalendarMetadata,
    completeDayAndUnlockNext,
  } = require('../services/academicCalendarService');
  const { runClassWiseTelegramStudyAlertsTick } = require('../services/telegramStudyAlertEngine');

  // 1. Track resolution & 365-day generation across all requested cohorts
  const requiredTracks = ['lkg', 'ukg', 'class_1', 'class_10', 'class_12', 'college_ug', 'college_engg', 'sports_academy', 'upsc', 'ifs', 'tnpsc_1', 'tnpsc_2', 'tnpsc_4', 'neet', 'jee', 'mba', 'banking'];
  for (const tk of requiredTracks) {
    const resolved = resolveExamTrack(tk, 'TNSB');
    assert.strictEqual(resolved.key, tk, `Expected track ${tk} to resolve identically`);
    const lesson = curriculum365.generateUniqueTenClassesForDay(resolved.resolved_course_id, 'jr-ias', 14);
    assert.ok(lesson && lesson.classes && lesson.classes.length >= 8, `Expected >= 8 classes for ${tk}`);
  }
  assert.strictEqual(resolveExamTrack('tnpsc_g1').key, 'tnpsc_1');

  // 2. Festival & weekly holiday vs regular day unlock thresholds
  const festDay = getDayCalendarMetadata(15);
  assert.strictEqual(festDay.is_holiday, true);
  assert.strictEqual(festDay.holiday_type, 'festival');
  assert.strictEqual(festDay.required_hours_for_unlock, 1);
  const weekHol = getDayCalendarMetadata(7);
  assert.strictEqual(weekHol.is_holiday, true);
  assert.strictEqual(weekHol.holiday_type, 'weekly_review');
  assert.strictEqual(weekHol.required_hours_for_unlock, 1);
  const regDay = getDayCalendarMetadata(3);
  assert.strictEqual(regDay.is_holiday, false);
  assert.strictEqual(regDay.required_hours_for_unlock, 6);
  assert.ok(Object.keys(FESTIVAL_DAY_MAP).length >= 15);

  const origQuery = pool.query;
  const origFetch = global.fetch;
  let unlockedDayState = 1;
  let completedDaysState = [];

  pool.query = async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE') || q.includes('ALTER TABLE') || q.includes('CREATE INDEX')) {
      return { rows: [] };
    }
    if (q.includes('FROM public.tuto_student_profiles sp') && q.includes('INNER JOIN public.profiles p')) {
      return {
        rows: [{
          phone: '9876543210',
          full_name: 'Kavin IFS',
          academic_class: 'ifs',
          school_board: 'CBSE',
          active_course_id: 'ifs-forest',
          unlocked_day: unlockedDayState,
          tg_alerts_enabled: true,
          tg_hourly_alerts: true,
          tg_daily_alerts: true,
          tg_alert_start_hour: 7,
          tg_alert_end_hour: 21,
          telegram_chat_id: '555123456',
        }],
      };
    }
    if (q.includes('FROM public.tuto_student_profiles') && q.includes('unlocked_day')) {
      return {
        rows: [{
          unlocked_day: unlockedDayState,
          academic_class: 'ifs',
          school_board: 'CBSE',
          tg_alerts_enabled: true,
          tg_hourly_alerts: true,
          tg_daily_alerts: true,
          tg_alert_start_hour: 7,
          tg_alert_end_hour: 21,
          tg_paused_date: null,
        }],
      };
    }
    if (q.includes('FROM public.profiles') && q.includes('telegram_chat_id')) {
      return { rows: [{ telegram_chat_id: '555123456', telegram_username: 'kavin_ifs' }] };
    }
    if (q.includes('FROM public.tuto_student_profiles')) {
      return { rows: [{ user_phone: '9876543210', full_name: 'Kavin IFS', academic_class: 'ifs', school_board: 'CBSE', active_course_id: 'ifs-forest', unlocked_day: unlockedDayState }] };
    }
    if (q.includes('FROM public.tuto_student_day_progress')) {
      return { rows: completedDaysState.map((d) => ({ day_number: d })) };
    }
    if (q.includes('INSERT INTO public.tuto_student_day_progress')) {
      const d = Number(params[2]);
      if (!completedDaysState.includes(d)) completedDaysState.push(d);
      return { rows: [] };
    }
    if (q.includes('UPDATE public.tuto_student_profiles') && q.includes('unlocked_day = GREATEST')) {
      unlockedDayState = Math.max(unlockedDayState, Number(params[1] || 1));
      return { rows: [] };
    }
    if (q.includes('UPDATE public.tuto_student_profiles') && q.includes('tg_alerts_enabled')) {
      return { rows: [{ tg_alerts_enabled: true, tg_hourly_alerts: true, tg_daily_alerts: true, tg_alert_start_hour: 7, tg_alert_end_hour: 21 }] };
    }
    if (q.includes('FROM public.tuto_session_progress') && q.includes('GROUP BY day_number')) {
      return { rows: [] };
    }
    if (q.includes('FROM public.edu_telegram_alert_logs')) {
      return { rows: [] };
    }
    return { rows: [] };
  };

  global.fetch = async (url, opts) => {
    if (String(url).includes('api.telegram.org')) {
      return {
        ok: true,
        json: async () => ({ ok: true, result: { message_id: 901 } }),
      };
    }
    return origFetch(url, opts);
  };

  const app = express();
  app.use(express.json());
  app.use('/api/edu', eduRouter);
  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/edu`;

  try {
    // 3. Regular vs Holiday Day sequential unlock tests
    const failUnlock = await completeDayAndUnlockNext({ phone: '9876543210', courseId: 'ifs-forest', dayNumber: 3, completedHoursCount: 3 });
    assert.strictEqual(failUnlock.day_completed, false);
    assert.strictEqual(failUnlock.unlocked_next, false);

    const regUnlock = await completeDayAndUnlockNext({ phone: '9876543210', courseId: 'ifs-forest', dayNumber: 3, completedHoursCount: 6 });
    assert.strictEqual(regUnlock.day_completed, true);
    assert.strictEqual(regUnlock.unlocked_next, true);
    assert.strictEqual(regUnlock.unlocked_day, 4);

    const festUnlock = await completeDayAndUnlockNext({ phone: '9876543210', courseId: 'ifs-forest', dayNumber: 15, completedHoursCount: 1 });
    assert.strictEqual(festUnlock.day_completed, true);
    assert.strictEqual(festUnlock.holiday_type, 'festival');
    assert.strictEqual(festUnlock.unlocked_day, 16);

    // 4. 365x8 Schedule includes calendar metadata & IFS slots
    const sched = await get300x8DaySchedule({ phone: '9876543210', trackInput: 'ifs', dayNumber: 15 });
    assert.strictEqual(sched.total_days, 365);
    assert.strictEqual(sched.total_sessions, 2920);
    assert.strictEqual(sched.required_hours, 1);
    assert.strictEqual(sched.calendar_day.holiday_type, 'festival');
    assert.ok(sched.sessions[0].slot_time === '06:00 - 07:00');

    // 5. HTTP endpoints (/year-calendar, /day/unlock-next, /telegram-alerts)
    const calRes = await fetch(`${baseUrl}/year-calendar?phone=9876543210&track=ifs&start=1&count=30`).then((r) => r.json());
    assert.strictEqual(calRes.status, 'success');
    assert.strictEqual(calRes.total_days, 365);
    assert.ok(calRes.festival_days.length >= 15);
    assert.strictEqual(calRes.days.length, 30);

    const unlockRes = await fetch(`${baseUrl}/day/unlock-next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', track: 'ifs', day_number: 16, force_instructor_skip: true }),
    }).then((r) => r.json());
    assert.strictEqual(unlockRes.status, 'success');
    assert.strictEqual(unlockRes.unlocked_day, 17);

    const tgGet = await fetch(`${baseUrl}/telegram-alerts?phone=9876543210`).then((r) => r.json());
    assert.strictEqual(tgGet.status, 'success');
    assert.strictEqual(tgGet.telegram_linked, true);
    assert.ok(tgGet.connect_url.includes('Aishleetech_bot?start=link_9876543210'));

    // 6. Hourly + Nightly Catch-up Telegram Alert Tick (dryRun)
    const tickRes = await runClassWiseTelegramStudyAlertsTick({
      forceHour: 21,
      forceDailySummary: true,
      dryRun: true,
      targetPhone: '9876543210',
    });
    assert.strictEqual(tickRes.checked_students, 1);
    assert.strictEqual(tickRes.sent_count, 2);
    assert.ok(tickRes.results.some((r) => r.alert_kind === 'hourly' && r.track_key === 'ifs'));
    assert.ok(tickRes.results.some((r) => r.alert_kind === 'daily_summary' && r.day_number === 17));

    console.log('✅ Education OS v5 365x8 Tracks, Holiday Calendar, Day Unlock & Class-Wise Telegram Alert assertions passed!');
  } finally {
    pool.query = origQuery;
    global.fetch = origFetch;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testRegisteredUserModeSwitchAndNoRepeatOnboarding() {
  const http = require('http');
  const app = require('../app');
  const { pool } = require('../db');
  const { hasCompletedRegistration } = require('../services/onboardingFlowService');
  const origQuery = pool.query;

  // 1. Legacy registered user (profile_complete=true, pincode set, pin_hash set, onboarding_completed=false) must NOT re-trigger onboarding
  assert.strictEqual(
    hasCompletedRegistration(
      { full_name: 'Karthik', onboarding_completed: false, profile_complete: true, pin_hash: 'h123' },
      '606703',
      false
    ),
    true,
    'Legacy registered user with profile_complete + pincode must not be asked onboarding again'
  );
  // 2. Brand new 1-Tap WA user without pincode / generic name must still see onboarding
  assert.strictEqual(
    hasCompletedRegistration({ full_name: 'User 6988', onboarding_completed: false }, '', false),
    false,
    'New user without pincode should require onboarding'
  );

  let mockProfile = {
    id: 'user_9123596988',
    phone: '9123596988',
    whatsapp: '9123596988',
    full_name: 'Arun Kumar',
    pincode: '606703',
    district: 'Tiruvannamalai',
    active_hub: 'student',
    main_category: 'Student',
    upi_id: 'arun@okaxis',
    pin_hash: 'hashed_pin',
    onboarding_completed: true,
    onboarding_answers: {
      role_id: 'student',
      hub_key: 'student',
      exam_goal: 'tnpsc_govt',
      academic_class: 'college_grad',
    },
  };
  let mockDrivers = [];
  let mockBusinesses = [];

  pool.query = async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE') || q.includes('ALTER TABLE')) return { rows: [] };
    if (q.includes('FROM profiles') && q.includes('SELECT')) {
      return { rows: [mockProfile] };
    }
    if (q.includes('FROM families') && q.includes('SELECT')) {
      return { rows: [{ id: 'fam-1', head_phone: '9123596988', family_name: 'Arun Kumar', pincode: '606703', district: 'Tiruvannamalai', active_hub: mockProfile.active_hub }] };
    }
    if (q.includes('FROM drivers') || q.includes('FROM public.drivers')) {
      return { rows: mockDrivers };
    }
    if (q.includes('FROM public.business_profiles')) {
      return { rows: mockBusinesses };
    }
    if (q.includes('FROM public.tuto_student_profiles')) {
      return { rows: [{ user_phone: '9123596988', academic_class: 'college_grad', exam_goal: 'tnpsc_4', school_board: 'TNSB' }] };
    }
    if (q.includes('UPDATE profiles') && q.includes('onboarding_answers = $4::jsonb')) {
      mockProfile = {
        ...mockProfile,
        active_hub: params[0],
        main_category: params[1],
        default_module: params[2],
        onboarding_answers: JSON.parse(params[3]),
      };
      return { rowCount: 1, rows: [mockProfile] };
    }
    if (q.includes('INSERT INTO drivers')) {
      mockDrivers = [{ phone_number: params[0], name: params[1], vehicle_type: params[2], vehicle_registration: params[3], upi_id: params[4] }];
      return { rows: mockDrivers };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // Switching to Parent requires NO special inputs and reuses existing profile
    const parentSwitch = await fetch(`http://127.0.0.1:${port}/api/auth/mode/switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9123596988', role_id: 'parent', check_special_inputs: true }),
    }).then((r) => r.json());
    assert.strictEqual(parentSwitch.switched, true);
    assert.strictEqual(parentSwitch.needs_special_input, false);
    assert.strictEqual(parentSwitch.role_id, 'parent');
    // Preserves student answers inside onboarding_answers when switching modes
    assert.strictEqual(parentSwitch.onboarding_answers.exam_goal, 'tnpsc_govt');

    // Switching to Counselor when user has NO counseling_track yet asks ONLY counselor-specific inputs (never name/location/PIN)
    const counselCheck = await fetch(`http://127.0.0.1:${port}/api/auth/mode/switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9123596988', role_id: 'counselor', check_special_inputs: true }),
    }).then((r) => r.json());
    assert.strictEqual(counselCheck.switched, false);
    assert.strictEqual(counselCheck.needs_special_input, true);
    assert.strictEqual(counselCheck.profile_summary.full_name, 'Arun Kumar');
    assert.strictEqual(counselCheck.profile_summary.pincode, '606703');
    assert.strictEqual(counselCheck.special_fields.extra_input.key, 'counseling_center');

    // Submitting ONLY counselor special inputs completes switch without re-asking onboarding
    const counselComplete = await fetch(`http://127.0.0.1:${port}/api/auth/mode/switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9123596988',
        role_id: 'counselor',
        mode_inputs: { counseling_track: 'tnea_eng', counseling_center: 'Salem Admission Desk' },
        check_special_inputs: false,
      }),
    }).then((r) => r.json());
    assert.strictEqual(counselComplete.switched, true);
    assert.strictEqual(counselComplete.effective_role_id, 'counselor');
    assert.strictEqual(counselComplete.default_module, '/admissions');

    // Switching back to Student reuses saved exam_goal & academic_class with zero prompts!
    const backToStu = await fetch(`http://127.0.0.1:${port}/api/auth/mode/switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9123596988', role_id: 'student', check_special_inputs: true }),
    }).then((r) => r.json());
    assert.strictEqual(backToStu.switched, true);
    assert.strictEqual(backToStu.needs_special_input, false);
    assert.strictEqual(backToStu.role_id, 'student');

    console.log('✅ Registered User Mode Switch & No-Repeat-Onboarding assertions passed!');
  } finally {
    pool.query = origQuery;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testFamilyLearnersAndAdaptiveTutoTemplate() {
  const http = require('http');
  const app = require('../app');
  const { pool } = require('../db');
  const origQuery = pool.query;

  const phone = '9123596988';
  const mockLearners = [
    {
      id: 1,
      family_phone: phone,
      learner_key: 'primary',
      learner_name: 'Primary',
      track_key: 'class_10',
      school_board: 'TNSB',
      course_id: 'class_10_tnsb',
      exam_term: 'quarterly',
      unlocked_day: 1,
      is_active: true,
    },
  ];
  const mockSessions = []; // { user_phone, course_id, day_number, session_number, score_percentage }
  const mockDayProgress = []; // { user_phone, course_id, day_number, completed_hours, required_hours, day_completed, unlocked_next }
  const mockProfiles = [{ user_phone: phone, academic_class: 'class_10', exam_goal: 'class_10', school_board: 'TNSB', unlocked_day: 1 }];

  pool.query = async (sql, params = []) => {
    const q = String(sql).trim();
    const qUpper = q.toUpperCase();
    if (qUpper.startsWith('CREATE ') || qUpper.startsWith('ALTER ')) return { rows: [] };

    if (q.includes('edu_family_learners')) {
      if (qUpper.startsWith('SELECT')) {
        if (q.includes('learner_key = $2')) {
          return { rows: mockLearners.filter((l) => l.family_phone === params[0] && l.learner_key === params[1]) };
        }
        if (q.includes('is_active = TRUE')) {
          return { rows: mockLearners.filter((l) => l.family_phone === params[0] && l.is_active) };
        }
        return { rows: mockLearners.filter((l) => l.family_phone === params[0]) };
      }
      if (qUpper.startsWith('UPDATE') && q.includes('is_active = FALSE')) {
        mockLearners.forEach((l) => { if (l.family_phone === params[0]) l.is_active = false; });
        return { rows: [] };
      }
      if (qUpper.startsWith('UPDATE') && q.includes('is_active = (learner_key = $2)')) {
        mockLearners.forEach((l) => { if (l.family_phone === params[0]) l.is_active = l.learner_key === params[1]; });
        return { rows: mockLearners.filter((l) => l.family_phone === params[0]) };
      }
      if (qUpper.startsWith('UPDATE') && q.includes('unlocked_day')) {
        const [fPhone, lKey, cId, nextUnlock] = params;
        const target = mockLearners.find((l) => l.family_phone === fPhone && l.learner_key === String(lKey || 'primary').toLowerCase());
        if (target) {
          target.unlocked_day = target.course_id === cId ? Math.max(Number(target.unlocked_day || 1), Number(nextUnlock || 1)) : 1;
          target.course_id = cId;
        }
        return { rows: target ? [target] : [] };
      }
      if (qUpper.startsWith('INSERT')) {
        const [fPhone, lKey, lName, tKey, sBoard, cId, eTerm, isAct] = params;
        const idx = mockLearners.findIndex((l) => l.family_phone === fPhone && l.learner_key === lKey);
        const rec = {
          id: idx >= 0 ? mockLearners[idx].id : mockLearners.length + 1,
          family_phone: fPhone,
          learner_key: lKey,
          learner_name: lName,
          track_key: tKey,
          school_board: sBoard,
          course_id: cId,
          exam_term: eTerm || 'auto',
          unlocked_day: idx >= 0 ? mockLearners[idx].unlocked_day : 1,
          is_active: Boolean(isAct),
        };
        if (idx >= 0) mockLearners[idx] = rec; else mockLearners.push(rec);
        return { rows: [rec] };
      }
      if (qUpper.startsWith('DELETE')) {
        const idx = mockLearners.findIndex((l) => l.family_phone === params[0] && l.learner_key === params[1] && l.learner_key !== 'primary');
        if (idx >= 0) mockLearners.splice(idx, 1);
        return { rows: [] };
      }
    }

    if (q.includes('tuto_session_progress')) {
      if (qUpper.startsWith('INSERT')) {
        const [uPhone, cId, dNum, sNum, score] = params;
        const hit = mockSessions.find((s) => s.user_phone === uPhone && s.course_id === cId && s.day_number === Number(dNum) && s.session_number === Number(sNum));
        if (!hit) mockSessions.push({ user_phone: uPhone, course_id: cId, day_number: Number(dNum), session_number: Number(sNum), score_percentage: Number(score) });
        return { rows: [] };
      }
      if (qUpper.startsWith('SELECT')) {
        const [uPhone, cId, dNum] = params;
        if (dNum !== undefined) {
          const rows = mockSessions.filter((s) => s.user_phone === uPhone && s.course_id === cId && s.day_number === Number(dNum));
          if (q.includes('COUNT(*)')) return { rows: [{ cnt: String(rows.length) }] };
          return { rows };
        }
        return { rows: mockSessions.filter((s) => s.user_phone === uPhone && s.course_id === cId) };
      }
    }

    if (q.includes('tuto_student_day_progress')) {
      if (qUpper.startsWith('INSERT')) {
        const [uPhone, cId, dNum] = params;
        const idx = mockDayProgress.findIndex((r) => r.user_phone === uPhone && r.course_id === cId && r.day_number === Number(dNum));
        const rec = { user_phone: uPhone, course_id: cId, day_number: Number(dNum), is_day_completed: true };
        if (idx >= 0) mockDayProgress[idx] = rec; else mockDayProgress.push(rec);
        return { rows: [rec] };
      }
      if (qUpper.startsWith('SELECT')) {
        const [uPhone, cId] = params;
        return { rows: mockDayProgress.filter((r) => r.user_phone === uPhone && r.course_id === cId && r.is_day_completed) };
      }
    }

    if (q.includes('tuto_student_profiles')) {
      if (qUpper.startsWith('SELECT')) return { rows: mockProfiles };
      if (qUpper.startsWith('UPDATE') && params[1]) {
        mockProfiles[0].unlocked_day = Math.max(mockProfiles[0].unlocked_day, Number(params[1]));
        return { rows: mockProfiles };
      }
    }

    if (q.includes('FROM profiles') && qUpper.startsWith('SELECT')) {
      return { rows: [{ id: 'u1', phone, whatsapp: phone, full_name: 'Deepika Family', pincode: '606703', active_hub: 'student' }] };
    }
    if (q.includes('FROM public.education_xp') && qUpper.startsWith('SELECT')) {
      return { rows: [{ total_xp: 0 }] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. Adaptive Template checks across LKG CBSE, TNPSC Group 4, and College Engineering
    const lkgTpl = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?track=lkg&board=CBSE`).then((r) => r.json());
    assert.strictEqual(lkgTpl.status, 'success');
    assert.strictEqual(lkgTpl.template.domain, 'school');
    assert.strictEqual(lkgTpl.template.school_board, 'CBSE');
    assert.strictEqual(lkgTpl.template.term_options.some((t) => t.key === 'quarterly'), true);
    assert.strictEqual(lkgTpl.template.term_options.some((t) => t.key === 'half_yearly'), true);
    assert.strictEqual(lkgTpl.template.term_options.some((t) => t.key === 'annual'), true);
    assert.strictEqual(lkgTpl.template.hourly_blueprint.length, 8);

    const tnpscTpl = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?track=tnpsc_4`).then((r) => r.json());
    assert.strictEqual(tnpscTpl.template.domain, 'career');
    assert.strictEqual(tnpscTpl.template.syllabus_units.some((u) => u.code.includes('PART A')), true);
    assert.strictEqual(tnpscTpl.template.exam_pattern.marks.includes('300'), true);

    const colTpl = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?track=college_engg`).then((r) => r.json());
    assert.strictEqual(colTpl.template.domain, 'college');
    assert.strictEqual(colTpl.template.term_options.some((t) => t.key === 'odd_sem'), true);

    // 2. Family Multi-Learner profiles: Add Kavya (LKG, CBSE) & Arjun (10th, TNSB)
    const addKavya = await fetch(`http://127.0.0.1:${port}/api/edu/family-learners`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, learner_name: 'Kavya', track_key: 'lkg', school_board: 'CBSE', exam_term: 'quarterly', set_active: true }),
    }).then((r) => r.json());
    assert.strictEqual(addKavya.status, 'success');
    const kavyaKey = addKavya.active_learner_key;
    assert.ok(kavyaKey && kavyaKey !== 'primary', 'Kavya learner key generated');

    const addArjun = await fetch(`http://127.0.0.1:${port}/api/edu/family-learners`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, learner_name: 'Arjun', track_key: 'class_10', school_board: 'TNSB', exam_term: 'annual', set_active: true }),
    }).then((r) => r.json());
    const arjunKey = addArjun.active_learner_key;
    assert.ok(arjunKey && arjunKey !== kavyaKey, 'Arjun gets distinct learner key');

    const arjunCourseId = addArjun.learners.find((l) => l.learner_key === arjunKey)?.course_id || 'school-std-10';

    // 3. Arjun completes all 6 required hours of Day 1 -> Arjun unlocks Day 2
    for (let s = 1; s <= 6; s++) {
      await fetch(`http://127.0.0.1:${port}/api/360/education/300x8/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, courseId: arjunCourseId, dayNumber: 1, sessionNumber: s, scorePct: 95, learnerKey: arjunKey }),
      }).then((r) => r.json());
    }
    const arjunTplAfter = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?phone=${phone}&track=class_10&board=TNSB&learner_key=${arjunKey}&day=2`).then((r) => r.json());
    assert.strictEqual(arjunTplAfter.schedule.unlocked_day, 2, 'Arjun unlocked Day 2 after completing Day 1');
    assert.strictEqual(arjunTplAfter.schedule.day_locked, false);

    // 4. Switch to Kavya (LKG): Kavya MUST STILL be locked at Day 1 (zero cross-child bleed) and Day 2 MUST stay locked!
    const kavyaDay2 = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?phone=${phone}&track=lkg&board=CBSE&learner_key=${kavyaKey}&day=2`).then((r) => r.json());
    assert.strictEqual(kavyaDay2.schedule.unlocked_day, 1, 'Kavya stays independently on Day 1');
    assert.strictEqual(kavyaDay2.schedule.day_locked, true, 'Kavya Day 2 remains locked until Day 1 work is completed');

    // 5. Primary profile also stays independently at Day 1!
    const primaryDay1 = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?phone=${phone}&track=class_10&board=TNSB&learner_key=primary&day=2`).then((r) => r.json());
    assert.strictEqual(primaryDay1.schedule.unlocked_day, 1, 'Primary learner stays independently on Day 1');
    assert.strictEqual(primaryDay1.schedule.day_locked, true, 'Primary learner Day 2 stays locked');

    console.log('✅ Family Multi-Learner & Adaptive TutO Template assertions passed!');
  } finally {
    pool.query = origQuery;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testAdminHourlyPlanAndGeminiAiSync() {
  const http = require('http');
  const axios = require('axios');
  const app = require('../app');
  const { pool } = require('../db');
  const origQuery = pool.query;
  const origAxiosPost = axios.post;

  const adminPhone = '9486335870';
  const studentPhone = '9123596988';
  const savedPlans = []; // { course_id, day_number, topic_title, chapter_title, classes, hourly_slots, school_board, updated_by }
  let seenGeminiUrl = '';

  axios.post = async (url, body) => {
    seenGeminiUrl = String(url);
    return {
      data: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    topicTitle: 'Quadratic Equations & Roots (Gemini Curated)',
                    microNote: 'Master discriminant D = b^2 - 4ac with Samacheer worked steps.',
                    overview: 'Step-by-step English guide to solving quadratic equations.',
                    tamilExplanation: 'இருபடிச் சமன்பாடுகளை எளிதாகத் தீர்க்கும் முறை.',
                    recommendedYoutubeQuery: 'TN Class 10 Maths Quadratic Equations',
                    studyNotes: [{ sectionTitle: 'Discriminant Law', content: 'If D > 0, roots are real and distinct.' }],
                    practiceQuiz: [{ question: 'If D = 0, roots are?', options: ['A. Equal', 'B. Complex', 'C. Irrational', 'D. None'], correctIndex: 0, explanation: 'Zero discriminant yields equal roots.' }],
                    bedtimeRecap: 'Check D = b^2 - 4ac before factorizing.',
                  }),
                },
              ],
            },
          },
        ],
      },
    };
  };

  pool.query = async (sql, params = []) => {
    const q = String(sql).trim();
    const qUpper = q.toUpperCase();
    if (qUpper.startsWith('CREATE ') || qUpper.startsWith('ALTER ')) return { rows: [] };

    if (q.includes('FROM public.profiles') && q.includes('gemini_api_key')) {
      if (q.includes('role = \'admin\'')) {
        return { rows: [{ gemini_api_key: 'test-admin-gemini-key-mapped-in-db' }] };
      }
      return { rows: [] };
    }
    if (q.includes('FROM profiles') && q.includes('gemini_api_key')) {
      return { rows: [] };
    }
    if (q.includes('tuto_course_day_plans')) {
      if (qUpper.startsWith('INSERT')) {
        const [courseId, courseTitle, dayNumber, , , , , chapterTitle, topicTitle, , classesJson, hourlyJson, schoolBoard, yogaJson, testJson, updatedBy] = params;
        const idx = savedPlans.findIndex((p) => p.course_id === courseId && p.day_number === Number(dayNumber));
        const rec = {
          course_id: courseId,
          course_title: courseTitle,
          day_number: Number(dayNumber),
          chapter_title: chapterTitle,
          topic_title: topicTitle,
          classes: JSON.parse(classesJson),
          hourly_slots: JSON.parse(hourlyJson),
          school_board: schoolBoard,
          yoga_task: JSON.parse(yogaJson || '{}'),
          daily_test: JSON.parse(testJson || '{}'),
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        };
        if (idx >= 0) savedPlans[idx] = rec; else savedPlans.push(rec);
        return { rows: [rec] };
      }
      if (qUpper.startsWith('SELECT')) {
        const dayNum = Number(params[0]);
        const keys = Array.isArray(params[1]) ? params[1] : [params[0]];
        const dayForSelect = Array.isArray(params[1]) ? dayNum : Number(params[1]);
        return {
          rows: savedPlans.filter((p) => p.day_number === dayForSelect && keys.includes(p.course_id)),
        };
      }
      if (qUpper.startsWith('DELETE')) {
        const idx = savedPlans.findIndex((p) => p.course_id === params[0] && p.day_number === Number(params[1]));
        if (idx >= 0) savedPlans.splice(idx, 1);
        return { rows: [] };
      }
    }
    if (q.includes('tuto_ai_content_cache')) {
      return { rows: [] };
    }
    if (q.includes('tuto_student_profiles') && qUpper.startsWith('SELECT')) {
      return { rows: [{ user_phone: studentPhone, full_name: 'Student', academic_class: 'class_10', school_board: 'TNSB', active_course_id: 'tnsb-ta-10', unlocked_day: 1 }] };
    }
    if (q.includes('FROM profiles') && qUpper.startsWith('SELECT')) {
      return { rows: [{ id: 's1', phone: studentPhone, whatsapp: studentPhone, full_name: 'Student One' }] };
    }
    if (q.includes('FROM public.edu_family_learners') && qUpper.startsWith('SELECT')) {
      return { rows: [{ family_phone: studentPhone, learner_key: 'primary', learner_name: 'Student One', track_key: 'class_10', school_board: 'TNSB', course_id: 'school-std-10', unlocked_day: 1, is_active: true }] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. Admin Studio loads Class 10 TNSB Day 1 and sees mapped Admin Gemini Key
    const admLoad = await fetch(`http://127.0.0.1:${port}/api/tuto/admin/hourly-plan?track=class_10&board=TNSB&day=1&phone=${adminPhone}`).then((r) => r.json());
    assert.strictEqual(admLoad.success, true);
    assert.strictEqual(admLoad.has_admin_gemini_key, true);
    assert.strictEqual(admLoad.gemini_key_source, 'admin_profile');
    assert.strictEqual(admLoad.hourly_slots.length, 8);

    // 2. Admin generates AI content for Hour 1 using mapped Admin Gemini key
    const aiOut = await fetch(`http://127.0.0.1:${port}/api/tuto/admin/hourly-plan/ai-generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track: 'class_10', board: 'TNSB', dayNumber: 1, hourNumber: 1, phone: adminPhone }),
    }).then((r) => r.json());
    assert.strictEqual(aiOut.success, true);
    assert.ok(seenGeminiUrl.includes('test-admin-gemini-key-mapped-in-db'), 'Mapped Admin Gemini API key used for AI generation');
    assert.ok(aiOut.ai_content_markdown.includes('Quadratic Equations'), 'Markdown formatted from Gemini response');

    // 3. Admin saves Hour 1 YouTube link, Content link, and AI notes on TNSB Class 10 Day 1
    const slots = admLoad.hourly_slots;
    slots[0] = {
      ...slots[0],
      topic_title: aiOut.hour.topic_title,
      micro_note: aiOut.hour.micro_note,
      youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      content_url: 'https://cdn.aisology.win/notes/tnsb10-math-d1.pdf',
      ai_content_markdown: aiOut.ai_content_markdown,
      ai_content_json: aiOut.ai_content_json,
    };
    slots[1] = {
      ...slots[1],
      youtube_url: 'https://youtu.be/abc123def45',
      content_url: 'https://cdn.aisology.win/notes/tnsb10-sci-d1.pdf',
    };
    const saveRes = await fetch(`http://127.0.0.1:${port}/api/tuto/admin/hourly-plan/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track: 'class_10', board: 'TNSB', dayNumber: 1, hourlySlots: slots, updatedBy: adminPhone }),
    }).then((r) => r.json());
    assert.strictEqual(saveRes.success, true);

    // 4. All logged-in TNSB Class 10 students immediately receive the Admin-updated YouTube, Content & AI Notes
    const stuTpl = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?phone=${studentPhone}&track=class_10&board=TNSB&day=1`).then((r) => r.json());
    assert.strictEqual(stuTpl.schedule.is_admin_customized, true);
    assert.strictEqual(stuTpl.schedule.sessions[0].youtube_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.strictEqual(stuTpl.schedule.sessions[0].content_url, 'https://cdn.aisology.win/notes/tnsb10-math-d1.pdf');
    assert.strictEqual(stuTpl.schedule.sessions[0].has_ai_content, true);
    assert.strictEqual(stuTpl.schedule.sessions[1].youtube_url, 'https://youtu.be/abc123def45');

    // Legacy Cockpit /api/tuto/planner/today also reflects it automatically
    const stuCockpit = await fetch(`http://127.0.0.1:${port}/api/tuto/planner/today?phone=${studentPhone}&courseId=school-std-10&board=TNSB&dayNumber=1`).then((r) => r.json());
    assert.strictEqual(stuCockpit.isCustomAdminPlan, true);
    assert.strictEqual(stuCockpit.classes[0].videoUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.strictEqual(stuCockpit.classes[0].contentUrl, 'https://cdn.aisology.win/notes/tnsb10-math-d1.pdf');

    // Board isolation: CBSE Class 10 does NOT inherit TNSB-only override
    const cbseTpl = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?phone=${studentPhone}&track=class_10&board=CBSE&day=1`).then((r) => r.json());
    assert.strictEqual(cbseTpl.schedule.is_admin_customized, false);

    // Universal board ('ALL') save for TNPSC Group 4 reflects to all TNPSC Group 4 students
    await fetch(`http://127.0.0.1:${port}/api/tuto/admin/hourly-plan/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        track: 'tnpsc_4',
        board: 'ALL',
        dayNumber: 1,
        hourlySlots: [{ hour_number: 1, subject: 'பொதுத்தமிழ்', topic_title: 'திருக்குறள் பகுதி அ', youtube_url: 'https://www.youtube.com/watch?v=tnpsc4d1h1', content_url: 'https://cdn.aisology.win/notes/tnpsc4.pdf' }],
      }),
    }).then((r) => r.json());
    const tnpscStu = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?track=tnpsc_4&day=1`).then((r) => r.json());
    assert.strictEqual(tnpscStu.schedule.is_admin_customized, true);
    assert.strictEqual(tnpscStu.schedule.sessions[0].youtube_url, 'https://www.youtube.com/watch?v=tnpsc4d1h1');

    // Single-hour content endpoint works cleanly
    const hourContent = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/hour-content?track=class_10&board=TNSB&day=1&hour=1`).then((r) => r.json());
    assert.strictEqual(hourContent.status, 'success');
    assert.strictEqual(hourContent.slot.youtube_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    console.log('✅ Admin Hourly Plan (YouTube, Content, Gemini AI) & Live Student Sync assertions passed!');
  } finally {
    pool.query = origQuery;
    axios.post = origAxiosPost;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testAdminOneDayBeforeTelegramReminderAndShareLinks() {
  const http = require('http');
  const axios = require('axios');
  const app = require('../app');
  const { pool } = require('../db');
  const { extractYouTubeInfo } = require('../services/tutoAdminReminderService');
  const { handleTelegramUpdate } = require('../services/telegramBotService');

  // 1. Parser unit checks
  const single = extractYouTubeInfo('Quadratic Equations One Shot\nhttps://youtu.be/dQw4w9WgXcQ?si=share99', 2);
  assert.strictEqual(single.items.length, 1);
  assert.strictEqual(single.items[0].hourIndex, 2);
  assert.strictEqual(single.items[0].videoId, 'dQw4w9WgXcQ');
  assert.strictEqual(single.items[0].canonicalUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.strictEqual(single.items[0].title, 'Quadratic Equations One Shot');

  const batch = extractYouTubeInfo('H1: Real Numbers https://youtube.com/shorts/abc123DEF45\nH4: Geometry https://www.youtube.com/watch?v=xyz987UVW12&t=15s', 1);
  assert.strictEqual(batch.items.length, 2);
  assert.strictEqual(batch.items[0].hourIndex, 1);
  assert.strictEqual(batch.items[1].hourIndex, 4);

  const origQuery = pool.query;
  const origAxiosPost = axios.post;
  const origTgToken = process.env.TELEGRAM_BOT_TOKEN;
  const origTgAdmin = process.env.TELEGRAM_CHAT_ID;
  process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
  delete process.env.TELEGRAM_CHAT_ID;

  const dayPlansDb = new Map();
  const alertLogsDb = new Set();
  const tgSessionsDb = new Map();
  const sentTelegramMessages = [];

  axios.post = async (url, payload) => {
    if (String(url).includes('api.telegram.org/bot')) {
      if (String(url).endsWith('/sendMessage')) {
        sentTelegramMessages.push(payload);
      }
      return { data: { ok: true, result: { message_id: sentTelegramMessages.length + 1 } } };
    }
    return origAxiosPost(url, payload);
  };

  pool.query = async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE IF NOT EXISTS') || q.includes('ALTER TABLE IF EXISTS') || q.includes('ADD COLUMN IF NOT EXISTS')) {
      return { rows: [], rowCount: 0 };
    }
    if (q.includes('FROM public.edu_family_learners') && q.includes('next_day')) {
      return { rows: [{ track_key: 'class_10', school_board: 'TNSB', next_day: 2, learner_count: 5 }] };
    }
    if (q.includes('FROM public.tuto_student_profiles') && q.includes('next_day')) {
      return { rows: [] };
    }
    if (q.includes('FROM public.profiles') && q.includes("role, '')) = 'admin'")) {
      return { rows: [{ chat_id: '999888777', phone: '9486335870', full_name: 'Admin Lead' }] };
    }
    if (q.includes('FROM profiles WHERE telegram_chat_id')) {
      const cid = String(params[0] || '');
      if (cid === '999888777') return { rows: [{ phone: '9486335870', role: 'admin', active_hub: 'admin' }] };
      if (cid === '111222333') return { rows: [{ phone: '9876543210', role: 'student', active_hub: 'student' }] };
      return { rows: [] };
    }
    if (q.includes('FROM public.tuto_course_day_plans WHERE day_number')) {
      const dayNum = Number(params[0]);
      const keys = Array.isArray(params[1]) ? params[1] : [params[1]];
      const rows = keys.map((k) => dayPlansDb.get(`${k}:${dayNum}`)).filter(Boolean);
      return { rows };
    }
    if (q.includes('INSERT INTO public.tuto_course_day_plans')) {
      const [cid, , dayNum, , , , , , topicTitle, , classesJson, hourlyJson, board, , , updatedBy] = params;
      const row = {
        course_id: cid,
        day_number: Number(dayNum),
        topic_title: topicTitle,
        classes: JSON.parse(classesJson),
        hourly_slots: JSON.parse(hourlyJson),
        school_board: board,
        updated_by: updatedBy,
        updated_at: new Date().toISOString(),
      };
      dayPlansDb.set(`${cid}:${dayNum}`, row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.tuto_admin_telegram_alerts')) {
      const k = `${params[0]}:${params[1]}:${params[2]}:${params[3]}`;
      return { rows: alertLogsDb.has(k) ? [{ id: 1 }] : [] };
    }
    if (q.includes('INSERT INTO public.tuto_admin_telegram_alerts')) {
      const k = `${params[0]}:${params[1]}:${params[2]}:${params[5]}`;
      alertLogsDb.add(k);
      return { rows: [{ id: 1 }] };
    }
    if (q.includes('INSERT INTO public.tuto_admin_tg_sessions')) {
      const [cid, adminPhone, targetApp, trackKey, board, courseId, dayNum, hrIdx] = params;
      const row = {
        chat_id: String(cid),
        admin_phone: adminPhone,
        target_app: targetApp,
        track_key: trackKey,
        school_board: board,
        course_id: courseId,
        day_number: Number(dayNum),
        hour_index: Number(hrIdx),
      };
      tgSessionsDb.set(String(cid), row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.tuto_admin_tg_sessions')) {
      const s = tgSessionsDb.get(String(params[0]));
      return { rows: s ? [s] : [] };
    }
    if (q.includes('DELETE FROM public.tuto_admin_tg_sessions')) {
      tgSessionsDb.delete(String(params[0]));
      return { rowCount: 1, rows: [] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 2. Missing next-day videos check finds Class 10 TNSB Day 2
    const audit = await fetch(`http://127.0.0.1:${port}/api/tuto/admin/missing-videos`).then((r) => r.json());
    assert.strictEqual(audit.success, true);
    assert.ok(audit.courses.some((c) => c.trackKey === 'class_10' && c.board === 'TNSB' && c.dayNumber === 2 && c.missingHours.length === 8));

    // 3. One-day-ahead Telegram reminder sends once per day (deduped)
    const firstAlert = await fetch(`http://127.0.0.1:${port}/api/tuto/admin/check-missing-videos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: false }),
    }).then((r) => r.json());
    assert.strictEqual(firstAlert.ok, true);
    assert.strictEqual(firstAlert.alertedCount, 1);
    assert.ok(sentTelegramMessages[0].text.includes('Day 2'), 'Telegram alert must highlight Day 2 preparation');
    assert.strictEqual(sentTelegramMessages[0].reply_markup.inline_keyboard[0][0].callback_data, 'adm_p:class_10:TNSB:2:1');

    const secondAlert = await fetch(`http://127.0.0.1:${port}/api/tuto/admin/check-missing-videos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: false }),
    }).then((r) => r.json());
    assert.strictEqual(secondAlert.alertedCount, 0, 'Duplicate daily alert must be suppressed');

    // 4. Non-admin student cannot trigger /adminplan or save video links
    const nonAdmRes = await handleTelegramUpdate({
      update_id: 991001,
      message: { chat: { id: 111222333 }, from: { id: 111222333 }, text: '/adminplan' },
    });
    assert.strictEqual(nonAdmRes.action, 'tg_adm_forbidden');

    // 5. Admin taps inline callback to select Class 10 TNSB Day 2 Hour 1, then pastes YouTube share link
    const cbRes = await handleTelegramUpdate({
      update_id: 991002,
      callback_query: {
        id: 'cb_adm_1',
        from: { id: 999888777 },
        message: { chat: { id: 999888777 } },
        data: 'adm_p:class_10:TNSB:2:1',
      },
    });
    assert.strictEqual(cbRes.action, 'tg_adm_pick');
    assert.strictEqual(cbRes.dayNumber, 2);

    const shareRes = await handleTelegramUpdate({
      update_id: 991003,
      message: {
        chat: { id: 999888777 },
        from: { id: 999888777 },
        text: 'Day 2 Algebra Equations\nhttps://youtu.be/alg2Day2Vid?si=sharexyz',
      },
    });
    assert.strictEqual(shareRes.action, 'tg_adm_video_saved');
    assert.deepStrictEqual(shareRes.appliedHours, [1]);

    // 6. All logged-in Class 10 TNSB students immediately see Day 2 Hour 1 YouTube URL
    const stuTpl = await fetch(`http://127.0.0.1:${port}/api/edu/tuto/template?track=class_10&board=TNSB&day=2`).then((r) => r.json());
    assert.strictEqual(stuTpl.schedule.is_admin_customized, true);
    assert.strictEqual(stuTpl.schedule.sessions[0].youtube_url, 'https://www.youtube.com/watch?v=alg2Day2Vid');
    assert.strictEqual(stuTpl.schedule.sessions[0].topic_title, 'Day 2 Algebra Equations');

    // Audit now reports Day 2 Hour 1 complete (Hours 2..8 remaining)
    const auditAfter = await fetch(`http://127.0.0.1:${port}/api/tuto/admin/missing-videos`).then((r) => r.json());
    assert.strictEqual(auditAfter.courses[0].missingHours.includes(1), false);
    assert.strictEqual(auditAfter.courses[0].missingHours.length, 7);

    console.log('✅ One-Day-Before Admin Telegram Alert, Share-Link Parser & Live Sync assertions passed!');
  } finally {
    pool.query = origQuery;
    axios.post = origAxiosPost;
    if (origTgToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = origTgToken;
    if (origTgAdmin === undefined) delete process.env.TELEGRAM_CHAT_ID;
    else process.env.TELEGRAM_CHAT_ID = origTgAdmin;
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testTestoBankingSecureCbtAndAdminAiStudio() {
  const http = require('http');
  const axios = require('axios');
  const app = require('../app');
  const { pool } = require('../db');
  const { getExamPatternForTrack } = require('../services/testoCbtService');
  const { handleTelegramUpdate } = require('../services/telegramBotService');

  // 1. Track pattern check (LKG through Banking / NEET / TNPSC)
  assert.strictEqual(getExamPatternForTrack('lkg').negativeMark, 0);
  assert.strictEqual(getExamPatternForTrack('banking').positiveMark, 1.0);
  assert.strictEqual(getExamPatternForTrack('banking').negativeMark, 0.25);
  assert.strictEqual(getExamPatternForTrack('neet').positiveMark, 4.0);
  assert.strictEqual(getExamPatternForTrack('neet').negativeMark, 1.0);
  assert.strictEqual(getExamPatternForTrack('tnpsc_4').negativeMark, 0);

  const origQuery = pool.query;
  const origAxiosPost = axios.post;
  const origAxiosGet = axios.get;
  const origTgToken = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';

  const dayExamsDb = new Map();
  const cbtSessionsDb = new Map();
  const alertLogsDb = new Set();
  const tgSessionsDb = new Map();
  const adhocCoursesDb = new Map();
  const testSeriesDb = new Map();
  const testSeriesItemsDb = new Map();
  const adminResourcesDb = new Map();
  const tutoDayPlansDb = new Map();
  const tutoProgressDb = new Set();
  const tgSent = [];
  const tgDocs = [];
  let seqId = 100;

  axios.get = async (url, cfg) => {
    const u = String(url);
    if (u.includes('youtube.com/oembed')) {
      return { data: { title: 'Mock YouTube Class Video', author_name: 'AISOLOGY Mentor' } };
    }
    if (u.includes('api.telegram.org/file/bot')) {
      return {
        data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        headers: { 'content-type': 'image/jpeg' },
      };
    }
    if (u.startsWith('http://127.0.0.1') || u.startsWith('http://localhost')) {
      return origAxiosGet(url, cfg);
    }
    return {
      data: '<title>Shortcut Tricks for Percentages & Profit</title><meta property="og:description" content="Quick exam tips shared via social media" />',
      headers: { 'content-type': 'text/html' },
    };
  };

  axios.post = async (url, payload, cfg) => {
    const u = String(url);
    if (u.includes('generativelanguage.googleapis.com')) {
      const sampleQs = [
        {
          section: 'Quantitative Aptitude',
          difficulty: 'Medium',
          question_en: 'If CP = 400 and SP = 500, what is profit percentage?',
          question_ta: 'அடக்க விலை 400, விற்பனை விலை 500 எனில் லாப சதவீதம் என்ன?',
          options: { A: '20%', B: '25%', C: '30%', D: '15%' },
          options_ta: { A: '20%', B: '25%', C: '30%', D: '15%' },
          correct_option: 'B',
          explanation_en: 'Profit = 100 on 400 = 25%.',
          explanation_ta: 'லாபம் = 100/400 = 25%.',
          book_source_ref: 'Quantitative Aptitude Ch. 11',
        },
        {
          section: 'Reasoning Ability',
          difficulty: 'Easy',
          question_en: 'Find the next number in 2, 6, 12, 20, 30, ?',
          question_ta: '2, 6, 12, 20, 30, ? அடுத்த எண் எது?',
          options: { A: '40', B: '42', C: '44', D: '46' },
          options_ta: { A: '40', B: '42', C: '44', D: '46' },
          correct_option: 'B',
          explanation_en: 'Differences increase by 2 (+4,+6,+8,+10,+12 -> 42).',
          explanation_ta: 'வித்தியாசம் +4,+6,+8,+10,+12 = 42.',
          book_source_ref: 'Banking Reasoning Ch. 1',
        },
      ];
      return {
        data: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      title: 'AI Percentage Shortcuts & Practice Pack',
                      examTitle: 'IBPS PO Day 2 Quantitative Speed CBT',
                      examTitleTa: 'வங்கித் தேர்வு நாள் 2 கணித வேகப் பயிற்சி',
                      topic_title: 'Percentage & Profit Fast Shortcuts',
                      topic_title_ta: 'சதவீதம் மற்றும் லாபம் விரைவு வழிகள்',
                      micro_note: 'Remember x/y fraction shortcuts for quick CBT solving.',
                      syllabusScope: 'Profit & Loss, Percentage, Ratio & Simple Interest',
                      summary_en: 'Fast fraction-to-percentage conversion shortcuts for exams.',
                      summary_ta: 'தேர்வுகளுக்கான விரைவு பின்ன-சதவீத வழிகள்.',
                      notes_markdown: '# Key Takeaways\n- 1/4 = 25%\n- 1/5 = 20%',
                      oneLiners: [
                        { en: 'Profit % = (Profit / CP) x 100', ta: 'லாப % = (லாபம் / அடக்க விலை) x 100' },
                        { en: '1/8 equals 12.5% in speed math', ta: 'வேக கணிதத்தில் 1/8 = 12.5%' },
                      ],
                      mcqs: sampleQs,
                      questions: sampleQs,
                      hours: Array.from({ length: 8 }, (_, idx) => ({
                        hourNumber: idx + 1,
                        subject: idx % 2 === 0 ? 'Quantitative Aptitude' : 'Reasoning Ability',
                        topic_title: `Module ${idx + 1}: Concept Mastery`,
                        micro_note: `Core takeaway for Hour ${idx + 1}`,
                      })),
                    }),
                  },
                ],
              },
            },
          ],
        },
      };
    }
    if (u.includes('api.telegram.org/bot')) {
      if (u.endsWith('/sendDocument')) tgDocs.push({ url: u, size: payload ? payload.length : 0 });
      else if (u.endsWith('/sendMessage')) tgSent.push(payload);
      else if (u.endsWith('/getFile')) return { data: { ok: true, result: { file_path: 'photos/mock_note.jpg' } } };
      return { data: { ok: true, result: { message_id: tgSent.length + tgDocs.length } } };
    }
    return origAxiosPost(url, payload, cfg);
  };

  pool.query = async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE IF NOT EXISTS') || q.includes('ALTER TABLE IF EXISTS') || q.includes('CREATE INDEX IF NOT EXISTS')) {
      return { rows: [], rowCount: 0 };
    }
    if (q.includes('FROM public.profiles') && q.includes('gemini_api_key')) {
      return { rows: [{ gemini_api_key: 'admin-gemini-test-key' }] };
    }
    if (q.includes('FROM public.profiles') && q.includes("role, '')) = 'admin'")) {
      return { rows: [{ chat_id: '999888777', phone: '9486335870', full_name: 'Admin Lead' }] };
    }
    if (q.includes('FROM public.edu_family_learners') && q.includes('next_day')) {
      return { rows: [{ track_key: 'banking', school_board: 'ALL', next_day: 2, learner_count: 3 }] };
    }
    if (q.includes('FROM public.edu_family_learners') && q.includes('WHERE family_phone = $1')) {
      return {
        rows: [
          { learner_key: 'child_lkg', learner_name: 'Kavya', track_key: 'lkg', school_board: 'TNSB', course_id: 'lkg- foundational', unlocked_day: 4, is_active: true },
          { learner_key: 'primary', learner_name: 'Primary Scholar', track_key: 'banking', school_board: 'ALL', course_id: 'banking-ibps', unlocked_day: 2, is_active: false },
        ],
      };
    }
    if (q.includes('FROM public.testo_course_day_exams')) {
      const dayNum = Number(params[0]);
      const keys = Array.isArray(params[1]) ? params[1] : [params[1]];
      const rows = [];
      for (const [, row] of dayExamsDb.entries()) {
        if (Number(row.day_number) === dayNum && keys.includes(row.course_id)) rows.push(row);
      }
      return { rows };
    }
    if (q.includes('INSERT INTO public.testo_course_day_exams')) {
      const [
        course_id, track_key, school_board, day_number, hour_number,
        exam_title, exam_title_ta, subject, syllabus_scope, exam_pattern,
        duration_minutes, positive_mark, negative_mark, passing_pct,
        strict_cbt, max_violations, shuffle_questions, shuffle_options,
        allow_calculator, youtube_url, notes_url, questionsJson, ai_generated, updated_by,
        securityConfigJson, google_form_url, socialLinksJson,
      ] = params;
      const row = {
        course_id,
        track_key,
        school_board,
        day_number: Number(day_number),
        hour_number: Number(hour_number),
        exam_title,
        exam_title_ta,
        subject,
        syllabus_scope,
        exam_pattern,
        duration_minutes: Number(duration_minutes),
        positive_mark: Number(positive_mark),
        negative_mark: Number(negative_mark),
        passing_pct: Number(passing_pct),
        strict_cbt: Boolean(strict_cbt),
        max_violations: Number(max_violations),
        shuffle_questions: Boolean(shuffle_questions),
        shuffle_options: Boolean(shuffle_options),
        allow_calculator: Boolean(allow_calculator),
        youtube_url,
        notes_url,
        questions: JSON.parse(questionsJson),
        ai_generated: Boolean(ai_generated),
        updated_by,
        updated_at: new Date().toISOString(),
        security_config: securityConfigJson ? JSON.parse(securityConfigJson) : {},
        google_form_url: google_form_url || '',
        social_links: socialLinksJson ? JSON.parse(socialLinksJson) : [],
      };
      dayExamsDb.set(`${course_id}:${day_number}:${hour_number}`, row);
      return { rows: [row] };
    }
    if (q.includes('INSERT INTO public.testo_cbt_sessions')) {
      const isSeries = q.includes("'series'");
      const [
        session_token, user_phone, learner_key, user_name, course_id, track_key, school_board,
        day_number, hour_number, exam_title, strict_cbt, max_violations, duration_seconds,
        positive_mark, negative_mark, passing_pct, allow_calculator, youtube_url,
        questionSnapshotJson, started_at, expires_at, securityConfigJson,
        series_id, series_item_id,
      ] = params;
      const row = {
        session_token, user_phone, learner_key, user_name, course_id, track_key, school_board,
        day_number: Number(day_number), hour_number: Number(hour_number), exam_title,
        strict_cbt: Boolean(strict_cbt), max_violations: Number(max_violations),
        duration_seconds: Number(duration_seconds), positive_mark: Number(positive_mark),
        negative_mark: Number(negative_mark), passing_pct: Number(passing_pct),
        allow_calculator: Boolean(allow_calculator), youtube_url,
        question_snapshot: JSON.parse(questionSnapshotJson),
        responses: {}, violation_log: [], violation_count: 0,
        status: 'in_progress', started_at, expires_at, score_summary: {},
        security_config: securityConfigJson ? JSON.parse(securityConfigJson) : {},
        session_kind: isSeries ? 'series' : 'hourly',
        series_id: series_id || null,
        series_item_id: series_item_id || '',
      };
      cbtSessionsDb.set(session_token, row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.edu_adhoc_courses')) {
      return { rows: [...adhocCoursesDb.values()] };
    }
    if (q.includes('INSERT INTO public.edu_adhoc_courses')) {
      const [
        track_key, course_id, label, short_label, academic_class, board_default, board_locked,
        domain, category, portal_tag, qbank_category, marks_right, marks_wrong,
        description, syllabusUnitsJson, is_published, updated_by,
      ] = params;
      const row = {
        track_key, course_id, label, short_label, academic_class, board_default,
        board_locked: Boolean(board_locked), domain, category, portal_tag, qbank_category,
        marks_right: Number(marks_right), marks_wrong: Number(marks_wrong),
        description, syllabus_units: syllabusUnitsJson ? JSON.parse(syllabusUnitsJson) : [],
        is_published: Boolean(is_published), updated_by, updated_at: new Date().toISOString(),
      };
      adhocCoursesDb.set(track_key, row);
      return { rows: [row] };
    }
    if (q.includes('DELETE FROM public.edu_adhoc_courses')) {
      adhocCoursesDb.delete(String(params[0]));
      return { rowCount: 1, rows: [] };
    }
    if (q.includes('FROM public.edu_test_series_items i') && q.includes('JOIN public.edu_test_series s')) {
      const item = testSeriesItemsDb.get(String(params[0]));
      const ser = item ? testSeriesDb.get(String(item.series_id)) : null;
      return { rows: item ? [{ ...item, ser_track_key: ser?.track_key, ser_title_en: ser?.title_en, ser_title_ta: ser?.title_ta }] : [] };
    }
    if (q.includes('SELECT questions FROM public.edu_test_series_items')) {
      const item = testSeriesItemsDb.get(String(params[0]));
      return { rows: item ? [{ questions: item.questions }] : [] };
    }
    if (q.includes('FROM public.edu_test_series_items')) {
      return { rows: [...testSeriesItemsDb.values()] };
    }
    if (q.includes('DELETE FROM public.edu_test_series_items')) {
      const item = testSeriesItemsDb.get(String(params[0]));
      testSeriesItemsDb.delete(String(params[0]));
      return { rows: item ? [{ series_id: item.series_id }] : [] };
    }
    if (q.includes('INSERT INTO public.edu_test_series_items')) {
      const id = String(++seqId);
      const [
        series_id, test_number, title_en, title_ta, syllabus_scope, subject_filter, bookRefs,
        unlock_date, duration_minutes, question_count, positive_mark, negative_mark, passing_pct,
        track_key, strict_cbt, max_violations, shuffle_questions, shuffle_options, allow_calculator,
        secJson, youtube_url, qsJson, ai_generated, is_published, google_form_url,
      ] = params;
      const row = {
        id, series_id: String(series_id), test_number: Number(test_number), title_en, title_ta,
        syllabus_scope, subject_filter, book_references: bookRefs, unlock_date,
        duration_minutes: Number(duration_minutes), question_count: Number(question_count),
        positive_mark: Number(positive_mark), negative_mark: Number(negative_mark), passing_pct: Number(passing_pct),
        track_key, strict_cbt: Boolean(strict_cbt), max_violations: Number(max_violations),
        shuffle_questions: Boolean(shuffle_questions), shuffle_options: Boolean(shuffle_options),
        allow_calculator: Boolean(allow_calculator), security_config: secJson ? JSON.parse(secJson) : {},
        youtube_url, questions: JSON.parse(qsJson || '[]'), ai_generated: Boolean(ai_generated),
        is_published: Boolean(is_published), google_form_url: google_form_url || '',
      };
      testSeriesItemsDb.set(id, row);
      return { rows: [row] };
    }
    if (q.includes('UPDATE public.edu_test_series_items')) {
      return { rows: [...testSeriesItemsDb.values()].slice(0, 1) };
    }
    if (q.includes('FROM public.edu_test_series WHERE id::text = $1')) {
      const ser = testSeriesDb.get(String(params[0]));
      return { rows: ser ? [ser] : [] };
    }
    if (q.includes('FROM public.edu_test_series')) {
      return { rows: [...testSeriesDb.values()] };
    }
    if (q.includes('INSERT INTO public.edu_test_series')) {
      const id = String(++seqId);
      const [series_code, track_key, school_board, series_type, title_en, title_ta, description, schedule_start, is_published, updated_by] = params;
      const row = {
        id, series_code, track_key, school_board, series_type, title_en, title_ta, description,
        total_tests: 0, schedule_start, is_published: Boolean(is_published), is_admin_created: true,
        updated_by, updated_at: new Date().toISOString(),
      };
      testSeriesDb.set(id, row);
      return { rows: [row] };
    }
    if (q.includes('UPDATE public.edu_test_series')) {
      const ser = testSeriesDb.get(String(params[0]));
      return { rows: ser ? [ser] : [] };
    }
    if (q.includes('DELETE FROM public.edu_test_series')) {
      testSeriesDb.delete(String(params[0]));
      return { rowCount: 1, rows: [] };
    }
    if (q.includes('INSERT INTO public.edu_admin_resources')) {
      const id = String(++seqId);
      const [
        track_key, school_board, day_number, hour_number, series_item_id, target_app, resource_kind,
        title, url, image_data_url, notes, ai_summary_en, ai_summary_ta, ai_notes_markdown,
        studyPayloadJson, is_published, updated_by,
      ] = params;
      const row = {
        id, track_key, school_board, day_number: Number(day_number), hour_number: Number(hour_number),
        series_item_id, target_app, resource_kind, title, url, image_data_url, notes,
        ai_summary_en, ai_summary_ta, ai_notes_markdown,
        study_payload: studyPayloadJson ? JSON.parse(studyPayloadJson) : null,
        is_published: Boolean(is_published), updated_by, updated_at: new Date().toISOString(),
      };
      adminResourcesDb.set(id, row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.edu_admin_resources WHERE id::text = $1')) {
      const r = adminResourcesDb.get(String(params[0]));
      return { rows: r ? [r] : [] };
    }
    if (q.includes('FROM public.edu_admin_resources')) {
      const trackArg = String(params[0] || '');
      return { rows: [...adminResourcesDb.values()].filter((r) => !trackArg || r.track_key === trackArg) };
    }
    if (q.includes('DELETE FROM public.edu_admin_resources')) {
      adminResourcesDb.delete(String(params[0]));
      return { rowCount: 1, rows: [] };
    }
    if (q.includes('tuto_day_plans')) {
      if (q.includes('INSERT') || q.includes('UPDATE')) {
        const key = `${params[0] || ''}:${params[1] || ''}`;
        const row = { course_id: params[0], day_number: Number(params[1] || 1), sessions_json: params[4] ? JSON.parse(params[4]) : [] };
        tutoDayPlansDb.set(key, row);
        return { rows: [row] };
      }
      return { rows: [...tutoDayPlansDb.values()] };
    }
    if (q.includes('tuto_session_progress')) {
      if (q.includes('INSERT')) {
        tutoProgressDb.add(`${params[0]}:${params[1]}:${params[2]}:${params[3]}`);
        return { rows: [{ session_number: params[3] }] };
      }
      return { rows: [{ session_number: 1 }] };
    }
    if (q.includes('DISTINCT ON (hour_number)') && q.includes('FROM public.testo_cbt_sessions')) {
      const [phoneArg, learnerArg, trackArg, dayArg] = params;
      const out = [];
      for (const s of cbtSessionsDb.values()) {
        if (s.user_phone !== String(phoneArg) || s.status === 'in_progress') continue;
        if (s.learner_key !== String(learnerArg) || s.track_key !== String(trackArg) || Number(s.day_number) !== Number(dayArg)) continue;
        out.push(s);
      }
      return { rows: out };
    }
    if (q.includes('FROM public.testo_cbt_sessions') && q.includes('WHERE session_token')) {
      const s = cbtSessionsDb.get(String(params[0]));
      return { rows: s ? [s] : [] };
    }
    if (q.includes('FROM public.testo_cbt_sessions') && q.includes("status <> 'in_progress'")) {
      const phoneArg = String(params[0] || '');
      const hasTrack = q.includes('track_key = $2');
      const hasLearner = q.includes('learner_key = $');
      const trackArg = hasTrack ? String(params[1] || '') : '';
      const learnerArg = hasLearner ? String(params[hasTrack ? 2 : 1] || '') : '';
      const out = [];
      for (const s of cbtSessionsDb.values()) {
        if (s.user_phone !== phoneArg || s.status === 'in_progress') continue;
        if (hasTrack && s.track_key !== trackArg) continue;
        if (hasLearner && s.learner_key !== learnerArg) continue;
        out.push(s);
      }
      return { rows: out };
    }
    if (q.includes('UPDATE public.testo_cbt_sessions') && q.includes('violation_count')) {
      const s = cbtSessionsDb.get(String(params[0]));
      if (s) { s.violation_count = Number(params[1]); s.violation_log = JSON.parse(params[2]); }
      return { rowCount: s ? 1 : 0, rows: [] };
    }
    if (q.includes('UPDATE public.testo_cbt_sessions') && q.includes('submitted_at')) {
      const s = cbtSessionsDb.get(String(params[0]));
      if (s) {
        s.responses = JSON.parse(params[1]);
        s.status = params[2];
        s.score_summary = JSON.parse(params[3]);
      }
      return { rowCount: s ? 1 : 0, rows: [] };
    }
    if (q.includes('UPDATE public.testo_cbt_sessions') && q.includes('SET responses')) {
      const s = cbtSessionsDb.get(String(params[0]));
      if (s) s.responses = JSON.parse(params[1]);
      return { rowCount: s ? 1 : 0, rows: [] };
    }
    if (q.includes('FROM public.tuto_admin_telegram_alerts')) {
      const k = `${params[0]}:${params[1]}:${params[2]}:${params[3]}`;
      return { rows: alertLogsDb.has(k) ? [{ id: 1 }] : [] };
    }
    if (q.includes('INSERT INTO public.tuto_admin_telegram_alerts')) {
      alertLogsDb.add(`${params[0]}:${params[1]}:${params[2]}:${params[5]}`);
      return { rows: [{ id: 1 }] };
    }
    if (q.includes('UPDATE public.tuto_admin_tg_sessions SET draft_payload')) {
      const s = tgSessionsDb.get(String(params[0])) || { chat_id: String(params[0]), track_key: 'class_10', school_board: 'TNSB', day_number: 1, hour_index: 1 };
      s.draft_payload = JSON.parse(params[1] || '{}');
      tgSessionsDb.set(String(params[0]), s);
      return { rows: [s], rowCount: 1 };
    }
    if (q.includes('INSERT INTO public.tuto_admin_tg_sessions')) {
      const [cid, admin_phone, target_app, track_key, school_board, course_id, day_number, hour_index] = params;
      const prev = tgSessionsDb.get(String(cid));
      const row = { chat_id: String(cid), admin_phone, target_app, track_key, school_board, course_id, day_number: Number(day_number), hour_index: Number(hour_index), draft_payload: prev?.draft_payload || {} };
      tgSessionsDb.set(String(cid), row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.tuto_admin_tg_sessions')) {
      const s = tgSessionsDb.get(String(params[0]));
      return { rows: s ? [s] : [] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 2. Admin generates AI CBT exam + YouTube solution URL for Banking Day 2 Hour 1
    const aiGen = await fetch(`http://127.0.0.1:${port}/api/testo/admin/day-plan/ai-generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        track: 'banking',
        board: 'ALL',
        dayNumber: 2,
        hourNumber: 1,
        subject: 'Quantitative & Reasoning',
        youtubeUrl: 'https://youtu.be/testoSolV11',
        questionCount: 2,
      }),
    }).then((r) => r.json());
    assert.strictEqual(aiGen.success, true);
    assert.strictEqual(aiGen.question_count, 2);

    // 3. Logged-in student sees the newly published CBT & explainer video
    const sched = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=banking&board=ALL&day=2`).then((r) => r.json());
    assert.strictEqual(sched.slots[0].has_custom_questions, true);
    assert.strictEqual(sched.slots[0].youtube_url, 'https://youtu.be/testoSolV11');

    // 4. Start Secure CBT Session — NEVER exposes correct_option or explanation before submit!
    const started = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', track: 'banking', board: 'ALL', dayNumber: 2, hourNumber: 1 }),
    }).then((r) => r.json());
    assert.strictEqual(started.success, true);
    assert.ok(started.session_token.startsWith('cbt_'));
    assert.strictEqual(started.exam.strict_cbt, true);
    assert.strictEqual(started.exam.negative_mark, 0.25);
    assert.strictEqual(started.questions[0].correct_option, undefined, 'Security breach: correct_option leaked before submit!');
    assert.strictEqual(started.questions[0].explanation_en, undefined, 'Security breach: explanation leaked before submit!');

    // 5. Proctoring violations accumulate and trigger auto-submit flag on 3rd strike
    const v1 = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/violation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: started.session_token, violation_type: 'tab_switch' }),
    }).then((r) => r.json());
    assert.strictEqual(v1.should_auto_submit, false);
    await fetch(`http://127.0.0.1:${port}/api/testo/cbt/violation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: started.session_token, violation_type: 'window_blur' }),
    });
    const v3 = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/violation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: started.session_token, violation_type: 'copy_shortcut' }),
    }).then((r) => r.json());
    assert.strictEqual(v3.should_auto_submit, true);

    // 6. Server-side submit grades responses (finding the real randomized correct option on Q0 and wrong on Q1)
    const snap = cbtSessionsDb.get(started.session_token).question_snapshot;
    const q0Correct = snap[0].correct_option;
    const q1Wrong = q0Correct === 'A' ? (snap[1].correct_option === 'B' ? 'C' : 'B') : (snap[1].correct_option === 'A' ? 'D' : 'A');

    const submitted = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_token: started.session_token,
        reason: 'violation_auto_submit',
        responses: {
          0: { answer: q0Correct, status: 'ANSWERED', time_ms: 8000 },
          1: { answer: q1Wrong, status: 'ANSWERED', time_ms: 9000 },
        },
      }),
    }).then((r) => r.json());
    assert.strictEqual(submitted.success, true);
    assert.strictEqual(submitted.status, 'auto_submitted_violation');
    assert.strictEqual(submitted.score_summary.correct_count, 1);
    assert.strictEqual(submitted.score_summary.wrong_count, 1);
    assert.strictEqual(submitted.score_summary.negative_marks_deducted, 0.25);
    assert.strictEqual(submitted.score_summary.net_marks, 0.75);
    assert.strictEqual(submitted.score_summary.proctor_status, 'flagged');
    assert.strictEqual(submitted.youtube_url, 'https://youtu.be/testoSolV11');
    assert.strictEqual(submitted.review[0].correct_option, q0Correct);

    // 7. One-Day-Before TestO alert + Admin Telegram share-link updates Hour 2 explainer video
    const tgAlert = await fetch(`http://127.0.0.1:${port}/api/testo/admin/check-missing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: false }),
    }).then((r) => r.json());
    assert.strictEqual(tgAlert.alertedCount, 1);

    await handleTelegramUpdate({
      update_id: 992001,
      callback_query: { id: 'tcb1', from: { id: 999888777 }, message: { chat: { id: 999888777 } }, data: 'tadm_p:banking:ALL:2:2' },
    });
    const vidUpd = await handleTelegramUpdate({
      update_id: 992002,
      message: { chat: { id: 999888777 }, from: { id: 999888777 }, text: 'Reasoning Syllogism Shortcuts https://youtu.be/testoHr2Vid' },
    });
    assert.strictEqual(vidUpd.action, 'tg_testo_video_saved');

    const schedAfter = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=banking&board=ALL&day=2`).then((r) => r.json());
    assert.strictEqual(schedAfter.slots[1].youtube_url, 'https://www.youtube.com/watch?v=testoHr2Vid');

    // 8. Lower-class default Open Practice Mode (LKG has strict_cbt=false, zero violation auto-submit, open_practice scorecard)
    const lkgSched = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=lkg&board=TNSB&day=1`).then((r) => r.json());
    assert.strictEqual(lkgSched.slots[0].strict_cbt, false);
    assert.strictEqual(lkgSched.slots[0].enforce_fullscreen, false);
    assert.strictEqual(lkgSched.slots[0].block_copy_paste, false);
    assert.strictEqual(lkgSched.slots[0].track_tab_switches, false);

    const lkgStart = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', track: 'lkg', board: 'TNSB', dayNumber: 1, hourNumber: 1 }),
    }).then((r) => r.json());
    assert.strictEqual(lkgStart.exam.strict_cbt, false);
    assert.strictEqual(lkgStart.exam.security.enforce_fullscreen, false);

    const lkgViol = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/violation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: lkgStart.session_token, violation_type: 'tab_switch' }),
    }).then((r) => r.json());
    assert.strictEqual(lkgViol.proctoring_disabled, true);
    assert.strictEqual(lkgViol.should_auto_submit, false);

    const lkgSubmit = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: lkgStart.session_token, responses: {} }),
    }).then((r) => r.json());
    assert.strictEqual(lkgSubmit.score_summary.proctor_status, 'open_practice');

    // 9. Admin overrides: (a) Disable security on Banking Day 2 Hour 3, (b) Enable partial security on Class 5 AI Generate, (c) Telegram tadm_sec: toggle
    const bankingOpenSave = await fetch(`http://127.0.0.1:${port}/api/testo/admin/day-plan/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        track: 'banking',
        board: 'ALL',
        dayNumber: 2,
        hourNumber: 3,
        examTitle: 'Open Drill Hour 3',
        subject: 'Speed Math',
        strictCbt: false,
        enforceFullscreen: false,
        blockCopyPaste: false,
        trackTabSwitches: false,
      }),
    }).then((r) => r.json());
    assert.strictEqual(bankingOpenSave.success, true);
    const bankingAfterOpen = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=banking&board=ALL&day=2`).then((r) => r.json());
    assert.strictEqual(bankingAfterOpen.slots[2].strict_cbt, false);
    assert.strictEqual(bankingAfterOpen.slots[0].strict_cbt, true);

    const c5StrictAi = await fetch(`http://127.0.0.1:${port}/api/testo/admin/day-plan/ai-generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        track: 'class_5',
        board: 'TNSB',
        dayNumber: 1,
        hourNumber: 1,
        subject: 'Olympiad Math',
        questionCount: 2,
        strictCbt: true,
        enforceFullscreen: true,
        blockCopyPaste: true,
        trackTabSwitches: false,
        maxViolations: 4,
      }),
    }).then((r) => r.json());
    assert.strictEqual(c5StrictAi.success, true);
    const c5Sched = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=class_5&board=TNSB&day=1`).then((r) => r.json());
    assert.strictEqual(c5Sched.slots[0].strict_cbt, true);
    assert.strictEqual(c5Sched.slots[0].enforce_fullscreen, true);
    assert.strictEqual(c5Sched.slots[0].block_copy_paste, true);
    assert.strictEqual(c5Sched.slots[0].track_tab_switches, false);

    const tgSecFlip = await handleTelegramUpdate({
      update_id: 992003,
      callback_query: { id: 'tcb_sec1', from: { id: 999888777 }, message: { chat: { id: 999888777 } }, data: 'tadm_sec:banking:ALL:2:3' },
    });
    assert.strictEqual(tgSecFlip.action, 'tg_testo_sec_toggled');
    assert.strictEqual(tgSecFlip.strictCbt, true);

    // 10. Selected Profile + Course schedule sync & strict course/profile history filtering
    const profSched = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?phone=9876543210&learnerKey=child_lkg`).then((r) => r.json());
    assert.strictEqual(profSched.track.key, 'lkg');
    assert.strictEqual(profSched.day_number, 4);
    assert.strictEqual(profSched.family_learners.length, 2);

    const bankingHist = await fetch(`http://127.0.0.1:${port}/api/testo/history?phone=9876543210&track=banking&learnerKey=primary`).then((r) => r.json());
    assert.strictEqual(bankingHist.history.length, 1);
    assert.strictEqual(bankingHist.history[0].track_key, 'banking');
    assert.strictEqual(bankingHist.summary.attempts, 1);

    const lkgHist = await fetch(`http://127.0.0.1:${port}/api/testo/history?phone=9876543210&track=lkg&learnerKey=primary`).then((r) => r.json());
    assert.strictEqual(lkgHist.history.length, 1);
    assert.strictEqual(lkgHist.history[0].track_key, 'lkg');

    const emptyChildHist = await fetch(`http://127.0.0.1:${port}/api/testo/history?phone=9876543210&track=lkg&learnerKey=child_lkg`).then((r) => r.json());
    assert.strictEqual(emptyChildHist.history.length, 0);
    assert.strictEqual(emptyChildHist.summary.attempts, 0);

    // 11. Per-hour completion badge + Review Scorecard endpoint (locks in_progress, returns submitted review) + board_locked & term_options
    assert.strictEqual(profSched.board_locked, false);
    assert.strictEqual(profSched.supported_boards.length, 3);
    assert.ok(Array.isArray(profSched.term_options) && profSched.term_options.length >= 3);

    const bankingWithAttempt = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=banking&board=ALL&day=2&phone=9876543210&learnerKey=primary`).then((r) => r.json());
    assert.strictEqual(bankingWithAttempt.board_locked, true);
    assert.strictEqual(bankingWithAttempt.supported_boards.length, 1);
    assert.strictEqual(bankingWithAttempt.day_completed_hours, 1);
    assert.strictEqual(bankingWithAttempt.slots[0].attempt.session_token, started.session_token);
    assert.strictEqual(bankingWithAttempt.slots[0].attempt.net_marks, 0.75);
    assert.strictEqual(bankingWithAttempt.slots[1].attempt, null);

    const reviewOk = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/review/${started.session_token}`).then((r) => r.json());
    assert.strictEqual(reviewOk.success, true);
    assert.strictEqual(reviewOk.youtube_url, 'https://youtu.be/testoSolV11');
    assert.strictEqual(reviewOk.review[0].correct_option, q0Correct);

    const activeUnfinished = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', track: 'banking', board: 'ALL', dayNumber: 2, hourNumber: 2 }),
    }).then((r) => r.json());
    const reviewBlockedRes = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/review/${activeUnfinished.session_token}`);
    assert.strictEqual(reviewBlockedRes.status, 400);

    // 12. TuTo <-> TestO Closed-Loop Integrity, Separate Test Series, Ad-Hoc Courses, Media AI Studio + Telegram PDF Delivery
    assert.ok(bankingWithAttempt.integrity_summary && bankingWithAttempt.integrity_summary.cbt_completed_hours >= 1);
    assert.ok(bankingWithAttempt.slots[0].tuto_link && bankingWithAttempt.slots[0].tuto_link.tuto_completed === true);

    const syncRes = await fetch(`http://127.0.0.1:${port}/api/testo/admin/sync-from-tuto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track: 'banking', board: 'ALL', dayNumber: 2 }),
    }).then((r) => r.json());
    assert.strictEqual(syncRes.success, true);

    // Ad-Hoc Course create + reflect on /courses, /testo/schedule, /360/exam/catalog + delete
    const courseRes = await fetch(`http://127.0.0.1:${port}/api/testo/admin/course/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Spoken English Pro', category: 'Custom / Special', boardDefault: 'ALL' }),
    }).then((r) => r.json());
    assert.strictEqual(courseRes.success, true);
    const adhocKey = courseRes.catalog_entry?.key || courseRes.track_key;
    assert.ok(adhocKey);
    const coursesList = await fetch(`http://127.0.0.1:${port}/api/testo/courses`).then((r) => r.json());
    assert.ok(coursesList.courses.some((c) => c.key === adhocKey && c.is_adhoc === true));
    const catalog360 = await fetch(`http://127.0.0.1:${port}/api/360/exam/catalog`).then((r) => r.json());
    assert.ok(catalog360.tracks.some((c) => c.key === adhocKey));

    // Separate Test Series + AI Paper + Strict Course Filtering + Start/Submit/Review
    const serSave = await fetch(`http://127.0.0.1:${port}/api/testo/admin/series/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackKey: 'banking', title: 'SBI Clerk Weekend Series', seriesType: 'mock_series', isPublished: true }),
    }).then((r) => r.json());
    assert.strictEqual(serSave.success, true);
    const seriesId = serSave.series.id;

    const itemAi = await fetch(`http://127.0.0.1:${port}/api/testo/admin/series/item/ai-generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seriesId, trackKey: 'banking', testTitle: 'Speed Arithmetic Mega Paper', questionCount: 2, strictCbt: false }),
    }).then((r) => r.json());
    assert.strictEqual(itemAi.success, true);
    const seriesItemId = itemAi.item.id;

    const bankingWithSeries = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=banking&board=ALL&day=2&phone=9876543210`).then((r) => r.json());
    assert.ok(Array.isArray(bankingWithSeries.separate_series) && bankingWithSeries.separate_series.some((s) => String(s.id) === String(seriesId)));
    const lkgShouldHideBankingSeries = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?track=lkg&board=TNSB&day=1`).then((r) => r.json());
    assert.ok(!lkgShouldHideBankingSeries.separate_series.some((s) => String(s.id) === String(seriesId)));

    const startSeries = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', track: 'banking', board: 'ALL', seriesItemId }),
    }).then((r) => r.json());
    assert.strictEqual(startSeries.success, true);
    assert.strictEqual(startSeries.questions.length, 2);

    // Universal Media + AI Studio (Facebook link + Google Form -> all_in_one + Binary PDF + Print)
    const mediaGen = await fetch(`http://127.0.0.1:${port}/api/testo/admin/resource/ai-generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        track: 'banking',
        board: 'ALL',
        dayNumber: 2,
        hourNumber: 2,
        outputMode: 'all_in_one',
        sourceUrl: 'https://www.facebook.com/watch/?v=99887766',
        googleFormUrl: 'https://docs.google.com/forms/d/e/testForm123/viewform',
      }),
    }).then((r) => r.json());
    assert.strictEqual(mediaGen.success, true);
    assert.ok(mediaGen.resource && mediaGen.resource.id);

    const pdfResp = await fetch(`http://127.0.0.1:${port}/api/testo/resources/${mediaGen.resource.id}/pdf`);
    assert.strictEqual(pdfResp.status, 200);
    const pdfBuf = Buffer.from(await pdfResp.arrayBuffer());
    assert.ok(pdfBuf.toString('ascii', 0, 8).startsWith('%PDF-1.4'));

    const printHtml = await fetch(`http://127.0.0.1:${port}/api/testo/resources/${mediaGen.resource.id}/print`).then((r) => r.text());
    assert.ok(printHtml.includes('Profit %') || printHtml.includes('AISOLOGY'));

    // Telegram Admin Flow: /addcourse, Facebook URL capture, Publish all_in_one (sends PDF), and Photo capture
    const tgAddCourse = await handleTelegramUpdate({
      update_id: 992010,
      message: { chat: { id: 999888777 }, text: '/addcourse Vedic Maths Mastery' },
    });
    assert.strictEqual(tgAddCourse.action, 'tg_addcourse_saved');

    const tgFbShare = await handleTelegramUpdate({
      update_id: 992011,
      message: { chat: { id: 999888777 }, text: 'https://www.facebook.com/share/r/12345abc/' },
    });
    assert.strictEqual(tgFbShare.action, 'tg_adm_media_captured');

    const tgPubAll = await handleTelegramUpdate({
      update_id: 992012,
      callback_query: { id: 'tcb_pub_all', from: { id: 999888777 }, message: { chat: { id: 999888777 } }, data: 'admd_pub:all_in_one' },
    });
    assert.strictEqual(tgPubAll.action, 'tg_admd_ai_published');
    assert.ok(tgDocs.length >= 1);

    const tgPhotoShare = await handleTelegramUpdate({
      update_id: 992013,
      message: {
        chat: { id: 999888777 },
        caption: 'Geometry Theorem Notes',
        photo: [{ file_id: 'small_1' }, { file_id: 'large_99' }],
      },
    });
    assert.strictEqual(tgPhotoShare.action, 'tg_adm_photo_captured');

    // Cleanup checks
    const delSer = await fetch(`http://127.0.0.1:${port}/api/testo/admin/series/${seriesId}`, { method: 'DELETE' }).then((r) => r.json());
    assert.strictEqual(delSer.success, true);
    const delCourse = await fetch(`http://127.0.0.1:${port}/api/testo/admin/course/${adhocKey}`, { method: 'DELETE' }).then((r) => r.json());
    assert.strictEqual(delCourse.success, true);

    console.log('✅ TestO Banking/NTA Secure CBT, Configurable Security Toggles, Per-Hour Completion, Review API, Term Jump, Board Lock, Closed-Loop Integrity, Separate Series, Ad-Hoc Courses, Media AI Studio & Telegram PDF assertions passed!');
  } finally {
    pool.query = origQuery;
    axios.post = origAxiosPost;
    axios.get = origAxiosGet;
    if (origTgToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = origTgToken;
    await new Promise((resolve) => server.close(resolve));
  }
}

(async () => {
  testGuestAiQuota();
  testOnboardingAndTelegramRules();
  testCanonicalRoleResolutionAndWorkflowSync();
  await testTelegramFirstTimeOnlyGuard();
  await testOneTapZeroInputWhatsApp();
  await testGeoAndPinSecurityEndpoints();
  await testGeminiOnboardingAndBilingualGuide();
  await testEducationOsEndpointsAndMastery();
  await testEducationV4ShankarSpoonFeedAndTelemetry();
  await testEducationV5AcademicCalendarUnlockAndTelegramAlerts();
  await testRegisteredUserModeSwitchAndNoRepeatOnboarding();
  await testFamilyLearnersAndAdaptiveTutoTemplate();
  await testAdminHourlyPlanAndGeminiAiSync();
  await testAdminOneDayBeforeTelegramReminderAndShareLinks();
  await testTestoBankingSecureCbtAndAdminAiStudio();
})().catch((err) => {
  console.error('❌ Portal API test failed:', err);
  process.exit(1);
});
