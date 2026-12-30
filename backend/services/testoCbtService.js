const crypto = require('crypto');
const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { generateUniqueTenClassesForDay } = require('../curriculum365');
const { callGemini } = require('./aiRouter');
const {
  resolvePlanStorageKeys,
  resolveAdminGeminiKey,
  sanitizeUrl,
} = require('./tutoHourlyPlanService');
const { buildAdaptiveTutOTemplate } = require('./tutoTemplateService');
const { submitDetailedCbtTest } = require('./testSeriesEngineService');

let _testoSchemaPromise = null;

function ensureTestoCbtSchema() {
  if (!_testoSchemaPromise) {
    _testoSchemaPromise = pool
      .query(`
        CREATE TABLE IF NOT EXISTS public.testo_course_day_exams (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          course_id VARCHAR(64) NOT NULL,
          track_key VARCHAR(40) NOT NULL DEFAULT 'class_10',
          school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
          day_number INTEGER NOT NULL,
          hour_number INTEGER NOT NULL DEFAULT 1,
          exam_title VARCHAR(180) NOT NULL DEFAULT 'Day CBT Practice',
          exam_title_ta VARCHAR(180) DEFAULT '',
          subject VARCHAR(64) NOT NULL DEFAULT 'General',
          syllabus_scope TEXT DEFAULT '',
          exam_pattern VARCHAR(48) NOT NULL DEFAULT 'Standard CBT',
          duration_minutes INTEGER NOT NULL DEFAULT 20,
          positive_mark NUMERIC(5, 2) NOT NULL DEFAULT 1.0,
          negative_mark NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
          passing_pct INTEGER NOT NULL DEFAULT 40,
          strict_cbt BOOLEAN NOT NULL DEFAULT TRUE,
          max_violations INTEGER NOT NULL DEFAULT 3,
          shuffle_questions BOOLEAN NOT NULL DEFAULT TRUE,
          shuffle_options BOOLEAN NOT NULL DEFAULT TRUE,
          allow_calculator BOOLEAN NOT NULL DEFAULT FALSE,
          youtube_url TEXT DEFAULT '',
          notes_url TEXT DEFAULT '',
          questions JSONB NOT NULL DEFAULT '[]'::jsonb,
          ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
          updated_by VARCHAR(64) DEFAULT 'admin',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (course_id, day_number, hour_number)
        );

        CREATE INDEX IF NOT EXISTS idx_testo_day_exams_lookup
          ON public.testo_course_day_exams (course_id, day_number, hour_number);

        CREATE TABLE IF NOT EXISTS public.testo_cbt_sessions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          session_token VARCHAR(96) UNIQUE NOT NULL,
          user_phone VARCHAR(20) NOT NULL DEFAULT 'guest',
          learner_key VARCHAR(32) NOT NULL DEFAULT 'primary',
          user_name VARCHAR(120) NOT NULL DEFAULT 'AISOLOGY Scholar',
          course_id VARCHAR(64) NOT NULL DEFAULT 'school-std-10',
          track_key VARCHAR(40) NOT NULL DEFAULT 'class_10',
          school_board VARCHAR(24) NOT NULL DEFAULT 'TNSB',
          day_number INTEGER NOT NULL DEFAULT 1,
          hour_number INTEGER NOT NULL DEFAULT 1,
          exam_title VARCHAR(180) NOT NULL DEFAULT 'AISOLOGY CBT Assessment',
          strict_cbt BOOLEAN NOT NULL DEFAULT TRUE,
          max_violations INTEGER NOT NULL DEFAULT 3,
          duration_seconds INTEGER NOT NULL DEFAULT 1200,
          positive_mark NUMERIC(5, 2) NOT NULL DEFAULT 1.0,
          negative_mark NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
          passing_pct INTEGER NOT NULL DEFAULT 40,
          allow_calculator BOOLEAN NOT NULL DEFAULT FALSE,
          youtube_url TEXT DEFAULT '',
          question_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
          responses JSONB NOT NULL DEFAULT '{}'::jsonb,
          violation_log JSONB NOT NULL DEFAULT '[]'::jsonb,
          violation_count INTEGER NOT NULL DEFAULT 0,
          status VARCHAR(32) NOT NULL DEFAULT 'in_progress',
          started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '20 minutes',
          submitted_at TIMESTAMPTZ,
          score_summary JSONB NOT NULL DEFAULT '{}'::jsonb
        );

        ALTER TABLE IF EXISTS public.testo_course_day_exams
          ADD COLUMN IF NOT EXISTS security_config JSONB NOT NULL DEFAULT '{}'::jsonb;

        ALTER TABLE IF EXISTS public.testo_cbt_sessions
          ADD COLUMN IF NOT EXISTS security_config JSONB NOT NULL DEFAULT '{}'::jsonb;
      `)
      .catch(() => {
        _testoSchemaPromise = null;
      });
  }
  return _testoSchemaPromise;
}

const HOUR_CBT_TEMPLATES = [
  { hour: 1, slot: '06:00–07:00', title: 'Concept Diagnostic CBT', mode: 'Foundation Check', count: 10, mins: 12 },
  { hour: 2, slot: '07:00–08:00', title: 'Core Subject Mastery Test', mode: 'Sectional CBT', count: 15, mins: 18 },
  { hour: 3, slot: '08:30–09:30', title: 'Bilingual Grammar & Comprehension Drill', mode: 'Language / Verbal CBT', count: 10, mins: 12 },
  { hour: 4, slot: '16:00–17:00', title: 'Problem Solving & Formula Sprint', mode: 'Numerical Speed CBT', count: 10, mins: 15 },
  { hour: 5, slot: '17:15–18:15', title: 'Previous Year Exam (PYQ) CBT', mode: 'Real Exam Archive', count: 15, mins: 20 },
  { hour: 6, slot: '18:30–19:30', title: 'High-Speed Accuracy Assessment', mode: 'Timed Banker Sprint', count: 15, mins: 15 },
  { hour: 7, slot: '19:45–20:45', title: 'Assertion, Reasoning & Statement Test', mode: 'Analytical CBT', count: 10, mins: 15 },
  { hour: 8, slot: '21:00–22:00', title: 'Full-Day Grand CBT Mock & Review', mode: 'Full Proctored CBT', count: 20, mins: 25 },
];

