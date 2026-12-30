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
    assert.strictEqual(typeof dash.hours_done_today, 'number');
    assert.strictEqual(typeof dash.required_hours, 'number');
    assert.ok(dash.required_hours >= 1);
    assert.strictEqual(typeof dash.due_revision_count, 'number');
    assert.ok(Array.isArray(dash.family_learners));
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
    if (q.includes('FROM public.edu_family_learners') && q.includes('AND learner_key = $2')) {
      const targetLk = String(params[1] || 'primary');
      const allRows = [
        { learner_key: 'child_lkg', learner_name: 'Kavya', track_key: 'lkg', school_board: 'TNSB', course_id: 'lkg-foundational', unlocked_day: 4, is_active: true },
        { learner_key: 'primary', learner_name: 'Primary Scholar', track_key: 'banking', school_board: 'ALL', course_id: 'banking-ibps', unlocked_day: 2, is_active: false },
      ];
      return { rows: allRows.filter((r) => r.learner_key === targetLk) };
    }
    if (q.includes('FROM public.edu_family_learners') && q.includes('WHERE family_phone = $1')) {
      return {
        rows: [
          { learner_key: 'child_lkg', learner_name: 'Kavya', track_key: 'lkg', school_board: 'TNSB', course_id: 'lkg-foundational', unlocked_day: 4, is_active: true },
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

async function testStudentDayOneSameDayCapacityAndAdminAlerts() {
  const http = require('http');
  const axios = require('axios');
  const app = require('../app');
  const { pool } = require('../db');
  const { ONBOARDING_SCHEMA } = require('../services/onboardingFlowService');
  const { handleTelegramUpdate } = require('../services/telegramBotService');

  const origQuery = pool.query;
  const origAxiosPost = axios.post;
  const origTgToken = process.env.TELEGRAM_BOT_TOKEN;
  const origTgAdmin = process.env.TELEGRAM_CHAT_ID;
  process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
  process.env.TELEGRAM_CHAT_ID = '999888777';

  // Full course catalog available directly inside Student onboarding
  const stuRole = ONBOARDING_SCHEMA.roles.find((r) => r.id === 'student');
  assert.ok(stuRole && stuRole.dropdown && stuRole.dropdown.options.length >= 25, 'Student role must expose full course list');

  const profilesDb = new Map([
    ['9876500011', { id: 501, phone: '9876500011', full_name: 'Ananya Scholar', role: 'student', hub_category: 'student', pincode: '600001', district: 'Chennai', state: 'Tamil Nadu', telegram_chat_id: '777111222' }],
  ]);
  const studentEduProfiles = new Map();
  const familyLearnersDb = new Map();
  const dayProgressSet = new Set();
  const cbtSessionsDb = new Map();
  const adminAlertsDb = [];
  const alertReadsSet = new Set();
  const tgMessages = [];
  let seqAlertId = 100;

  axios.post = async (url, payload, cfg) => {
    const u = String(url);
    if (u.includes('api.telegram.org/bot')) {
      if (u.endsWith('/sendMessage')) tgMessages.push(payload);
      return { data: { ok: true, result: { message_id: tgMessages.length } } };
    }
    return origAxiosPost(url, payload, cfg);
  };

  pool.query = async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE') || q.includes('ALTER TABLE') || q.includes('CREATE INDEX')) {
      return { rows: [], rowCount: 0 };
    }
    if (q.includes('FROM staff_roles') || q.includes('FROM public.staff_roles') || q.includes('FROM tn_pincodes') || q.includes('FROM edu_question_bank') || q.includes('FROM public.gameo_balances') || q.includes('FROM public.tuto_student_test_results')) {
      return { rows: [] };
    }
    if (q.includes('FROM families') && q.includes('WHERE head_phone')) {
      const pRow = profilesDb.get('9876500011');
      return { rows: [{ id: 801, head_phone: '9876500011', family_name: 'Ananya Scholar', active_hub: pRow?.active_hub || 'student', pincode: '600001', district: 'Chennai', state: 'Tamil Nadu' }] };
    }
    if (q.includes('INSERT INTO families')) {
      return { rows: [{ id: 801, head_phone: '9876500011', family_name: 'Ananya Scholar' }] };
    }
    if (q.includes('FROM family_members')) {
      return { rows: [{ id: 901, family_id: 801, member_name: 'Ananya Scholar', is_primary: true, academic_class: studentEduProfiles.get('9876500011')?.academic_class || 'neet' }] };
    }
    if (q.includes('INSERT INTO users') || q.includes('FROM contacts') || q.includes('UPDATE contacts') || q.includes('UPDATE family_members') || q.includes('UPDATE public.family_members')) {
      return { rows: [{ id: 501, phone_number: '9876500011' }] };
    }
    if (q.includes('SELECT onboarding_answers FROM profiles')) {
      const row = profilesDb.get('9876500011');
      return { rows: row ? [{ onboarding_answers: row.onboarding_answers || {} }] : [] };
    }
    if (q.includes('UPDATE profiles SET') && q.includes('onboarding_completed')) {
      const p = String(params[0] || '9876500011').replace(/\D/g, '').slice(-10);
      const row = profilesDb.get(p) || { id: 501, phone: p };
      row.onboarding_completed = true;
      row.onboarding_answers = params[1] ? JSON.parse(params[1]) : {};
      row.main_category = params[2] || 'Student';
      row.active_hub = params[3] || 'student';
      row.default_module = params[4] || '/tuto';
      row.role = 'student';
      profilesDb.set(p, row);
      return { rows: [row] };
    }
    if (q.includes('UPDATE profiles SET')) {
      const row = profilesDb.get('9876500011');
      return { rows: row ? [row] : [] };
    }
    if (q.includes('FROM profiles') && (q.includes('phone') || q.includes('ANY'))) {
      const row = profilesDb.get('9876500011');
      return { rows: row ? [row] : [] };
    }
    // Admin & profiles lookups
    if (q.includes('SELECT DISTINCT telegram_chat_id') && q.includes('FROM public.profiles')) {
      return { rows: [{ telegram_chat_id: '777111222' }] };
    }
    if (q.includes('FROM public.profiles') && q.includes("role, '')) = 'admin'")) {
      return { rows: [{ chat_id: '999888777', phone: '9486335870', full_name: 'Admin' }] };
    }
    if (q.includes('SELECT') && q.includes('FROM public.profiles')) {
      const p = String(params[0] || '9876500011').replace(/\D/g, '').slice(-10);
      const row = profilesDb.get(p);
      return { rows: row ? [row] : [] };
    }
    if (q.includes('FROM public.tuto_student_profiles') && q.includes('WHERE user_phone = $1')) {
      const sp = studentEduProfiles.get(String(params[0]));
      return { rows: sp ? [sp] : [] };
    }
    if (q.includes('INSERT INTO public.tuto_student_profiles')) {
      const p = String(params[0]);
      const prev = studentEduProfiles.get(p) || {
        user_phone: p, full_name: 'Ananya Scholar', academic_class: 'class_10', school_board: 'TNSB',
        exam_goal: 'class_10', active_course_id: 'school-std-10', unlocked_day: 1, daily_target_minutes: 60, current_streak: 0, total_xp: 0,
      };
      if (q.includes('unlocked_day = 1')) prev.unlocked_day = 1;
      if (params[2]) prev.academic_class = String(params[2]);
      if (params[3]) prev.school_board = String(params[3]);
      if (q.includes('futuristic_ambition') && params[5]) prev.active_course_id = String(params[5]);
      else if (params[4]) prev.active_course_id = String(params[4]);
      studentEduProfiles.set(p, prev);
      return { rows: [prev] };
    }
    if (q.includes('UPDATE public.tuto_student_profiles') && q.includes('exam_goal')) {
      const p = String(params[0]);
      const prev = studentEduProfiles.get(p) || { user_phone: p, unlocked_day: 1 };
      if (params[1]) prev.exam_goal = String(params[1]);
      if (params[3] === true) prev.unlocked_day = 1;
      studentEduProfiles.set(p, prev);
      return { rows: [prev] };
    }
    if (q.includes('UPDATE public.tuto_student_profiles') && q.includes('unlocked_day = GREATEST')) {
      const p = String(params[0]);
      const prev = studentEduProfiles.get(p) || { user_phone: p, unlocked_day: 1 };
      prev.unlocked_day = Math.max(Number(prev.unlocked_day || 1), Number(params[1] || 1));
      studentEduProfiles.set(p, prev);
      return { rows: [prev] };
    }
    if (q.includes('INSERT INTO public.edu_family_learners')) {
      const hasLiteralPrimary = q.includes("'primary'");
      const p = String(params[0]);
      const lk = hasLiteralPrimary ? 'primary' : String(params[1] || 'primary');
      const existing = familyLearnersDb.get(`${p}:${lk}`);
      const nextUnlock = q.includes('unlocked_day = CASE') ? (existing?.unlocked_day || 1) : (q.includes('unlocked_day = 1') ? 1 : (existing?.unlocked_day || 1));
      const row = {
        family_phone: p,
        learner_key: lk,
        learner_name: String((hasLiteralPrimary ? params[1] : params[2]) || 'Primary'),
        track_key: String((hasLiteralPrimary ? params[2] : params[3]) || existing?.track_key || 'neet'),
        school_board: String((hasLiteralPrimary ? params[3] : params[4]) || existing?.school_board || 'NCERT'),
        course_id: String((hasLiteralPrimary ? params[4] : params[5]) || existing?.course_id || 'entrance-neet'),
        unlocked_day: nextUnlock,
        is_active: true,
      };
      familyLearnersDb.set(`${p}:${lk}`, row);
      return { rows: [row] };
    }
    if (q.includes('UPDATE public.edu_family_learners') && q.includes('unlocked_day')) {
      const p = String(params[0]);
      const lk = String(params[1] || 'primary');
      const row = familyLearnersDb.get(`${p}:${lk}`);
      const targetUnlock = Number(params[3] ?? params[2] ?? 1);
      if (row) {
        row.unlocked_day = Math.max(Number(row.unlocked_day || 1), Number.isFinite(targetUnlock) ? targetUnlock : 1);
        if (params[2]) row.course_id = String(params[2]);
      }
      return { rows: row ? [row] : [] };
    }
    if (q.includes('FROM public.edu_family_learners') && q.includes('AND learner_key = $2')) {
      const p = String(params[0]);
      const lk = String(params[1] || 'primary');
      const row = familyLearnersDb.get(`${p}:${lk}`);
      return { rows: row ? [row] : [] };
    }
    if (q.includes('FROM public.edu_family_learners') && q.includes('WHERE family_phone = $1')) {
      const p = String(params[0]);
      const rows = [];
      for (const [k, v] of familyLearnersDb.entries()) {
        if (k.startsWith(`${p}:`)) rows.push(v);
      }
      return { rows };
    }
    if (q.includes('INSERT INTO public.tuto_student_day_progress')) {
      const p = String(params[0]);
      const cid = String(params[1]);
      const dayN = Number(params[2]);
      dayProgressSet.add(`${p}:${cid}:${dayN}`);
      return { rows: [{ day_number: dayN }] };
    }
    if (q.includes('FROM public.tuto_student_day_progress')) {
      const p = String(params[0]);
      const cid = params[1] ? String(params[1]) : '';
      const rows = [];
      for (const item of dayProgressSet) {
        const [ip, icid, iday] = item.split(':');
        if (ip === p && (!cid || icid === cid)) rows.push({ day_number: Number(iday) });
      }
      if (q.includes('COUNT(*)')) return { rows: [{ days_done: rows.length }] };
      return { rows };
    }
    if (q.includes('FROM public.tuto_session_progress')) {
      return { rows: [] };
    }
    if (q.includes('INSERT INTO public.testo_cbt_sessions')) {
      const [
        session_token, user_phone, learner_key, user_name, course_id, track_key, school_board,
        day_number, hour_number, exam_title, strict_cbt, max_violations, duration_seconds,
        positive_mark, negative_mark, passing_pct, allow_calculator, youtube_url,
        questionSnapshotJson, started_at, expires_at, securityConfigJson,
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
        session_kind: 'hourly',
      };
      cbtSessionsDb.set(session_token, row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.testo_cbt_sessions') && q.includes('WHERE session_token')) {
      const s = cbtSessionsDb.get(String(params[0]));
      return { rows: s ? [s] : [] };
    }
    if (q.includes('UPDATE public.testo_cbt_sessions') && q.includes('submitted_at')) {
      const s = cbtSessionsDb.get(String(params[0]));
      if (s) {
        s.responses = JSON.parse(params[1]);
        s.status = params[2];
        s.score_summary = JSON.parse(params[3]);
      }
      return { rowCount: 1, rows: [] };
    }
    // Admin broadcast alerts & reads
    if (q.includes('INSERT INTO public.edu_admin_broadcast_alerts')) {
      const row = {
        id: ++seqAlertId,
        title: params[0],
        message: params[1],
        priority: params[2],
        target_track: params[3],
        target_module: params[4],
        action_url: params[5],
        sent_by: params[6],
        is_active: true,
        expires_at: params[7],
        created_at: new Date().toISOString(),
      };
      adminAlertsDb.unshift(row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.edu_admin_broadcast_alerts')) {
      const targetTrack = String(params[0] || 'ALL').toLowerCase();
      const phoneArg = String(params[2] || '');
      const filtered = adminAlertsDb
        .filter((a) => a.is_active && (a.target_track === 'ALL' || a.target_track.toLowerCase() === targetTrack))
        .map((a) => ({ ...a, is_read: phoneArg ? alertReadsSet.has(`${a.id}:${phoneArg}`) : false }));
      return { rows: filtered };
    }
    if (q.includes('SELECT alert_id FROM public.edu_alert_reads')) {
      const pArg = String(params[0] || '');
      const outRows = [];
      for (const item of alertReadsSet) {
        const [aid, ph] = item.split(':');
        if (ph === pArg) outRows.push({ alert_id: Number(aid) });
      }
      return { rows: outRows };
    }
    if (q.includes('INSERT INTO public.edu_alert_reads')) {
      alertReadsSet.add(`${Number(params[0])}:${String(params[1])}`);
      return { rowCount: 1, rows: [] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // A. New student registers WITHOUT role_id -> defaults 'student', picks course ('neet'), starts on Day 1
    const onbRes = await fetch(`http://127.0.0.1:${port}/api/auth/onboarding/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876500011',
        full_name: 'Ananya Scholar',
        pincode: '600001',
        selections: { academic_class: 'neet', exam_goal: 'neet_jee', medium: 'english' },
      }),
    }).then((r) => r.json());
    assert.strictEqual(onbRes.success, true);
    assert.strictEqual(onbRes.effective_role_id, 'student');
    assert.strictEqual(onbRes.unlocked_day, 1);
    assert.strictEqual(onbRes.selected_track, 'neet');

    const dash1 = await fetch(`http://127.0.0.1:${port}/api/edu/dashboard?phone=9876500011`).then((r) => r.json());
    assert.strictEqual(dash1.unlocked_day, 1);
    assert.strictEqual(dash1.student.exam_goal, 'neet');
    assert.strictEqual(dash1.next_lesson.day_number, 1);

    // B. TestO sequential Day 1 -> Day 2 -> Day 3 SAME-DAY capacity unlock
    const d2LockCheck = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?phone=9876500011&track=neet&day=2`).then((r) => r.json());
    assert.strictEqual(d2LockCheck.unlocked_day, 1);
    assert.strictEqual(d2LockCheck.day_locked, true);

    const d2Blocked = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876500011', track: 'neet', dayNumber: 2, hourNumber: 1 }),
    });
    assert.strictEqual(d2Blocked.status, 403);
    const d2BlockedBody = await d2Blocked.json();
    assert.strictEqual(d2BlockedBody.code, 'DAY_LOCKED');

    // Finish Day 1 Hour 8 Full-Day Grand CBT with passing answers -> immediately unlocks Day 2 SAME DAY
    const d1h8 = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876500011', track: 'neet', dayNumber: 1, hourNumber: 8 }),
    }).then((r) => r.json());
    assert.strictEqual(d1h8.success, true);

    const snap1 = cbtSessionsDb.get(d1h8.session_token).question_snapshot;
    const ans1 = Object.fromEntries(snap1.map((q, i) => [i, { answer: q.correct_option, status: 'ANSWERED', time_ms: 6000 }]));
    const d1Sub = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: d1h8.session_token, reason: 'user_submit', responses: ans1 }),
    }).then((r) => r.json());
    assert.strictEqual(d1Sub.success, true);
    assert.strictEqual(d1Sub.day_unlock.unlocked_next, true);
    assert.strictEqual(d1Sub.day_unlock.unlocked_day, 2);
    assert.strictEqual(d1Sub.day_unlock.same_day_capacity_unlock, true);

    // Same calendar day: student finishes Day 2 Hour 8 -> immediately unlocks Day 3!
    const d2h8 = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876500011', track: 'neet', dayNumber: 2, hourNumber: 8 }),
    }).then((r) => r.json());
    assert.strictEqual(d2h8.success, true);

    const snap2 = cbtSessionsDb.get(d2h8.session_token).question_snapshot;
    const ans2 = Object.fromEntries(snap2.map((q, i) => [i, { answer: q.correct_option, status: 'ANSWERED', time_ms: 6000 }]));
    const d2Sub = await fetch(`http://127.0.0.1:${port}/api/testo/cbt/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_token: d2h8.session_token, reason: 'user_submit', responses: ans2 }),
    }).then((r) => r.json());
    assert.strictEqual(d2Sub.day_unlock.unlocked_day, 3);

    const d3Open = await fetch(`http://127.0.0.1:${port}/api/testo/schedule?phone=9876500011&track=neet&day=3`).then((r) => r.json());
    assert.strictEqual(d3Open.unlocked_day, 3);
    assert.strictEqual(d3Open.day_locked, false);

    // C. Admin Broadcast Alert across All Modules + Telegram /alert
    const sentAlert = await fetch(`http://127.0.0.1:${port}/api/edu/admin/alerts/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'NEET Grand Mock at 6 PM',
        message: 'Join today full syllabus live CBT paper on TestO.',
        priority: 'urgent',
        target_track: 'ALL',
        send_telegram: true,
      }),
    }).then((r) => r.json());
    assert.strictEqual(sentAlert.success, true);
    assert.ok(Number(sentAlert.telegram_notified_count || sentAlert.telegram_sent || 0) >= 1);

    const eduAlerts = await fetch(`http://127.0.0.1:${port}/api/edu/alerts?phone=9876500011&track=neet`).then((r) => r.json());
    const testoAlerts = await fetch(`http://127.0.0.1:${port}/api/testo/alerts?phone=9876500011&track=neet`).then((r) => r.json());
    const dashAlerts = await fetch(`http://127.0.0.1:${port}/api/edu/dashboard?phone=9876500011`).then((r) => r.json());
    assert.strictEqual(eduAlerts.alerts[0].title, 'NEET Grand Mock at 6 PM');
    assert.strictEqual(testoAlerts.alerts[0].title, 'NEET Grand Mock at 6 PM');
    assert.strictEqual(dashAlerts.latest_admin_alert.title, 'NEET Grand Mock at 6 PM');
    assert.ok(eduAlerts.unread_count >= 1);

    await fetch(`http://127.0.0.1:${port}/api/testo/alerts/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876500011', markAll: true }),
    });
    const afterRead = await fetch(`http://127.0.0.1:${port}/api/edu/alerts?phone=9876500011&track=neet`).then((r) => r.json());
    assert.strictEqual(afterRead.unread_count, 0);

    const tgCmd = await handleTelegramUpdate({
      update_id: 993001,
      message: { chat: { id: 999888777 }, text: '/alert Holiday Notice | Tomorrow morning revision starts 6 AM' },
    });
    assert.strictEqual(tgCmd.action, 'tg_admin_alert_sent');

    console.log('✅ Student Default -> Course Selection -> Day 1 Start, Same-Day Capacity Unlock & All-Module Admin Alerts assertions passed!');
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

async function testSiaToolboxRoleAiLinksLettersMilkFlowerLiveSync() {
  const http = require('http');
  const dns = require('dns').promises;
  const axios = require('axios');
  const app = require('../app');
  const { pool } = require('../db');

  const origQuery = pool.query;
  const origAxiosPost = axios.post;
  const origAxiosGet = axios.get;
  const origDnsLookup = dns.lookup;
  const origEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_API_KEYS: process.env.GEMINI_API_KEYS,
    META_MODEL_API_KEY: process.env.META_MODEL_API_KEY,
    BASETEN_API_KEY: process.env.BASETEN_API_KEY,
  };

  process.env.GEMINI_API_KEY = 'AIzaEnvSingleServerKey999';
  process.env.GEMINI_API_KEYS = 'AIzaEnvPoolKey111,AIzaEnvPoolKey222';
  process.env.META_MODEL_API_KEY = 'meta-admin-test-token';
  process.env.BASETEN_API_KEY = 'baseten-admin-test-token';

  const profilesMap = new Map([
    ['9876599900', { phone: '9876599900', full_name: 'Selvam Dairy User', role: 'student', gemini_api_key: '' }],
    ['9000011111', { phone: '9000011111', full_name: 'Raja Milk Vendor', role: 'user', gemini_api_key: '' }],
    ['9486335870', { phone: '9486335870', full_name: 'Admin Lead', role: 'admin', gemini_api_key: '' }],
  ]);
  const lettersDb = new Map();
  const partiesDb = new Map();
  const ratesDb = new Map();
  const entriesDb = new Map();
  const paymentsDb = [];
  const calledAiUrls = [];
  let seq = 1;

  dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  axios.get = async (url, cfg) => {
    const u = String(url);
    if (u.includes('news.google.com/rss')) {
      return {
        data: '<rss><channel><item><title>NEET &amp; TNPSC Study Revision Update</title><link>https://example.org/news1</link><pubDate>Tue, 30 Dec 2026</pubDate><description>Key study announcement for students.</description></item></channel></rss>',
      };
    }
    if (u.includes('example.org/article')) {
      return {
        headers: { 'content-type': 'text/html; charset=utf-8' },
        data: Buffer.from('<html><head><title>Solar Energy Study Brief</title></head><body><h1>Solar Physics</h1><p>Photovoltaic panels convert sunlight into DC electricity efficiently.</p></body></html>'),
      };
    }
    return origAxiosGet(url, cfg);
  };

  axios.post = async (url, body, cfg) => {
    const u = String(url);
    calledAiUrls.push({ url: u, model: body?.model || '' });
    if (u.includes('api.meta.ai')) {
      // Simulate Meta 503 for admin so it tests Baseten + Env Gemini Pool rotation cleanly
      const err = new Error('Meta temp busy');
      err.response = { status: 503 };
      throw err;
    }
    if (u.includes('inference.baseten.co')) {
      return { data: { choices: [{ message: { content: 'Admin Baseten Super AI Answer: Verified by Baseten Muse Open.' } }] } };
    }
    if (u.includes('generativelanguage.googleapis.com')) {
      if (u.includes('key=AIzaEnvPoolKey111')) {
        const err = new Error('Pool key 1 quota');
        err.response = { status: 429 };
        throw err;
      }
      return {
        data: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: body?.contents?.[0]?.parts?.[0]?.text?.includes('LETTER')
                      ? 'Date: 2026-12-30\n\nFrom:\nSelvam Dairy User\n\nTo:\nThe Principal\n\nSubject: Medical Leave Request\n\nRespected Sir,\nPlease grant me leave for 2 days.\n\nYours faithfully,\nSelvam'
                      : `Personal/Pool Gemini Response (${u.includes('AIzaUserPersonal') ? 'USER_OWN_KEY' : 'ENV_POOL_KEY_2'})`,
                  },
                ],
              },
            },
          ],
        },
      };
    }
    return origAxiosPost(url, body, cfg);
  };

  pool.query = async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE') || q.includes('ALTER TABLE') || q.includes('CREATE INDEX')) {
      return { rows: [], rowCount: 0 };
    }
    if (q.includes('SELECT gemini_api_key FROM profiles')) {
      const arg = JSON.stringify(params).replace(/\D/g, ' ');
      for (const [ph, pr] of profilesMap.entries()) {
        if (arg.includes(ph) && pr.gemini_api_key) return { rows: [{ gemini_api_key: pr.gemini_api_key }] };
      }
      return { rows: [] };
    }
    if (q.includes('SELECT full_name FROM public.profiles')) {
      const raw = String(params[0] || '').replace(/%/g, '');
      const pr = profilesMap.get(raw);
      return { rows: pr ? [{ full_name: pr.full_name }] : [] };
    }
    if (q.includes('FROM public.edu_current_affairs_feed')) {
      return { rows: [] };
    }
    if (q.includes('INSERT INTO public.sia_letters')) {
      const id = seq++;
      const row = {
        id,
        user_phone: params[0],
        category: params[1],
        letter_type: params[2],
        language: params[3],
        subject: params[4],
        recipient: params[5],
        sender_name: params[6],
        sender_address: params[7],
        body_text: params[8],
        meta_json: JSON.parse(params[9] || '{}'),
        created_at: new Date().toISOString(),
      };
      lettersDb.set(id, row);
      return { rows: [row] };
    }
    if (q.includes('UPDATE public.sia_letters')) {
      const id = Number(params[0]);
      const row = lettersDb.get(id);
      if (!row) return { rows: [] };
      if (params[1]) row.subject = params[1];
      if (params[2] !== undefined) row.body_text = params[2];
      return { rows: [row] };
    }
    if (q.includes('SELECT * FROM public.sia_letters WHERE id::text = $1')) {
      const row = lettersDb.get(Number(params[0]));
      return { rows: row ? [row] : [] };
    }
    if (q.includes('FROM public.sia_letters')) {
      return { rows: [...lettersDb.values()].filter((l) => l.user_phone === params[0]) };
    }
    if (q.includes('INSERT INTO public.sia_commodity_parties')) {
      const id = seq++;
      const row = {
        id,
        vendor_phone: params[0],
        commodity_type: params[1],
        vendor_role: params[2],
        party_name: params[3],
        party_phone: params[4],
        unit_label: params[5],
        default_rate: params[6],
        default_session: params[7],
        notes: params[8],
        is_active: true,
      };
      partiesDb.set(id, row);
      return { rows: [row] };
    }
    if (q.includes('SELECT * FROM public.sia_commodity_parties WHERE id::text = $1')) {
      const row = partiesDb.get(Number(params[0]));
      return { rows: row ? [row] : [] };
    }
    if (q.includes('FROM public.sia_commodity_parties')) {
      return {
        rows: [...partiesDb.values()].filter(
          (p) => p.vendor_phone === params[0] && p.commodity_type === params[1] && p.is_active
        ),
      };
    }
    if (q.includes('INSERT INTO public.sia_commodity_daily_rates')) {
      const k = `${params[0]}:${params[1]}:${params[2]}:${params[3]}`;
      const row = { vendor_phone: params[0], commodity_type: params[1], entry_date: params[2], session: params[3], rate_per_unit: Number(params[4]) };
      ratesDb.set(k, row);
      return { rows: [row] };
    }
    if (q.includes('FROM public.sia_commodity_daily_rates') && q.includes('entry_date = $3::date')) {
      const kExact = `${params[0]}:${params[1]}:${params[2]}:${params[3]}`;
      const kAll = `${params[0]}:${params[1]}:${params[2]}:all`;
      const hit = ratesDb.get(kExact) || ratesDb.get(kAll);
      return { rows: hit ? [hit] : [] };
    }
    if (q.includes('FROM public.sia_commodity_daily_rates')) {
      return { rows: [...ratesDb.values()].filter((r) => r.vendor_phone === params[0] && r.commodity_type === params[1]) };
    }
    if (q.includes('INSERT INTO public.sia_commodity_entries')) {
      const id = seq++;
      const row = {
        id,
        vendor_phone: params[0],
        party_id: Number(params[1]),
        party_phone: params[2],
        commodity_type: params[3],
        vendor_role: params[4],
        entry_date: params[5],
        session: params[6],
        quantity: Number(params[7]),
        unit_label: params[8],
        rate_per_unit: params[9],
        amount: Number(params[10]),
        quality_note: params[11],
        source: params[12],
        is_rate_locked: Boolean(params[13]),
      };
      entriesDb.set(id, row);
      return { rows: [row] };
    }
    if (q.includes('UPDATE public.sia_commodity_entries')) {
      const [vPhone, cType, rate, dFrom, dTo, cSess] = params;
      const updated = [];
      for (const e of entriesDb.values()) {
        if (
          e.vendor_phone === vPhone &&
          e.commodity_type === cType &&
          e.entry_date >= dFrom &&
          e.entry_date <= dTo &&
          (cSess === 'all' || e.session === cSess) &&
          !e.is_rate_locked
        ) {
          e.rate_per_unit = Number(rate);
          e.amount = Number((e.quantity * Number(rate)).toFixed(2));
          updated.push(e);
        }
      }
      return { rows: updated };
    }
    if (q.includes('FROM public.sia_commodity_entries e') && q.includes('e.party_phone = $1')) {
      const [custPhone, cType, dFrom, dTo] = params;
      const rows = [...entriesDb.values()]
        .filter((e) => e.commodity_type === cType && e.entry_date >= dFrom && e.entry_date <= dTo && (e.party_phone === custPhone || (e.vendor_phone === custPhone && e.source === 'self')))
        .map((e) => ({ ...e, party_name: partiesDb.get(e.party_id)?.party_name || '', vendor_name: profilesMap.get(e.vendor_phone)?.full_name || 'Vendor' }));
      return { rows };
    }
    if (q.includes('FROM public.sia_commodity_entries e')) {
      const [vPhone, cType, dFrom, dTo] = params;
      return {
        rows: [...entriesDb.values()]
          .filter((e) => e.vendor_phone === vPhone && e.commodity_type === cType && e.entry_date >= dFrom && e.entry_date <= dTo)
          .map((e) => ({ ...e, party_name: partiesDb.get(e.party_id)?.party_name || '' })),
      };
    }
    if (q.includes('FROM public.sia_commodity_entries') && q.includes('WHERE party_id = $1')) {
      const [pid, dFrom, dTo] = params;
      return { rows: [...entriesDb.values()].filter((e) => e.party_id === Number(pid) && e.entry_date >= dFrom && e.entry_date <= dTo) };
    }
    if (q.includes('INSERT INTO public.sia_commodity_payments')) {
      const row = { id: seq++, vendor_phone: params[0], party_id: Number(params[1]), party_phone: params[2], commodity_type: params[3], payment_date: params[4], amount: Number(params[5]), mode: params[6], note: params[7] };
      paymentsDb.push(row);
      return { rows: [row] };
    }
    if (q.includes('COALESCE(SUM(amount), 0)')) {
      const [custPhone, cType] = params;
      const tot = paymentsDb.filter((p) => p.commodity_type === cType && p.party_phone === custPhone).reduce((a, b) => a + b.amount, 0);
      return { rows: [{ paid_total: tot }] };
    }
    if (q.includes('FROM public.sia_commodity_payments') && q.includes('WHERE party_id = $1')) {
      return { rows: paymentsDb.filter((p) => p.party_id === Number(params[0])) };
    }
    if (q.includes('FROM public.sia_commodity_payments')) {
      return { rows: paymentsDb.filter((p) => p.vendor_phone === params[0] && p.commodity_type === params[1]) };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. Role-split AI checks
    const blockedNoKey = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876599900', query: 'What is Newton second law?', mode: 'doubt' }),
    }).then((r) => r.json());
    assert.strictEqual(blockedNoKey.needs_gemini_key, true);
    assert.strictEqual(calledAiUrls.length, 0, 'Non-admin without key must NOT burn Admin Meta/Baseten/Env pool');

    // Add user's personal Gemini key to their profile -> now SIA ToolBox runs via THEIR key
    profilesMap.get('9876599900').gemini_api_key = 'AIzaUserPersonalTestKey123456';
    const userOwnOk = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876599900', url: 'https://example.org/article', mode: 'summary' }),
    }).then((r) => r.json());
    assert.strictEqual(userOwnOk.success, true);
    assert.strictEqual(userOwnOk.ai_tier, 'user_profile_gemini');
    assert.ok(userOwnOk.reply.includes('USER_OWN_KEY'));
    assert.strictEqual(userOwnOk.fetched_url_meta.title, 'Solar Energy Study Brief');

    // SSRF protection: local URL blocked cleanly
    const ssrfTry = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876599900', url: 'http://127.0.0.1:8080/internal', mode: 'summary' }),
    }).then((r) => r.json());
    assert.strictEqual(ssrfTry.success, false);

    // Admin caller uses Meta -> Baseten -> All .env Gemini keys pool!
    const admSt = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/status?phone=9486335870`).then((r) => r.json());
    assert.strictEqual(admSt.is_admin, true);
    assert.ok(admSt.env_gemini_pool_count >= 2);
    const admAsk = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9486335870', query: 'Generate daily summary note', mode: 'detailed' }),
    }).then((r) => r.json());
    assert.strictEqual(admAsk.success, true);
    assert.ok(admAsk.reply.includes('Baseten'));

    // 2. News of the Day
    const newsRes = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/news?refresh=1`).then((r) => r.json());
    assert.strictEqual(newsRes.status, 'success');
    assert.ok(newsRes.articles.length >= 1);

    // 3. Letter Generator + Edit + A4 PDF
    const letterRes = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/letter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9876599900',
        category: 'official',
        letterType: 'leave',
        senderName: 'Selvam',
        recipientName: 'The Principal',
        subject: 'Medical Leave',
        keyPoints: '2 days fever',
      }),
    }).then((r) => r.json());
    assert.strictEqual(letterRes.success, true);
    assert.ok(letterRes.pdf_url.includes('/pdf'));

    const letterPdf = await fetch(`http://127.0.0.1:${port}${letterRes.pdf_url}`);
    assert.strictEqual(letterPdf.status, 200);
    const letterBuf = Buffer.from(await letterPdf.arrayBuffer());
    assert.ok(letterBuf.toString('ascii', 0, 8).startsWith('%PDF-1.4'));

    // 4. Milk & Flower Vendor + Real-Time Customer Sync + Delayed Rate Calculation + Separate PDF Bills
    const pUser = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/party`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', commodityType: 'milk', partyName: 'Selvam Farm', partyPhone: '9876599900', unitLabel: 'Litre' }),
    }).then((r) => r.json());
    const pNonUser = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/party`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', commodityType: 'milk', partyName: 'Muthammal NonApp', partyPhone: '', unitLabel: 'Litre' }),
    }).then((r) => r.json());
    assert.strictEqual(pUser.success, true);
    assert.strictEqual(pNonUser.success, true);

    // Connect customer SSE live stream BEFORE vendor enters quantities
    const sseAbort = new AbortController();
    const sseResp = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/stream?phone=9876599900`, { signal: sseAbort.signal });
    const sseReader = sseResp.body.getReader();
    await sseReader.read(); // consume initial connected frame

    // Vendor logs Milk BEFORE fixing rate (rate pending!)
    await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/entry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', partyId: pUser.party.id, commodityType: 'milk', entryDate: '2026-12-28', session: 'morning', quantity: 12.5 }),
    });
    const sseChunk = await sseReader.read();
    const sseText = Buffer.from(sseChunk.value).toString('utf8');
    assert.ok(sseText.includes('commodity_sync') && sseText.includes('12.5'), 'Customer must receive live SSE push immediately when vendor saves litres!');
    await sseReader.cancel().catch(() => {});
    sseAbort.abort();

    await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/entry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', partyId: pUser.party.id, commodityType: 'milk', entryDate: '2026-12-29', session: 'evening', quantity: 7.5 }),
    });
    await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/entry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', partyId: pNonUser.party.id, commodityType: 'milk', entryDate: '2026-12-28', session: 'morning', quantity: 10 }),
    });

    // Customer checks account immediately -> sees 20 Litres, Rate Pending
    const custBeforeRate = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/my-account?phone=9876599900&commodity=milk&from=2026-12-01&to=2026-12-31`).then((r) => r.json());
    assert.strictEqual(custBeforeRate.summary.total_quantity, 20);
    assert.strictEqual(custBeforeRate.summary.vendor_synced_count, 2);
    assert.strictEqual(custBeforeRate.summary.pending_rate_entries, 2);

    // After some days: Vendor sets Milk rate ₹42/Litre -> recalculates ALL entries & syncs!
    const rateOut = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/rate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', commodityType: 'milk', dateFrom: '2026-12-28', dateTo: '2026-12-30', session: 'all', ratePerUnit: 42 }),
    }).then((r) => r.json());
    assert.strictEqual(rateOut.recalculated_entries, 3);

    const custAfterRate = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/my-account?phone=9876599900&commodity=milk&from=2026-12-01&to=2026-12-31`).then((r) => r.json());
    assert.strictEqual(custAfterRate.summary.gross_amount, 840);
    assert.strictEqual(custAfterRate.summary.pending_rate_entries, 0);

    // Separate Bill & PDF per customer/supplier (User & Non-App User)
    const billUserPdf = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/bill/${pUser.party.id}/pdf?from=2026-12-01&to=2026-12-31`);
    const billNonPdf = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/bill/${pNonUser.party.id}/pdf?from=2026-12-01&to=2026-12-31`);
    assert.strictEqual(billUserPdf.status, 200);
    assert.strictEqual(billNonPdf.status, 200);
    assert.ok(Buffer.from(await billUserPdf.arrayBuffer()).toString('ascii', 0, 8).startsWith('%PDF-1.4'));
    assert.ok(Buffer.from(await billNonPdf.arrayBuffer()).toString('ascii', 0, 8).startsWith('%PDF-1.4'));

    // Flower Vendor + Customer Flow (Kg)
    const flParty = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/party`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', commodityType: 'flower', partyName: 'Selvam Jasmine', partyPhone: '9876599900', unitLabel: 'Kg' }),
    }).then((r) => r.json());
    await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/ledger/entry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vendorPhone: '9000011111', partyId: flParty.party.id, commodityType: 'flower', entryDate: '2026-12-30', session: 'morning', quantity: 2.5, ratePerUnit: 160 }),
    });
    const custFlower = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/my-account?phone=9876599900&commodity=flower&from=2026-12-01&to=2026-12-31`).then((r) => r.json());
    assert.strictEqual(custFlower.summary.total_quantity, 2.5);
    assert.strictEqual(custFlower.summary.gross_amount, 400);

    // Personal Gemini API Key Verification Endpoint (/api/sia/toolbox/verify-key)
    const badKeyRes = await fetch(`http://127.0.0.1:${port}/api/sia/toolbox/verify-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiApiKey: 'short-invalid' }),
    }).then((r) => r.json());
    assert.strictEqual(badKeyRes.valid, false);

    const { verifyPersonalGeminiKey } = require('../services/siaToolboxService');
    const origGlobalFetch = global.fetch;
    global.fetch = async (u) => {
      if (String(u).includes('generativelanguage.googleapis.com/v1beta/models')) {
        return { ok: true, status: 200, json: async () => ({ models: [{ name: 'models/gemini-2.5-flash' }] }) };
      }
      return origGlobalFetch(u);
    };
    try {
      const okKeyRes = await verifyPersonalGeminiKey('AIzaSyValidMockTestKey1234567890');
      assert.strictEqual(okKeyRes.valid, true);
      assert.strictEqual(okKeyRes.model_count, 1);
    } finally {
      global.fetch = origGlobalFetch;
    }

    console.log('✅ SIA ToolBox (Role AI Split, URL/Link/PDF Summary, News, Letter PDF, Milk & Flower Vendor Bills + Live Customer SSE Sync + Key Verify) assertions passed!');
  } finally {
    pool.query = origQuery;
    axios.post = origAxiosPost;
    axios.get = origAxiosGet;
    dns.lookup = origDnsLookup;
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testCompetitorParityUpgrades() {
  const http = require('http');
  const app = require('../app');
  const { pool } = require('../db');
  const { computeRealCohortAndCutoff, getPyqQuestions } = require('../services/testSeriesEngineService');
  const { evaluateDescriptiveSubmission } = require('../services/mainsEvaluatorService');
  const { buildWeeklyParentReport } = require('../services/parentReportService');

  const origQuery = pool.query;
  const capturedSql = [];
  pool.query = async (sql, params) => {
    const q = String(sql);
    capturedSql.push(q);
    if (q.includes('AS below') && q.includes('tuto_student_test_results')) {
      return { rows: [{ total: 20, below: 16 }] };
    }
    if (q.includes('AVG(accuracy_percentage)') && q.includes('tuto_student_test_results')) {
      return { rows: [{ user_phone: '9876543210', learner_name: 'Deepika', avg_accuracy: 88.5, best_accuracy: 95, tests_taken: 4, total_score: 310 }] };
    }
    if (q.includes('FROM public.edu_question_bank')) {
      return {
        rows: [
          { id: 'q1', subject: 'Physics', question_text: '$K_{\\max} = h\\nu - \\phi_0$', correct_option: 'B', pyq_exam: 'NEET_UG', pyq_year: 2025 },
        ],
      };
    }
    if (q.includes('SELECT * FROM public.tuto_student_profiles')) {
      return { rows: [{ user_phone: '9876543210', full_name: 'Deepika', exam_goal: 'neet', school_board: 'CBSE', avg_accuracy: 88.5, current_streak: 5, total_xp: 450 }] };
    }
    if (q.includes('INSERT INTO public.edu_mains_submissions')) {
      return { rows: [{ id: 'omr-1', paper_code: params[2], score_awarded: params[7], max_marks: params[4], ai_feedback: params[9] }] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. Real cohort percentile + NEET cutoff predictor
    const co = await computeRealCohortAndCutoff({ trackKey: 'neet', accuracyPct: 86 });
    assert.strictEqual(co.cohort_percentile, 80);
    assert.strictEqual(co.cohort_total, 20);
    assert.ok(co.cutoff_prediction.band.includes('NEET'));

    // 2. PYQ question bank endpoint
    const pyqOut = await getPyqQuestions({ exam: 'NEET_UG' });
    assert.strictEqual(pyqOut.source, 'pyq_bank');
    assert.ok(pyqOut.questions.length >= 1);

    // 3. Leaderboard & Sunday Mega Test endpoint
    const lbRes = await fetch(`http://127.0.0.1:${port}/api/testo/leaderboard?track=neet&phone=9876543210`).then((r) => r.json());
    assert.strictEqual(lbRes.success, true);
    assert.strictEqual(lbRes.my_rank, 1);
    assert.ok(lbRes.sunday_mega_test.title.includes('Sunday Mega'));

    // 4. OMR bubble evaluation mode
    const omrOut = await evaluateDescriptiveSubmission({
      phone: '9876543210',
      trackKey: 'neet',
      evaluationMode: 'omr',
      answerText: '1:A, 2:B, 3:C',
      answerKey: '1:A, 2:B, 3:D',
      maxMarks: 12,
    });
    assert.strictEqual(omrOut.submission.paper_code, 'OMR Scanner');

    // 5. Weekly Parent Progress Report endpoint
    const repOut = await fetch(`http://127.0.0.1:${port}/api/edu/parent-report?phone=9876543210`).then((r) => r.json());
    assert.strictEqual(repOut.status, 'success');
    assert.ok(repOut.report.report_en.includes('AISOLOGY Weekly Parent Report'));
    const svcRep = await buildWeeklyParentReport('9876543210');
    assert.ok(svcRep.whatsapp_share_text.includes('வாராந்திர'));

    console.log('✅ Competitor Parity Upgrades (PYQ Bank, Real Cohort Rank, Cutoff Predictor, Sunday Leaderboard, OMR Grader, Parent Weekly Report) passed!');
  } finally {
    pool.query = origQuery;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testAdminCrmAndRoleDashboards() {
  const http = require('http');
  const app = require('../app');
  const { pool } = require('../db');
  const origQuery = pool.query;

  const mockProfiles = [
    {
      id: 'u_admin',
      clean_phone: '9486335870',
      phone: '9486335870',
      full_name: 'Rajakumaran S P',
      role: 'admin',
      active_hub: 'admin',
      main_category: 'Admin',
      default_module: '/admin/tuto',
      pincode: '606703',
      district: 'Tiruvannamalai',
      onboarding_completed: true,
      has_pin: true,
      pin_lock_enabled: true,
    },
    {
      id: 'u_student',
      clean_phone: '9123596988',
      phone: '9123596988',
      full_name: 'M Deepika Rajakumaran',
      role: 'student',
      active_hub: 'student',
      main_category: 'Student',
      default_module: '/home',
      pincode: '606703',
      district: 'Tiruvannamalai',
      onboarding_completed: true,
      has_pin: true,
      pin_lock_enabled: true,
      academic_class: 'class_10',
      exam_goal: 'class_10',
      school_board: 'TNSB',
      unlocked_day: 2,
    },
  ];

  pool.query = async (sql, params) => {
    const q = String(sql);
    if (q.includes('SELECT role FROM public.profiles WHERE phone = $1 OR whatsapp = $1')) {
      const ph = String(params?.[0] || '');
      const hit = mockProfiles.find((u) => u.phone === ph);
      return { rows: hit ? [{ role: hit.role }] : [] };
    }
    if (q.includes('FROM profiles') && q.includes('WHERE')) {
      const ph = String(params?.[0] || '').replace(/\D/g, '').slice(-10);
      const hit = mockProfiles.find((u) => u.phone === ph);
      return { rows: hit ? [hit] : [] };
    }
    if (q.includes('FROM public.profiles p') && q.includes('clean_phone')) {
      return { rows: mockProfiles };
    }
    if (q.includes('total_users') && q.includes('student_count')) {
      return {
        rows: [{
          total_users: 2,
          admin_count: 1,
          parent_count: 0,
          educator_count: 0,
          counselor_count: 0,
          student_count: 1,
          total_cbt_attempts: 4,
          active_today_count: 2,
          active_staff_count: 1,
        }],
      };
    }
    if (q.includes('custom_courses')) {
      return { rows: [{ custom_courses: 3 }] };
    }
    if (q.includes('FROM public.pincode_staff_roles')) {
      return { rows: [] };
    }
    if (q.includes('UPDATE public.profiles') && q.includes('active_hub = $3')) {
      const ph = String(params?.[0] || '');
      const target = mockProfiles.find((u) => u.phone === ph);
      if (target) {
        target.role = params[1];
        target.active_hub = params[2];
        target.main_category = params[3];
      }
      return { rows: target ? [target] : [], rowCount: target ? 1 : 0 };
    }
    if (q.includes('FROM public.tuto_student_profiles') && params?.includes('9123596988')) {
      return { rows: [mockProfiles[1]] };
    }
    if (q.includes('UPDATE public.tuto_student_profiles SET unlocked_day')) {
      mockProfiles[1].unlocked_day = Number(params[1]);
      return { rowCount: 1, rows: [] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. Admin auth check + hub payload for 9486335870 vs normal user 9123596988
    const chkAdmin = await fetch(`http://127.0.0.1:${port}/api/auth/check?phone=9486335870`).then((r) => r.json());
    assert.strictEqual(chkAdmin.is_admin, true);
    assert.strictEqual(chkAdmin.effective_role_id, 'admin');

    const chkUser = await fetch(`http://127.0.0.1:${port}/api/auth/check?phone=9123596988`).then((r) => r.json());
    assert.strictEqual(chkUser.is_admin, false);
    assert.strictEqual(chkUser.effective_role_id, 'student');

    // 2. GET /api/edu/admin/users allows 9486335870 & blocks 9123596988 with 403
    const deniedRes = await fetch(`http://127.0.0.1:${port}/api/edu/admin/users?admin_phone=9123596988`);
    assert.strictEqual(deniedRes.status, 403);

    const crmRes = await fetch(`http://127.0.0.1:${port}/api/edu/admin/users?admin_phone=9486335870`).then((r) => r.json());
    assert.strictEqual(crmRes.status, 'success');
    assert.strictEqual(crmRes.stats.total_users, 2);
    assert.strictEqual(crmRes.stats.student_count, 1);
    assert.strictEqual(crmRes.users.length, 2);

    // 3. POST /api/edu/admin/users/role promotes 9123596988 -> parent & back -> student
    const roleUpd = await fetch(`http://127.0.0.1:${port}/api/edu/admin/users/role`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        admin_phone: '9486335870',
        target_phone: '9123596988',
        app_role: 'parent',
        staff_role: 'none',
      }),
    }).then((r) => r.json());
    assert.strictEqual(roleUpd.status, 'success', JSON.stringify(roleUpd));
    assert.strictEqual(mockProfiles[1].active_hub, 'parent');

    // 4. POST /api/edu/admin/users/course assigns course & day for 9123596988
    const courseUpd = await fetch(`http://127.0.0.1:${port}/api/edu/admin/users/course`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        admin_phone: '9486335870',
        target_phone: '9123596988',
        track_key: 'neet_ug',
        unlocked_day: 5,
      }),
    }).then((r) => r.json());
    assert.strictEqual(courseUpd.status, 'success', JSON.stringify(courseUpd));
    assert.strictEqual(Number(courseUpd.unlocked_day), 5);

    console.log('✅ Admin CRM & Role Dashboards (9486335870 Admin CRM, 403 guard for 9123596988, Role & Course Assignment) passed!');
  } finally {
    pool.query = origQuery;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function testAdmitoCenterAndSwot() {
  const http = require('http');
  const app = require('../app');
  const { pool } = require('../db');
  const origQuery = pool.query;

  const dossiers = new Map();
  const videos = [];

  pool.query = async (sql, params) => {
    const q = String(sql);
    if (q.includes('INSERT INTO public.edu_admission_profiles') && q.includes('swot_json')) {
      const row = {
        user_phone: params[0],
        student_name: params[1],
        stage: params[2],
        current_class: params[3],
        board: params[4],
        subject_stream: params[5],
        marks_pct: params[6],
        entrance_exam: params[7],
        entrance_score: params[8],
        english_level: params[9],
        preferred_region: params[10],
        target_course_id: params[11],
        target_goal: params[12],
        budget_band: params[13],
        family_income_band: params[14],
        community: params[15],
        first_graduate: params[16],
        district: params[17],
        career_dream: params[18],
        student_intro_video_url: params[19],
        swot_json: JSON.parse(params[20]),
      };
      dossiers.set(params[0], row);
      return { rows: [row] };
    }
    if (q.includes('INSERT INTO public.edu_admission_profiles') && q.includes('counselor_video_url')) {
      const ex = dossiers.get(params[0]) || { user_phone: params[0] };
      ex.counselor_video_url = params[1];
      ex.counselor_video_title = params[2];
      ex.counselor_notes = params[3];
      dossiers.set(params[0], ex);
      return { rows: [ex] };
    }
    if (q.includes('SELECT * FROM public.edu_admission_profiles WHERE user_phone = $1')) {
      const ex = dossiers.get(params[0]);
      return { rows: ex ? [ex] : [] };
    }
    if (q.includes('SELECT * FROM public.edu_admission_profiles ORDER BY updated_at DESC')) {
      return { rows: Array.from(dossiers.values()) };
    }
    if (q.includes('INSERT INTO public.edu_admission_videos')) {
      const v = {
        id: videos.length + 1,
        target_phone: params[0],
        stage: params[1],
        title: params[2],
        tamil_title: params[3],
        youtube_url: params[4],
        youtube_id: params[5],
        summary: params[6],
      };
      videos.push(v);
      return { rows: [v] };
    }
    if (q.includes('FROM public.edu_admission_videos')) {
      return { rows: videos.filter((v) => v.target_phone === params[0] || v.target_phone === 'ALL') };
    }
    if (q.includes('SELECT role FROM public.profiles WHERE phone = $1 OR whatsapp = $1')) {
      return { rows: params?.[0] === '9486335870' ? [{ role: 'admin' }] : [{ role: 'student' }] };
    }
    return { rows: [], rowCount: 0 };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. Save Student Admission Dossier + generate SWOT
    const saveRes = await fetch(`http://127.0.0.1:${port}/api/edu/admito/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9123596988',
        student_name: 'Deepika',
        stage: 'ug',
        board: 'CBSE',
        marks_pct: '91',
        english_level: 'basic_school',
        preferred_region: 'abroad',
        first_graduate: true,
        career_dream: 'B.Tech AI or Germany MS',
      }),
    }).then((r) => r.json());
    assert.strictEqual(saveRes.status, 'success');
    assert.ok(saveRes.swot.strengths.length >= 2);
    assert.ok(saveRes.swot.tamil_summary.includes('SWOT'));

    // 2. Attach Personal Counseling YouTube Video (Admin OK, Non-Admin 403)
    const deniedVid = await fetch(`http://127.0.0.1:${port}/api/edu/admito/admin/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        admin_phone: '9123596988',
        target_phone: '9123596988',
        youtube_url: 'https://youtu.be/dQw4w9WgXcQ',
      }),
    });
    assert.strictEqual(deniedVid.status, 403);

    const adminVid = await fetch(`http://127.0.0.1:${port}/api/edu/admito/admin/video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        admin_phone: '9486335870',
        target_phone: '9123596988',
        youtube_url: 'https://www.youtube.com/watch?v=9Q634rbsypE',
        title: 'Personal Germany & TNEA SWOT Plan',
      }),
    }).then((r) => r.json());
    assert.strictEqual(adminVid.status, 'success');
    assert.strictEqual(adminVid.video.youtube_id, '9Q634rbsypE');

    // 3. Hub returns School (CBSE/IB), UG, PG, English & Abroad + Complete Courses & Links
    const hubRes = await fetch(`http://127.0.0.1:${port}/api/edu/admito/hub?phone=9123596988`).then((r) => r.json());
    assert.strictEqual(hubRes.status, 'success');
    assert.ok(Array.isArray(hubRes.categories) && hubRes.categories.length >= 10, 'Categories should include full tracks');
    assert.ok(hubRes.all_institutions.some((i) => i.board.includes('IB')));
    assert.ok(hubRes.all_institutions.some((i) => i.stage === 'abroad'));
    assert.ok(hubRes.all_institutions.some((i) => i.category === 'ca_finance'));
    assert.ok(hubRes.all_institutions.some((i) => i.category === 'law'));
    assert.ok(hubRes.all_institutions.some((i) => i.category === 'film_media'));
    assert.ok(hubRes.all_institutions.some((i) => i.category === 'fashion_design'));
    assert.ok(hubRes.all_institutions.some((i) => i.category === 'iti'));
    assert.ok(hubRes.all_institutions.some((i) => i.category === 'diploma'));
    assert.ok(hubRes.videos.some((v) => v.is_personal && v.youtube_id === '9Q634rbsypE'));

    // Every course & institution must carry complete qualification, features, hyperlinks & related colleges
    assert.ok(hubRes.courses_swot.length >= 20, 'Complete AdmitO catalog should expose >=20 courses');
    for (const c of hubRes.courses_swot) {
      assert.ok(c.qualification && c.qualification.length > 5, `Course ${c.id} missing qualification`);
      assert.ok(Array.isArray(c.features) && c.features.length >= 2, `Course ${c.id} missing features`);
      assert.ok(Array.isArray(c.links) && c.links.length >= 1 && c.links.every((l) => l.url.startsWith('https://')), `Course ${c.id} invalid links`);
      assert.ok(Array.isArray(c.related_colleges) && c.related_colleges.length >= 1, `Course ${c.id} missing related_colleges`);
    }
    for (const inst of hubRes.all_institutions) {
      assert.ok(inst.qualification_required, `Institution ${inst.id} missing qualification_required`);
      assert.ok(Array.isArray(inst.courses_offered) && inst.courses_offered.length >= 2, `Institution ${inst.id} missing courses_offered`);
      assert.ok(Array.isArray(inst.features) && inst.features.length >= 2, `Institution ${inst.id} missing features`);
      assert.ok(Array.isArray(inst.links) && inst.links.length >= 1 && inst.links.every((l) => l.url.startsWith('https://')), `Institution ${inst.id} missing valid links`);
    }

    // 4. Course + College SWOT comparison + Multi-Exam Cutoff Checks
    const swotRes = await fetch(`http://127.0.0.1:${port}/api/edu/admito/swot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '9123596988',
        target_course_id: 'crs_abroad_english',
        target_college_id: 'abroad_germany_sg_uk',
      }),
    }).then((r) => r.json());
    assert.strictEqual(swotRes.status, 'success');
    assert.ok(swotRes.swot.opportunities.length >= 2);

    for (const [stream, score] of [['tnea', 194], ['clat', 95], ['cat', 96], ['gate', 60], ['diploma', 450], ['nift', 80]]) {
      const cutRes = await fetch(`http://127.0.0.1:${port}/api/edu/admito/cutoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stream, score, community: 'BC' }),
      }).then((r) => r.json());
      assert.strictEqual(cutRes.status, 'success');
      assert.ok(cutRes.evaluation.band_recommendation, `Missing cutoff band for ${stream}`);
    }

    console.log('✅ AdmitO Admission, SWOT Analysis (School/11th-12th/UG/PG/Abroad) & Personal YouTube Counseling Video assertions passed!');
  } finally {
    pool.query = origQuery;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

function testAisologyBrandInWaAndTgReplies() {
  const fs = require('fs');
  const path = require('path');
  const filesToCheck = [
    '../services/suproAiHub.js',
    '../services/telegramBotService.js',
    '../services/waAuthService.js',
    '../services/waDbProcessor.js',
    '../services/waForms.js',
    '../services/waModuleServices.js',
    '../services/waV2ParityHandlers.js',
    '../services/waUpiPayService.js',
    '../services/waMissedQueueService.js',
    '../services/autoBotEngine.js',
    '../services/dailyExecutionEngine.js',
    '../services/hourlyEventEngine.js',
    '../services/fbLeadCampaignEngine.js',
    '../services/pincodeAdminService.js',
    '../services/makkalSiaEngines.js',
    '../services/tnProblemSolver.js',
    '../routes/wacrm.js',
    '../routes/auth.js',
    '../routes/telegram.js',
    '../routes/rideo.js',
    '../routes/pay.js',
  ];
  // User-facing strings must brand as AISOLOGY (not SuprO / சுப்ரோ)
  const forbiddenBrandLine = /SuprO\s+(?:App|Web|OS|Login|First-Time|Instant|Daily|Automated|Student|Tamil|Complete|Ride|Direct|Order|Partner|Merchant|Pincode|User|Family|Mandi|Rental|GroupO|TestO|Tuto|Mini\s+App|Update|Reminder|Alert|Account|Hub|மக்கள்|உதவியாளர்|TNeGA|DealO)|Welcome\s+to\s+SuprO|Hi%20SuprO|New\s+SuprO|Your\s+SuprO|Thank\s+you\s+for\s+choosing\s+SuprO|NEW\s+SUPRO|SUPRO\s+24-HOUR|சுப்ரோ/;
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (forbiddenBrandLine.test(line)) {
        assert.fail(`Residual SuprO branding in ${rel}:${idx + 1}: ${line.trim()}`);
      }
    });
  }
  console.log('✅ AISOLOGY Brand Consistency across all WhatsApp & Telegram replies passed!');
}

(async () => {
  testGuestAiQuota();
  testAisologyBrandInWaAndTgReplies();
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
  await testStudentDayOneSameDayCapacityAndAdminAlerts();
  await testSiaToolboxRoleAiLinksLettersMilkFlowerLiveSync();
  await testCompetitorParityUpgrades();
  await testAdminCrmAndRoleDashboards();
  await testAdmitoCenterAndSwot();
})().catch((err) => {
  console.error('❌ Portal API test failed:', err);
  process.exit(1);
});