function getExamPatternForTrack(trackKey = 'class_10') {
  const k = String(trackKey || '').toLowerCase();
  if (['lkg', 'ukg', 'class_1', 'class_2', 'class_3', 'class_4', 'class_5'].includes(k)) {
    return {
      patternName: 'Junior Friendly Open Practice CBT',
      positiveMark: 1,
      negativeMark: 0,
      defaultMinutes: 15,
      defaultCount: 10,
      passingPct: 40,
      strictCbt: false,
      enforceFullscreen: false,
      blockCopyPaste: false,
      trackTabSwitches: false,
      shuffleQuestions: false,
      shuffleOptions: true,
      maxViolations: 5,
      allowCalculator: false,
      instructions: [
        'Junior Friendly Practice Test: Fullscreen lock & tab-switch auto-submit are OFF by default.',
        'No negative marks for wrong answers (+1 / 0).',
        'Answer calmly at your own pace and submit when finished.',
      ],
    };
  }
  if (k.includes('bank') || k.includes('ssc') || k.includes('rrb') || k === 'mba') {
    return {
      patternName: 'Banking / IBPS / TCS iON Strict CBT',
      positiveMark: 1.0,
      negativeMark: 0.25,
      defaultMinutes: 20,
      defaultCount: 15,
      passingPct: 50,
      strictCbt: true,
      enforceFullscreen: true,
      blockCopyPaste: true,
      trackTabSwitches: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      maxViolations: 3,
      allowCalculator: false,
      instructions: [
        'Conducted under Banking / IBPS / TCS iON strict CBT protocol.',
        'Marking Scheme: +1.00 for every correct answer, -0.25 negative penalty for each wrong attempt.',
        'Fullscreen lock active: copy, paste, right-click, DevTools, and tab switching are blocked. 3 violations trigger automatic exam submission.',
      ],
    };
  }
  if (k === 'neet' || k === 'jee' || k === 'nda' || k === 'gate' || k === 'cuet' || k === 'clat') {
    return {
      patternName: 'NTA Entrance Strict CBT (+4 / -1)',
      positiveMark: 4.0,
      negativeMark: 1.0,
      defaultMinutes: 30,
      defaultCount: 15,
      passingPct: 45,
      strictCbt: true,
      enforceFullscreen: true,
      blockCopyPaste: true,
      trackTabSwitches: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      maxViolations: 3,
      allowCalculator: k === 'gate',
      instructions: [
        'NTA / JEE / NEET Secure CBT Exam Simulation.',
        'Marking Scheme: +4.00 for correct response, -1.00 negative mark for wrong answer, 0 for unattempted.',
        'Tab-switch & fullscreen exit monitoring active. Do not leave the exam screen; 3 violations auto-submit your paper.',
      ],
    };
  }
  if (k === 'upsc' || k === 'ifs') {
    return {
      patternName: 'UPSC Prelims Strict CBT (+2 / -0.66)',
      positiveMark: 2.0,
      negativeMark: 0.66,
      defaultMinutes: 30,
      defaultCount: 15,
      passingPct: 45,
      strictCbt: true,
      enforceFullscreen: true,
      blockCopyPaste: true,
      trackTabSwitches: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      maxViolations: 3,
      allowCalculator: false,
      instructions: [
        'UPSC Civil Services Prelims CBT Format (+2.00 / -0.66 penalty).',
        'Fullscreen & anti-cheat lock enforced. 3 tab/window violations auto-submit the exam.',
      ],
    };
  }
  if (k.includes('tnpsc') || k.includes('tnusrb') || k.includes('trb')) {
    return {
      patternName: 'TNPSC / TN State Secure CBT (+1.5 / 0)',
      positiveMark: 1.5,
      negativeMark: 0,
      defaultMinutes: 25,
      defaultCount: 15,
      passingPct: 45,
      strictCbt: true,
      enforceFullscreen: true,
      blockCopyPaste: true,
      trackTabSwitches: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      maxViolations: 3,
      allowCalculator: false,
      instructions: [
        'TNPSC / Tamil Nadu Uniformed Services Bilingual CBT (English & தமிழ்).',
        'Marking Scheme: +1.50 per correct answer, 0 negative marks.',
        'Secure CBT lock active: do not switch apps, copy text, or exit fullscreen (auto-submits after 3 violations).',
      ],
    };
  }
  if (k.includes('college')) {
    return {
      patternName: 'University Semester CBT (+2 / 0)',
      positiveMark: 2.0,
      negativeMark: 0,
      defaultMinutes: 25,
      defaultCount: 15,
      passingPct: 50,
      strictCbt: true,
      enforceFullscreen: true,
      blockCopyPaste: true,
      trackTabSwitches: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      maxViolations: 3,
      allowCalculator: true,
      instructions: [
        'College Semester Secure CBT (Scientific/Basic On-Screen Calculator enabled).',
        'Marking Scheme: +2.00 per correct response, 0 negative marking.',
        'Strictly proctored: 3 tab-switch or copy violations trigger automatic submission.',
      ],
    };
  }
  return {
    patternName: 'State / CBSE Board Secure CBT (+1 / 0)',
    positiveMark: 1.0,
    negativeMark: 0,
    defaultMinutes: 20,
    defaultCount: 12,
    passingPct: 40,
    strictCbt: true,
    enforceFullscreen: true,
    blockCopyPaste: true,
    trackTabSwitches: true,
    shuffleQuestions: true,
    shuffleOptions: true,
    maxViolations: 3,
    allowCalculator: false,
    instructions: [
      'Board Exam Structured CBT Assessment (Samacheer & CBSE aligned).',
      'Marking Scheme: +1.00 mark per correct answer, zero negative marks.',
      'Fullscreen proctoring active: stay inside the exam window until Finish Exam.',
    ],
  };
}

function resolveHourSecurityConfig(input = {}, patternDefaults = {}) {
  const strictCbt = input.strictCbt !== undefined
    ? Boolean(input.strictCbt)
    : (input.strict_cbt !== undefined ? Boolean(input.strict_cbt) : Boolean(patternDefaults.strictCbt));

  const enforceFullscreen = strictCbt
    ? (input.enforceFullscreen ?? input.enforce_fullscreen ?? patternDefaults.enforceFullscreen ?? true)
    : false;
  const blockCopyPaste = strictCbt
    ? (input.blockCopyPaste ?? input.block_copy_paste ?? patternDefaults.blockCopyPaste ?? true)
    : false;
  const trackTabSwitches = strictCbt
    ? (input.trackTabSwitches ?? input.track_tab_switches ?? patternDefaults.trackTabSwitches ?? true)
    : false;

  return {
    strict_cbt: Boolean(strictCbt),
    enforce_fullscreen: Boolean(enforceFullscreen),
    block_copy_paste: Boolean(blockCopyPaste),
    track_tab_switches: Boolean(trackTabSwitches),
    shuffle_questions: Boolean(input.shuffleQuestions ?? input.shuffle_questions ?? patternDefaults.shuffleQuestions ?? true),
    shuffle_options: Boolean(input.shuffleOptions ?? input.shuffle_options ?? patternDefaults.shuffleOptions ?? true),
    allow_calculator: Boolean(input.allowCalculator ?? input.allow_calculator ?? patternDefaults.allowCalculator ?? false),
    max_violations: strictCbt
      ? Math.max(1, Math.min(10, Number(input.maxViolations ?? input.max_violations ?? patternDefaults.maxViolations ?? 3)))
      : 0,
  };
}

function buildSecurityInstructions(pattern, security) {
  const base = Array.isArray(pattern.instructions)
    ? pattern.instructions.slice(0, 2)
    : [`Marking Scheme: +${pattern.positiveMark} / -${pattern.negativeMark}.`];

  if (!security.strict_cbt) {
    return [
      ...base.filter((l) => !/violation|fullscreen|proctored/i.test(l)),
      'Open Practice Mode (Relaxed Security): Fullscreen lock and tab-switch auto-submit are disabled for this exam.',
    ];
  }

  const guards = [];
  if (security.enforce_fullscreen) guards.push('Fullscreen Lock');
  if (security.block_copy_paste) guards.push('Anti-Copy/Paste Guard');
  if (security.track_tab_switches) guards.push(`Tab-Switch Limit (${security.max_violations} Max triggers auto-submit)`);

  return [
    ...base.filter((l) => !/violation/i.test(l)),
    guards.length
      ? `Active Security Controls: ${guards.join(' · ')}.`
      : 'Standard CBT Mode enabled by Admin.',
  ];
}

function normalizeQuestionItem(raw = {}, idx = 0, fallbackSubject = 'General') {
  const optsRaw = raw.options && typeof raw.options === 'object' ? raw.options : {};
  const optsTaRaw = raw.options_ta && typeof raw.options_ta === 'object' ? raw.options_ta : {};
  const optsEn = {
    A: String(optsRaw.A || raw.option_a || 'Option A').trim(),
    B: String(optsRaw.B || raw.option_b || 'Option B').trim(),
    C: String(optsRaw.C || raw.option_c || 'Option C').trim(),
    D: String(optsRaw.D || raw.option_d || 'Option D').trim(),
  };
  const optsTa = {
    A: String(optsTaRaw.A || optsEn.A).trim(),
    B: String(optsTaRaw.B || optsEn.B).trim(),
    C: String(optsTaRaw.C || optsEn.C).trim(),
    D: String(optsTaRaw.D || optsEn.D).trim(),
  };
  let corr = String(raw.correct_option || raw.correctOption || raw.correct || 'A').trim().toUpperCase().slice(0, 1);
  if (!['A', 'B', 'C', 'D'].includes(corr)) corr = 'A';

  return {
    id: String(raw.id || raw.question_uid || `cbt_q_${idx + 1}`),
    section: String(raw.section || raw.subject || fallbackSubject || 'General').trim(),
    difficulty: String(raw.difficulty || 'Medium').trim(),
    question_en: String(raw.question_en || raw.question_text || raw.question || `Question ${idx + 1}`).trim(),
    question_ta: String(raw.question_ta || raw.question_text_ta || raw.question_en || raw.question_text || '').trim(),
    options: optsEn,
    options_ta: optsTa,
    correct_option: corr,
    explanation_en: String(raw.explanation_en || raw.explanation || 'Review core textbook principles for this concept.').trim(),
    explanation_ta: String(raw.explanation_ta || raw.explanation_en || raw.explanation || '').trim(),
    book_source_ref: String(raw.book_source_ref || raw.topic || '').trim(),
    time_budget_sec: Math.max(20, Math.min(300, Number(raw.time_budget_sec || 60))),
  };
}

function shuffleArrayWithSeed(list = [], allowShuffle = true) {
  const arr = [...list];
  if (!allowShuffle || arr.length <= 1) return arr;
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function randomizeQuestionOptions(q, allowShuffle = true) {
  const keys = ['A', 'B', 'C', 'D'];
  const perm = allowShuffle ? shuffleArrayWithSeed(keys, true) : [...keys];
  const origCorr = q.correct_option;
  const newOptsEn = {};
  const newOptsTa = {};
  let newCorr = origCorr;

  keys.forEach((targetKey, idx) => {
    const srcKey = perm[idx];
    newOptsEn[targetKey] = q.options?.[srcKey] || '';
    newOptsTa[targetKey] = q.options_ta?.[srcKey] || newOptsEn[targetKey];
    if (srcKey === origCorr) {
      newCorr = targetKey;
    }
  });

  return {
    ...q,
    options: newOptsEn,
    options_ta: newOptsTa,
    correct_option: newCorr,
  };
}

async function fetchQuestionBankFallback({ trackKey, board, subject = '', count = 10 }) {
  const queries = [];
  const params = [];
  const safeCount = Math.max(5, Math.min(100, Number(count) || 10));

  try {
    const cleanSub = String(subject || '').trim();
    if (cleanSub && cleanSub.toLowerCase() !== 'general' && cleanSub.toLowerCase() !== 'all') {
      params.push(`%${cleanSub}%`);
      queries.push(`(subject ILIKE $${params.length} OR domain ILIKE $${params.length} OR topic ILIKE $${params.length})`);
    }
    const tkLower = String(trackKey || '').toLowerCase();
    if (tkLower.includes('tnpsc')) {
      params.push('%TNPSC%');
      queries.push(`(exam_category ILIKE $${params.length} OR domain ILIKE $${params.length})`);
    } else if (tkLower === 'neet' || tkLower === 'jee') {
      params.push(tkLower === 'neet' ? '%NEET%' : '%JEE%');
      queries.push(`exam_category ILIKE $${params.length}`);
    } else if (tkLower.includes('10')) {
      params.push('%10th%');
      queries.push(`exam_category ILIKE $${params.length}`);
    } else if (tkLower.includes('12')) {
      params.push('%12th%');
      queries.push(`exam_category ILIKE $${params.length}`);
    }

    const where = queries.length ? `WHERE ${queries.join(' AND ')}` : '';
    let res = await pool.query(
      `SELECT id, question_uid, subject, topic, difficulty, question_text, question_text_ta,
              options, options_ta, correct_option, explanation, explanation_ta, book_source_ref
       FROM public.edu_question_bank
       ${where}
       LIMIT $${params.length + 1}`,
      [...params, safeCount * 3]
    );
    if (!res.rows.length && where) {
      res = await pool.query(
        `SELECT id, question_uid, subject, topic, difficulty, question_text, question_text_ta,
                options, options_ta, correct_option, explanation, explanation_ta, book_source_ref
         FROM public.edu_question_bank
         LIMIT $1`,
        [safeCount * 3]
      );
    }
    if (res.rows.length > 0) {
      return shuffleArrayWithSeed(res.rows, true)
        .slice(0, safeCount)
        .map((r, i) => normalizeQuestionItem(r, i, r.subject));
    }
  } catch {
    // Fall through to deterministic mock generator below
  }

  const { fetchMockQuestionsForTrack } = require('./waExamCoachingService');
  const mockOut = await fetchMockQuestionsForTrack({
    trackKey,
    board: board === 'ALL' ? 'TNSB' : board,
    count: safeCount,
    subject: subject || undefined,
  }).catch(() => ({ questions: [] }));
  const mockRows = Array.isArray(mockOut) ? mockOut : (Array.isArray(mockOut?.questions) ? mockOut.questions : []);
  if (mockRows.length > 0) {
    return mockRows.slice(0, safeCount).map((r, i) => normalizeQuestionItem(r, i, r.subject));
  }

  const cleanSub = String(subject || trackKey || 'General').trim();
  return Array.from({ length: safeCount }, (_, i) =>
    normalizeQuestionItem(
      {
        id: `fallback_${trackKey}_${i + 1}`,
        section: cleanSub,
        difficulty: i % 2 === 0 ? 'Easy' : 'Medium',
        question_en: `${cleanSub} Practice Check #${i + 1}: Which method ensures accurate concept mastery for ${trackKey}?`,
        question_ta: `${cleanSub} பயிற்சி கேள்வி #${i + 1}: ${trackKey} தேர்வில் துல்லியமான புரிதலை உறுதி செய்யும் முறை எது?`,
        options: {
          A: 'Review fundamentals, verify definitions, and solve step-by-step',
          B: 'Guess without reading the prompt',
          C: 'Skip unit checks and formula verification',
          D: 'Memorize random option letters',
        },
        options_ta: {
          A: 'அடிப்படைகளைப் புரிந்து கொண்டு படிப்படியாக தீர்க்கவும்',
          B: 'கேள்வியைப் படிக்காமல் யூகிக்கவும்',
          C: 'அலகுகள் மற்றும் சூத்திரங்களை தவிர்க்கவும்',
          D: 'விடை எழுத்துக்களை மட்டும் மனப்பாடம் செய்யவும்',
        },
        correct_option: 'A',
        explanation_en: 'Careful concept understanding and step-by-step verification improve accuracy.',
        explanation_ta: 'அடிப்படை கருத்து மற்றும் படிப்படியான சரிபார்ப்பு துல்லியத்தை உயர்த்தும்.',
      },
      i,
      cleanSub
    )
  );
}

async function fetchStoredDayExams(lookupKeys, dayNumber) {
  if (!lookupKeys.length) return [];
  try {
    const res = await pool.query(
      `SELECT * FROM public.testo_course_day_exams
       WHERE day_number = $1 AND course_id = ANY($2::text[])
       ORDER BY hour_number ASC`,
      [dayNumber, lookupKeys]
    );
    return res.rows || [];
  } catch {
    return [];
  }
}

async function fetchDayAttemptMap({ phone = '', learnerKey = 'primary', trackKey = '', dayNumber = 1 } = {}) {
  const { clean10 } = normalizePhone(phone || '');
  const map = new Map();
  if (!clean10 || !trackKey) return map;
  try {
    const res = await pool.query(
      `SELECT DISTINCT ON (hour_number)
              hour_number, session_token, status, violation_count, score_summary, submitted_at
       FROM public.testo_cbt_sessions
       WHERE user_phone = $1
         AND learner_key = $2
         AND track_key = $3
         AND day_number = $4
         AND status <> 'in_progress'
       ORDER BY hour_number ASC, submitted_at DESC NULLS LAST, started_at DESC`,
      [clean10, String(learnerKey || 'primary'), String(trackKey), Number(dayNumber) || 1]
    );
    for (const r of res.rows || []) {
      const hr = Number(r.hour_number);
      if (!hr || map.has(hr)) continue;
      const sc = r.score_summary && typeof r.score_summary === 'object' ? r.score_summary : {};
      map.set(hr, {
        session_token: r.session_token,
        status: r.status,
        net_marks: Number(sc.net_marks ?? 0),
        max_marks: Number(sc.max_marks ?? 0),
        accuracy_pct: Number(sc.accuracy_pct ?? 0),
        correct_count: Number(sc.correct_count ?? 0),
        wrong_count: Number(sc.wrong_count ?? 0),
        skipped_count: Number(sc.skipped_count ?? 0),
        proctor_status: sc.proctor_status || 'verified_clean',
        violation_count: Number(r.violation_count || 0),
        submitted_at: r.submitted_at || null,
      });
    }
  } catch {}
  return map;
}

async function getTestoDaySchedule({ trackInput = 'class_10', courseId = '', board = 'ALL', dayNumber = 1, phone = '', learnerKey = 'primary' } = {}) {
  await ensureTestoCbtSchema();
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const { track, normBoard, baseCourseId, writeKey, lookupKeys } = resolvePlanStorageKeys({ trackInput, courseId, board });
  const pattern = getExamPatternForTrack(track.key);
  const tplMeta = buildAdaptiveTutOTemplate({ trackInput: track.key, board: normBoard, dayNumber: cleanDay });
  const gen = generateUniqueTenClassesForDay(baseCourseId, 'jr-ias', cleanDay);
  const rawClasses = Array.isArray(gen?.classes) ? gen.classes : [];
  const [storedRows, attemptMap] = await Promise.all([
    fetchStoredDayExams(lookupKeys, cleanDay),
    phone ? fetchDayAttemptMap({ phone, learnerKey, trackKey: track.key, dayNumber: cleanDay }) : Promise.resolve(new Map()),
  ]);

  const slots = HOUR_CBT_TEMPLATES.map((tpl, idx) => {
    const hourNum = tpl.hour;
    let matched = null;
    for (const key of lookupKeys) {
      matched = storedRows.find((r) => r.course_id === key && Number(r.hour_number) === hourNum);
      if (matched) break;
    }
    const baseSrc = rawClasses[idx % Math.max(1, rawClasses.length)] || {};
    const qList = Array.isArray(matched?.questions) ? matched.questions : [];
    const sub = matched?.subject || baseSrc.subject || track.label || 'Core';
    const rawSecCfg = matched?.security_config && typeof matched.security_config === 'object' ? matched.security_config : {};
    const sec = resolveHourSecurityConfig(
      matched
        ? {
            ...rawSecCfg,
            strict_cbt: matched.strict_cbt,
            max_violations: matched.max_violations,
            shuffle_questions: matched.shuffle_questions,
            shuffle_options: matched.shuffle_options,
            allow_calculator: matched.allow_calculator,
          }
        : {},
      pattern
    );

    return {
      hour_number: hourNum,
      slot_time: tpl.slot,
      mode: matched?.exam_pattern || tpl.mode,
      subject: sub,
      exam_title: matched?.exam_title || `${sub}: ${tpl.title} (Day ${cleanDay})`,
      exam_title_ta: matched?.exam_title_ta || `${sub} — நாள் ${cleanDay} (${tpl.title})`,
      syllabus_scope: matched?.syllabus_scope || baseSrc.title || `Day ${cleanDay} Hour ${hourNum} Syllabus Coverage`,
      duration_minutes: Number(matched?.duration_minutes || Math.max(tpl.mins, pattern.defaultMinutes)),
      positive_mark: matched ? Number(matched.positive_mark) : pattern.positiveMark,
      negative_mark: matched ? Number(matched.negative_mark) : pattern.negativeMark,
      passing_pct: Number(matched?.passing_pct || pattern.passingPct),
      strict_cbt: sec.strict_cbt,
      enforce_fullscreen: sec.enforce_fullscreen,
      block_copy_paste: sec.block_copy_paste,
      track_tab_switches: sec.track_tab_switches,
      shuffle_questions: sec.shuffle_questions,
      shuffle_options: sec.shuffle_options,
      max_violations: sec.max_violations,
      allow_calculator: sec.allow_calculator,
      security_config: sec,
      question_count: qList.length > 0 ? qList.length : tpl.count,
      has_custom_questions: qList.length > 0,
      youtube_url: sanitizeUrl(matched?.youtube_url || ''),
      notes_url: sanitizeUrl(matched?.notes_url || ''),
      ai_generated: Boolean(matched?.ai_generated),
      is_admin_published: Boolean(matched),
      updated_at: matched?.updated_at || null,
      attempt: attemptMap.get(hourNum) || null,
      questions: qList,
    };
  });

  const completedHoursCount = slots.filter((s) => Boolean(s.attempt)).length;
  const supportedBoards = Array.isArray(tplMeta?.supported_boards) ? tplMeta.supported_boards : [];
  const boardLocked = supportedBoards.length <= 1;

  return {
    track,
    board: normBoard,
    domain: tplMeta?.domain || 'school',
    supported_boards: supportedBoards,
    recommended_board: supportedBoards[0]?.id || normBoard,
    board_locked: boardLocked,
    term_options: Array.isArray(tplMeta?.term_options) ? tplMeta.term_options : [],
    base_course_id: baseCourseId,
    write_course_id: writeKey,
    day_number: cleanDay,
    day_completed_hours: completedHoursCount,
    pattern,
    theme_of_day: gen?.themeOfTheDay || `${track.label} Day ${cleanDay} CBT Blueprint`,
    is_custom_day: storedRows.length > 0,
    slots,
  };
}

async function saveAdminTestoHourExam({
  trackInput = 'class_10',
  courseId = '',
  board = 'ALL',
  dayNumber = 1,
  hourNumber = 1,
  examTitle = '',
  examTitleTa = '',
  subject = 'General',
  syllabusScope = '',
  examPattern = '',
  durationMinutes,
  positiveMark,
  negativeMark,
  passingPct,
  strictCbt,
  enforceFullscreen,
  blockCopyPaste,
  trackTabSwitches,
  maxViolations,
  shuffleQuestions,
  shuffleOptions,
  allowCalculator,
  youtubeUrl = '',
  notesUrl = '',
  questions = [],
  aiGenerated = false,
  updatedBy = 'admin',
} = {}) {
  await ensureTestoCbtSchema();
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const cleanHour = Math.max(0, Math.min(8, Number(hourNumber) || 1));
  const { track, normBoard, writeKey } = resolvePlanStorageKeys({ trackInput, courseId, board });
  const defaults = getExamPatternForTrack(track.key);
  const secCfg = resolveHourSecurityConfig(
    { strictCbt, enforceFullscreen, blockCopyPaste, trackTabSwitches, maxViolations, shuffleQuestions, shuffleOptions, allowCalculator },
    defaults
  );

  const normalizedQs = (Array.isArray(questions) ? questions : []).map((q, i) =>
    normalizeQuestionItem(q, i, subject)
  );

  const finalDuration = Math.max(3, Math.min(180, Number(durationMinutes ?? defaults.defaultMinutes)));
  const finalPos = Math.max(0.5, Number(positiveMark ?? defaults.positiveMark));
  const finalNeg = Math.max(0, Number(negativeMark ?? defaults.negativeMark));
  const finalPass = Math.max(10, Math.min(100, Number(passingPct ?? defaults.passingPct)));
  const finalViol = secCfg.strict_cbt ? secCfg.max_violations : 0;
  const cleanYt = sanitizeUrl(youtubeUrl);
  const cleanNotes = sanitizeUrl(notesUrl);

  const res = await pool.query(
    `INSERT INTO public.testo_course_day_exams (
       course_id, track_key, school_board, day_number, hour_number,
       exam_title, exam_title_ta, subject, syllabus_scope, exam_pattern,
       duration_minutes, positive_mark, negative_mark, passing_pct,
       strict_cbt, max_violations, shuffle_questions, shuffle_options,
       allow_calculator, youtube_url, notes_url, questions, ai_generated,
       updated_by, updated_at, security_config
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10,
       $11, $12, $13, $14,
       $15, $16, $17, $18,
       $19, $20, $21, $22::jsonb, $23,
       $24, NOW(), $25::jsonb
     )
     ON CONFLICT (course_id, day_number, hour_number) DO UPDATE SET
       track_key = EXCLUDED.track_key,
       school_board = EXCLUDED.school_board,
       exam_title = EXCLUDED.exam_title,
       exam_title_ta = EXCLUDED.exam_title_ta,
       subject = EXCLUDED.subject,
       syllabus_scope = EXCLUDED.syllabus_scope,
       exam_pattern = EXCLUDED.exam_pattern,
       duration_minutes = EXCLUDED.duration_minutes,
       positive_mark = EXCLUDED.positive_mark,
       negative_mark = EXCLUDED.negative_mark,
       passing_pct = EXCLUDED.passing_pct,
       strict_cbt = EXCLUDED.strict_cbt,
       max_violations = EXCLUDED.max_violations,
       shuffle_questions = EXCLUDED.shuffle_questions,
       shuffle_options = EXCLUDED.shuffle_options,
       allow_calculator = EXCLUDED.allow_calculator,
       youtube_url = EXCLUDED.youtube_url,
       notes_url = EXCLUDED.notes_url,
       questions = EXCLUDED.questions,
       ai_generated = EXCLUDED.ai_generated,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW(),
       security_config = EXCLUDED.security_config
     RETURNING *`,
    [
      writeKey,
      track.key,
      normBoard,
      cleanDay,
      cleanHour,
      String(examTitle || `${track.label} Day ${cleanDay} Hour ${cleanHour} CBT`).slice(0, 180),
      String(examTitleTa || '').slice(0, 180),
      String(subject || 'General').slice(0, 64),
      String(syllabusScope || ''),
      String(examPattern || defaults.patternName).slice(0, 48),
      finalDuration,
      finalPos,
      finalNeg,
      finalPass,
      secCfg.strict_cbt,
      finalViol,
      secCfg.shuffle_questions,
      secCfg.shuffle_options,
      secCfg.allow_calculator,
      cleanYt,
      cleanNotes,
      JSON.stringify(normalizedQs),
      Boolean(aiGenerated),
      String(updatedBy || 'admin').slice(0, 64),
      JSON.stringify(secCfg),
    ]
  );

  return res.rows[0] || {
    course_id: writeKey,
    track_key: track.key,
    school_board: normBoard,
    day_number: cleanDay,
    hour_number: cleanHour,
    exam_title: examTitle,
    youtube_url: cleanYt,
    questions: normalizedQs,
    security_config: secCfg,
  };
}

async function generateAdminAiCbtExam({
  trackInput = 'class_10',
  board = 'ALL',
  dayNumber = 1,
  hourNumber = 1,
  topicTitle = '',
  subject = 'General',
  questionCount = 10,
  difficulty = 'Balanced',
  phone = '',
  explicitGeminiKey = '',
  youtubeUrl = '',
  strictCbt,
  enforceFullscreen,
  blockCopyPaste,
  trackTabSwitches,
  maxViolations,
  shuffleQuestions,
  shuffleOptions,
  allowCalculator,
  durationMinutes,
  positiveMark,
  negativeMark,
  autoPublish = true,
} = {}) {
  const { track, normBoard } = resolvePlanStorageKeys({ trackInput, board });
  const pattern = getExamPatternForTrack(track.key);
  const { key: apiKey, source: geminiSource } = await resolveAdminGeminiKey({
    phone,
    explicitKey: explicitGeminiKey,
  });

  if (!apiKey) {
    throw new Error('Admin Gemini API key is required. Configure it in Admin Profile first.');
  }

  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const cleanHour = Math.max(1, Math.min(8, Number(hourNumber) || 1));
  const count = Math.max(5, Math.min(30, Number(questionCount) || 10));
  const cleanTopic = String(topicTitle || `Day ${cleanDay} Hour ${cleanHour} Syllabus Test`).trim();

  const prompt = `You are the Chief Exam Setter for AISOLOGY (${track.label}, Board: ${normBoard}, Exam Pattern: ${pattern.patternName}).
Generate EXACTLY ${count} high-accuracy Computer-Based Test (CBT) multiple choice questions for:
Course: ${track.label}
Board / Agency: ${normBoard}
Day ${cleanDay} · Hour ${cleanHour}/8
Subject: ${subject}
Topic / Syllabus Focus: ${cleanTopic}
Difficulty: ${difficulty}

Return strictly valid JSON with this exact shape:
{
  "examTitle": "Concise Exam Title",
  "examTitleTa": "தமிழ் தேர்வு தலைப்பு",
  "syllabusScope": "Specific syllabus units covered",
  "questions": [
    {
      "section": "${subject}",
      "difficulty": "Easy|Medium|Hard",
      "question_en": "Clear complete question in English",
      "question_ta": "துல்லியமான தமிழ் கேள்வி",
      "options": { "A": "Opt A", "B": "Opt B", "C": "Opt C", "D": "Opt D" },
      "options_ta": { "A": "விருப்பம் A", "B": "விருப்பம் B", "C": "விருப்பம் C", "D": "விருப்பம் D" },
      "correct_option": "A",
      "explanation_en": "Step-by-step concept solution",
      "explanation_ta": "தமிழில் படிப்படியான விளக்கம்",
      "book_source_ref": "Samacheer / NCERT / Standard Reference chapter"
    }
  ]
}`;

  const gem = await callGemini({
    apiKey,
    userPrompt: prompt,
    maxOutputTokens: 4096,
    responseMimeType: 'application/json',
    timeoutMs: 30000,
  });

  if (!gem?.reply) {
    throw new Error('Gemini API returned empty CBT exam payload.');
  }

  let parsed;
  try {
    const cleaned = String(gem.reply).replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`Invalid Gemini JSON exam format: ${err.message}`);
  }

  const rawQs = Array.isArray(parsed.questions) ? parsed.questions : [];
  if (!rawQs.length) {
    throw new Error('Gemini did not return any CBT questions.');
  }

  const normalizedQs = rawQs.map((q, idx) => normalizeQuestionItem(q, idx, subject));
  const examTitle = String(parsed.examTitle || cleanTopic);
  const examTitleTa = String(parsed.examTitleTa || examTitle);
  const syllabusScope = String(parsed.syllabusScope || cleanTopic);

  let savedRow = null;
  if (autoPublish) {
    savedRow = await saveAdminTestoHourExam({
      trackInput: track.key,
      board: normBoard,
      dayNumber: cleanDay,
      hourNumber: cleanHour,
      examTitle,
      examTitleTa,
      subject,
      syllabusScope,
      examPattern: pattern.patternName,
      durationMinutes: durationMinutes ?? pattern.defaultMinutes,
      positiveMark: positiveMark ?? pattern.positiveMark,
      negativeMark: negativeMark ?? pattern.negativeMark,
      passingPct: pattern.passingPct,
      strictCbt,
      enforceFullscreen,
      blockCopyPaste,
      trackTabSwitches,
      maxViolations,
      shuffleQuestions,
      shuffleOptions,
      allowCalculator,
      youtubeUrl,
      questions: normalizedQs,
      aiGenerated: true,
      updatedBy: phone || 'admin_ai',
    });
  }

  return {
    success: true,
    model: gem.model || 'gemini-2.5-flash',
    gemini_source: geminiSource,
    exam_title: examTitle,
    exam_title_ta: examTitleTa,
    syllabus_scope: syllabusScope,
    question_count: normalizedQs.length,
    questions: normalizedQs,
    saved: Boolean(savedRow),
    row: savedRow,
  };
}

function sanitizeQuestionForClient(q, idx) {
  return {
    index: idx,
    id: q.id,
    section: q.section,
    difficulty: q.difficulty,
    question_en: q.question_en,
    question_ta: q.question_ta,
    options: q.options,
    options_ta: q.options_ta,
    time_budget_sec: q.time_budget_sec || 60,
    // Intentionally omits correct_option, explanation_en, explanation_ta while CBT is in progress
  };
}

async function startSecureCbtSession({
  phone = '',
  learnerKey = 'primary',
  userName = 'AISOLOGY Scholar',
  trackInput = 'class_10',
  courseId = '',
  board = 'ALL',
  dayNumber = 1,
  hourNumber = 1,
  subject = '',
  count,
} = {}) {
  await ensureTestoCbtSchema();
  const { clean10 } = normalizePhone(phone || '');
  const schedule = await getTestoDaySchedule({ trackInput, courseId, board, dayNumber });
  const cleanHour = Math.max(1, Math.min(8, Number(hourNumber) || 1));
  const hourCfg = schedule.slots.find((s) => Number(s.hour_number) === cleanHour) || schedule.slots[0];

  const targetSubject = String(subject || hourCfg?.subject || '').trim();
  const targetCount = Math.max(5, Math.min(100, Number(count || hourCfg?.question_count || 10)));

  let rawQuestions = [];
  if (hourCfg?.has_custom_questions && Array.isArray(hourCfg.questions) && hourCfg.questions.length > 0) {
    rawQuestions = hourCfg.questions.map((q, i) => normalizeQuestionItem(q, i, targetSubject));
  } else {
    rawQuestions = await fetchQuestionBankFallback({
      trackKey: schedule.track.key,
      board: schedule.board,
      subject: targetSubject,
      count: targetCount,
    });
  }

  const sec = resolveHourSecurityConfig(hourCfg || {}, schedule.pattern);
  const orderedQuestions = shuffleArrayWithSeed(rawQuestions, sec.shuffle_questions)
    .slice(0, Math.max(1, rawQuestions.length))
    .map((q, idx) => ({
      ...randomizeQuestionOptions(q, sec.shuffle_options),
      index: idx,
    }));

  const durationSeconds = Math.max(180, Number(hourCfg?.duration_minutes || schedule.pattern.defaultMinutes) * 60);
  const posMark = Number(hourCfg?.positive_mark ?? schedule.pattern.positiveMark);
  const negMark = Number(hourCfg?.negative_mark ?? schedule.pattern.negativeMark);
  const maxViolations = sec.max_violations;
  const strictCbt = sec.strict_cbt;
  const allowCalculator = sec.allow_calculator;
  const passingPct = Number(hourCfg?.passing_pct ?? schedule.pattern.passingPct);
  const examTitle = hourCfg?.exam_title || `${schedule.track.label} Day ${schedule.day_number} CBT`;
  const youtubeUrl = sanitizeUrl(hourCfg?.youtube_url || '');
  const sessionToken = `cbt_${crypto.randomBytes(18).toString('hex')}`;
  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + durationSeconds * 1000);
  const instructions = buildSecurityInstructions(schedule.pattern, sec);

  await pool.query(
    `INSERT INTO public.testo_cbt_sessions (
       session_token, user_phone, learner_key, user_name, course_id, track_key, school_board,
       day_number, hour_number, exam_title, strict_cbt, max_violations, duration_seconds,
       positive_mark, negative_mark, passing_pct, allow_calculator, youtube_url,
       question_snapshot, responses, status, started_at, expires_at, security_config
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8, $9, $10, $11, $12, $13,
       $14, $15, $16, $17, $18,
       $19::jsonb, '{}'::jsonb, 'in_progress', $20, $21, $22::jsonb
     )`,
    [
      sessionToken,
      clean10 || 'guest',
      String(learnerKey || 'primary'),
      String(userName || 'AISOLOGY Scholar').slice(0, 120),
      schedule.write_course_id,
      schedule.track.key,
      schedule.board,
      schedule.day_number,
      cleanHour,
      examTitle.slice(0, 180),
      strictCbt,
      maxViolations,
      durationSeconds,
      posMark,
      negMark,
      passingPct,
      allowCalculator,
      youtubeUrl,
      JSON.stringify(orderedQuestions),
      startedAt.toISOString(),
      expiresAt.toISOString(),
      JSON.stringify(sec),
    ]
  );

  const sections = Array.from(new Set(orderedQuestions.map((q) => q.section || 'General')));

  return {
    success: true,
    session_token: sessionToken,
    exam: {
      course_id: schedule.write_course_id,
      track_key: schedule.track.key,
      track_label: schedule.track.label,
      board: schedule.board,
      day_number: schedule.day_number,
      hour_number: cleanHour,
      exam_title: examTitle,
      exam_title_ta: hourCfg?.exam_title_ta || examTitle,
      pattern_name: hourCfg?.mode || schedule.pattern.patternName,
      strict_cbt: strictCbt,
      enforce_fullscreen: sec.enforce_fullscreen,
      block_copy_paste: sec.block_copy_paste,
      track_tab_switches: sec.track_tab_switches,
      shuffle_questions: sec.shuffle_questions,
      shuffle_options: sec.shuffle_options,
      security: sec,
      max_violations: maxViolations,
      duration_seconds: durationSeconds,
      expires_at: expiresAt.toISOString(),
      positive_mark: posMark,
      negative_mark: negMark,
      passing_pct: passingPct,
      allow_calculator: allowCalculator,
      youtube_url: youtubeUrl,
      instructions,
      total_questions: orderedQuestions.length,
      sections,
    },
    questions: orderedQuestions.map((q, idx) => sanitizeQuestionForClient(q, idx)),
  };
}

async function saveCbtProgressHeartbeat({ sessionToken, responses = {} } = {}) {
  await ensureTestoCbtSchema();
  if (!sessionToken) return { ok: false, error: 'session_token required' };

  const cur = await pool.query(
    `SELECT session_token, status, expires_at, responses FROM public.testo_cbt_sessions WHERE session_token = $1 LIMIT 1`,
    [String(sessionToken)]
  );
  const row = cur.rows[0];
  if (!row) return { ok: false, error: 'Session not found' };
  if (row.status !== 'in_progress') {
    return { ok: false, status: row.status, locked: true };
  }

  const merged = { ...(row.responses || {}), ...(responses && typeof responses === 'object' ? responses : {}) };
  await pool.query(
    `UPDATE public.testo_cbt_sessions SET responses = $2::jsonb WHERE session_token = $1`,
    [String(sessionToken), JSON.stringify(merged)]
  );
  return { ok: true, status: 'in_progress', saved_count: Object.keys(merged).length };
}

async function reportCbtProctorViolation({ sessionToken, violationType = 'tab_switch', detail = '' } = {}) {
  await ensureTestoCbtSchema();
  if (!sessionToken) return { ok: false, error: 'session_token required' };

  const cur = await pool.query(
    `SELECT session_token, status, strict_cbt, security_config, violation_count, max_violations, violation_log
     FROM public.testo_cbt_sessions WHERE session_token = $1 LIMIT 1`,
    [String(sessionToken)]
  );
  const row = cur.rows[0];
  if (!row) return { ok: false, error: 'Session not found' };
  const sec = row.security_config && typeof row.security_config === 'object' ? row.security_config : {};
  if (row.strict_cbt === false || sec.track_tab_switches === false) {
    return {
      ok: true,
      proctoring_disabled: true,
      violation_count: 0,
      max_violations: 0,
      should_auto_submit: false,
      status: row.status,
    };
  }
  if (row.status !== 'in_progress') {
    return {
      ok: true,
      violation_count: Number(row.violation_count || 0),
      max_violations: Number(row.max_violations || 3),
      should_auto_submit: true,
      status: row.status,
    };
  }

  const logList = Array.isArray(row.violation_log) ? [...row.violation_log] : [];
  logList.push({
    type: String(violationType || 'tab_switch').slice(0, 48),
    detail: String(detail || '').slice(0, 160),
    at: new Date().toISOString(),
  });
  const nextCount = Number(row.violation_count || 0) + 1;
  const maxViol = Math.max(1, Number(row.max_violations || 3));
  const exceeded = nextCount >= maxViol;

  await pool.query(
    `UPDATE public.testo_cbt_sessions
     SET violation_count = $2, violation_log = $3::jsonb
     WHERE session_token = $1`,
    [String(sessionToken), nextCount, JSON.stringify(logList)]
  );

  return {
    ok: true,
    violation_count: nextCount,
    max_violations: maxViol,
    should_auto_submit: exceeded,
  };
}

async function submitSecureCbtSession({
  sessionToken,
  responses = {},
  reason = 'user_submit',
} = {}) {
  await ensureTestoCbtSchema();
  if (!sessionToken) throw new Error('session_token is required');

  const res = await pool.query(
    `SELECT * FROM public.testo_cbt_sessions WHERE session_token = $1 LIMIT 1`,
    [String(sessionToken)]
  );
  const sess = res.rows[0];
  if (!sess) throw new Error('CBT session not found');

  const questions = Array.isArray(sess.question_snapshot) ? sess.question_snapshot : [];
  if (sess.status !== 'in_progress' && sess.score_summary && Object.keys(sess.score_summary).length > 0) {
    return {
      success: true,
      already_submitted: true,
      session_token: sess.session_token,
      status: sess.status,
      youtube_url: sess.youtube_url || '',
      score_summary: sess.score_summary,
      review: buildPostExamReview(questions, sess.responses || {}),
    };
  }

  const finalResponses = {
    ...(sess.responses && typeof sess.responses === 'object' ? sess.responses : {}),
    ...(responses && typeof responses === 'object' ? responses : {}),
  };

  const posMark = Number(sess.positive_mark || 1);
  const negMark = Number(sess.negative_mark || 0);
  const passingPct = Number(sess.passing_pct || 40);

  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  let totalTimeMs = 0;
  const sectionStats = {};
  const detailedForSeries = [];
  const review = [];

  questions.forEach((q, idx) => {
    const r = finalResponses[String(idx)] || finalResponses[idx] || {};
    const picked = String(r.answer || '').trim().toUpperCase();
    const ans = String(q.correct_option || 'A').trim().toUpperCase();
    const sec = String(q.section || 'General');
    const qTimeMs = Math.max(500, Number(r.time_ms || 15000));
    totalTimeMs += qTimeMs;

    if (!sectionStats[sec]) {
      sectionStats[sec] = { section: sec, total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0 };
    }
    sectionStats[sec].total += 1;

    let statusTag = 'skipped';
    if (!picked) {
      skipped += 1;
      sectionStats[sec].skipped += 1;
    } else if (picked === ans) {
      correct += 1;
      statusTag = 'correct';
      sectionStats[sec].correct += 1;
      sectionStats[sec].marks += posMark;
    } else {
      wrong += 1;
      statusTag = 'wrong';
      sectionStats[sec].wrong += 1;
      sectionStats[sec].marks -= negMark;
    }

    detailedForSeries.push({
      question_id: String(q.id || `cbt_q_${idx + 1}`),
      subject: sec,
      picked_option: picked,
      correct_option: ans,
      time_spent_ms: qTimeMs,
      changed_answer: Boolean(r.changed),
      question_text: q.question_en,
      explanation: q.explanation_en,
      book_source_ref: q.book_source_ref || '',
    });

    review.push({
      index: idx,
      section: sec,
      status: statusTag,
      question_en: q.question_en,
      question_ta: q.question_ta,
      options: q.options,
      options_ta: q.options_ta,
      picked_option: picked || null,
      correct_option: ans,
      explanation_en: q.explanation_en,
      explanation_ta: q.explanation_ta,
      book_source_ref: q.book_source_ref || '',
      time_spent_sec: Math.round(qTimeMs / 1000),
    });
  });

  const positiveEarned = Number((correct * posMark).toFixed(2));
  const negativeDeducted = Number((wrong * negMark).toFixed(2));
  const netMarks = Number((positiveEarned - negativeDeducted).toFixed(2));
  const maxMarks = Number((questions.length * posMark).toFixed(2));
  const accuracyPct = Number(((correct / Math.max(1, correct + wrong)) * 100).toFixed(1));
  const scorePct = Number(((Math.max(0, netMarks) / Math.max(1, maxMarks)) * 100).toFixed(1));
  const passed = scorePct >= passingPct;

  const finalStatus =
    reason === 'violation_auto_submit'
      ? 'auto_submitted_violation'
      : reason === 'timeout_auto_submit'
        ? 'auto_submitted_timeout'
        : 'submitted';

  const startedMs = new Date(sess.started_at || Date.now()).getTime();
  const elapsedSec = Math.max(
    1,
    Math.min(Number(sess.duration_seconds || 1800) + 30, Math.round((Date.now() - startedMs) / 1000))
  );

  const scoreSummary = {
    exam_title: sess.exam_title,
    track_key: sess.track_key,
    school_board: sess.school_board,
    day_number: Number(sess.day_number),
    hour_number: Number(sess.hour_number),
    total_questions: questions.length,
    attempted: correct + wrong,
    correct_count: correct,
    wrong_count: wrong,
    skipped_count: skipped,
    positive_marks_earned: positiveEarned,
    negative_marks_deducted: negativeDeducted,
    net_marks: netMarks,
    max_marks: maxMarks,
    score_pct: scorePct,
    accuracy_pct: accuracyPct,
    passed,
    passing_pct: passingPct,
    elapsed_seconds: elapsedSec,
    avg_seconds_per_question: Math.round(totalTimeMs / Math.max(1, questions.length) / 1000),
    violation_count: Number(sess.violation_count || 0),
    max_violations: Number(sess.max_violations || 3),
    strict_cbt: sess.strict_cbt !== false,
    proctor_status: sess.strict_cbt === false
      ? 'open_practice'
      : (Number(sess.violation_count || 0) === 0 ? 'verified_clean' : 'flagged'),
    section_breakdown: Object.values(sectionStats),
  };

  await pool.query(
    `UPDATE public.testo_cbt_sessions
     SET responses = $2::jsonb,
         status = $3,
         submitted_at = NOW(),
         score_summary = $4::jsonb
     WHERE session_token = $1`,
    [String(sessionToken), JSON.stringify(finalResponses), finalStatus, JSON.stringify(scoreSummary)]
  );

  if (sess.user_phone && sess.user_phone !== 'guest' && sess.user_phone.length >= 10) {
    await submitDetailedCbtTest({
      phone: sess.user_phone,
      userName: sess.user_name,
      testTitle: sess.exam_title,
      trackKey: sess.track_key,
      subject: Object.keys(sectionStats)[0] || 'General',
      positiveMark: posMark,
      negativeMark: negMark,
      answers: detailedForSeries,
    }).catch(() => {});
  }

  return {
    success: true,
    session_token: sess.session_token,
    status: finalStatus,
    youtube_url: sess.youtube_url || '',
    score_summary: scoreSummary,
    review,
  };
}

async function getSubmittedCbtReview(sessionToken = '') {
  await ensureTestoCbtSchema();
  if (!sessionToken) throw new Error('session_token is required');
  const res = await pool.query(
    `SELECT session_token, exam_title, track_key, school_board, learner_key, day_number, hour_number,
            strict_cbt, status, violation_count, score_summary, youtube_url, question_snapshot, responses
     FROM public.testo_cbt_sessions
     WHERE session_token = $1
     LIMIT 1`,
    [String(sessionToken)]
  );
  const sess = res.rows[0];
  if (!sess) throw new Error('CBT session not found');
  if (sess.status === 'in_progress') {
    throw new Error('Review unlocks only after CBT exam submission');
  }
  const questions = Array.isArray(sess.question_snapshot) ? sess.question_snapshot : [];
  return {
    success: true,
    session_token: sess.session_token,
    status: sess.status,
    youtube_url: sess.youtube_url || '',
    exam: {
      track_key: sess.track_key,
      board: sess.school_board,
      learner_key: sess.learner_key,
      day_number: Number(sess.day_number || 1),
      hour_number: Number(sess.hour_number || 1),
      exam_title: sess.exam_title,
      strict_cbt: Boolean(sess.strict_cbt),
    },
    score_summary: sess.score_summary || {},
    review: buildPostExamReview(questions, sess.responses || {}),
  };
}

function buildPostExamReview(questions = [], responses = {}) {
  return questions.map((q, idx) => {
    const r = responses[String(idx)] || responses[idx] || {};
    const picked = String(r.answer || '').trim().toUpperCase();
    const ans = String(q.correct_option || 'A').trim().toUpperCase();
    return {
      index: idx,
      section: q.section || 'General',
      status: !picked ? 'skipped' : picked === ans ? 'correct' : 'wrong',
      question_en: q.question_en,
      question_ta: q.question_ta,
      options: q.options,
      options_ta: q.options_ta,
      picked_option: picked || null,
      correct_option: ans,
      explanation_en: q.explanation_en,
      explanation_ta: q.explanation_ta,
      book_source_ref: q.book_source_ref || '',
    };
  });
}

async function listStudentCbtHistory(phoneOrOpts = '', limitArg = 20) {
  await ensureTestoCbtSchema();
  const opts = typeof phoneOrOpts === 'object' && phoneOrOpts !== null
    ? phoneOrOpts
    : { phone: phoneOrOpts, limit: limitArg };
  const { clean10 } = normalizePhone(opts.phone || '');
  if (!clean10) return [];

  const conds = [`user_phone = $1`, `status <> 'in_progress'`];
  const params = [clean10];

  const rawTrack = String(opts.trackInput || opts.trackKey || '').trim();
  if (rawTrack) {
    const resolvedTrack = resolvePlanStorageKeys({ trackInput: rawTrack }).track.key;
    params.push(resolvedTrack);
    conds.push(`track_key = $${params.length}`);
  }

  const rawLearner = String(opts.learnerKey || '').trim();
  if (rawLearner) {
    params.push(rawLearner);
    conds.push(`learner_key = $${params.length}`);
  }

  params.push(Math.max(1, Math.min(50, Number(opts.limit ?? limitArg) || 20)));
  const res = await pool.query(
    `SELECT session_token, exam_title, track_key, school_board, learner_key, day_number, hour_number,
            status, violation_count, score_summary, youtube_url, started_at, submitted_at
     FROM public.testo_cbt_sessions
     WHERE ${conds.join(' AND ')}
     ORDER BY submitted_at DESC NULLS LAST, started_at DESC
     LIMIT $${params.length}`,
    params
  ).catch(() => ({ rows: [] }));
  return res.rows || [];
}

function summarizeCbtHistory(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const attempts = list.length;
  if (!attempts) {
    return { attempts: 0, avg_accuracy: 0, best_accuracy: 0, verified_clean_count: 0 };
  }
  let accSum = 0;
  let bestAcc = 0;
  let cleanCount = 0;
  for (const r of list) {
    const acc = Number(r?.score_summary?.accuracy_pct || 0);
    accSum += acc;
    if (acc > bestAcc) bestAcc = acc;
    if (Number(r?.violation_count || 0) === 0 && r?.score_summary?.proctor_status !== 'flagged') {
      cleanCount += 1;
    }
  }
  return {
    attempts,
    avg_accuracy: Number((accSum / attempts).toFixed(1)),
    best_accuracy: Number(bestAcc.toFixed(1)),
    verified_clean_count: cleanCount,
  };
}

async function findCoursesMissingNextDayTestoExams({ maxCourses = 20, lookbackDays = 45 } = {}) {
  await ensureTestoCbtSchema();
  const safeLookback = Math.max(1, Math.min(365, parseInt(lookbackDays, 10) || 45));
  const safeMax = Math.max(1, Math.min(50, parseInt(maxCourses, 10) || 20));
  const targets = new Map();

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
      targets.set(key, {
        trackKey: resolved.track.key,
        trackLabel: resolved.track.label,
        board: resolved.normBoard,
        courseId: resolved.writeKey,
        dayNumber: Number(r.next_day),
        learnerCount: (targets.get(key)?.learnerCount || 0) + Number(r.learner_count || 1),
      });
    }
  } catch {}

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
      if (!targets.has(key)) {
        targets.set(key, {
          trackKey: resolved.track.key,
          trackLabel: resolved.track.label,
          board: resolved.normBoard,
          courseId: resolved.writeKey,
          dayNumber: Number(r.next_day),
          learnerCount: Number(r.learner_count || 1),
        });
      }
    }
  } catch {}

  const out = [];
  for (const cand of targets.values()) {
    if (out.length >= safeMax) break;
    const sched = await getTestoDaySchedule({
      trackInput: cand.trackKey,
      board: cand.board,
      dayNumber: cand.dayNumber,
    });
    const unconfiguredHours = (sched.slots || [])
      .filter((s) => !s.is_admin_published || !s.has_custom_questions)
      .map((s) => Number(s.hour_number));
    const missingVideos = (sched.slots || [])
      .filter((s) => !s.youtube_url)
      .map((s) => Number(s.hour_number));

    if (unconfiguredHours.length > 0 || missingVideos.length > 0) {
      out.push({
        ...cand,
        courseId: sched.write_course_id || cand.courseId,
        unconfiguredHours,
        missingVideoHours: missingVideos,
        firstMissingHour: unconfiguredHours[0] || missingVideos[0] || 1,
      });
    }
  }
  return out;
}

module.exports = {
  ensureTestoCbtSchema,
  getExamPatternForTrack,
  getTestoDaySchedule,
  saveAdminTestoHourExam,
  generateAdminAiCbtExam,
  startSecureCbtSession,
  saveCbtProgressHeartbeat,
  reportCbtProctorViolation,
  submitSecureCbtSession,
  getSubmittedCbtReview,
  listStudentCbtHistory,
  summarizeCbtHistory,
  findCoursesMissingNextDayTestoExams,
  normalizeQuestionItem,
};
