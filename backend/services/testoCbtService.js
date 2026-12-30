const crypto = require('crypto');
const axios = require('axios');
const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { generateUniqueTenClassesForDay } = require('../curriculum365');
const { callGemini } = require('./aiRouter');
const {
  resolvePlanStorageKeys,
  resolveAdminGeminiKey,
  sanitizeUrl,
  buildMergedHourlySlots,
} = require('./tutoHourlyPlanService');
const { buildAdaptiveTutOTemplate } = require('./tutoTemplateService');
const { submitDetailedCbtTest, ensureV4SeriesAndBankSeeded } = require('./testSeriesEngineService');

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
          ADD COLUMN IF NOT EXISTS security_config JSONB NOT NULL DEFAULT '{}'::jsonb,
          ADD COLUMN IF NOT EXISTS google_form_url TEXT DEFAULT '',
          ADD COLUMN IF NOT EXISTS social_links JSONB NOT NULL DEFAULT '[]'::jsonb;

        ALTER TABLE IF EXISTS public.testo_cbt_sessions
          ADD COLUMN IF NOT EXISTS security_config JSONB NOT NULL DEFAULT '{}'::jsonb,
          ADD COLUMN IF NOT EXISTS session_kind VARCHAR(24) NOT NULL DEFAULT 'hourly',
          ADD COLUMN IF NOT EXISTS series_id TEXT DEFAULT '',
          ADD COLUMN IF NOT EXISTS series_item_id TEXT DEFAULT '';

        CREATE TABLE IF NOT EXISTS public.edu_adhoc_courses (
          track_key VARCHAR(48) PRIMARY KEY,
          course_id VARCHAR(64) NOT NULL,
          label VARCHAR(160) NOT NULL,
          short_label VARCHAR(64) DEFAULT '',
          academic_class VARCHAR(64) DEFAULT '',
          board_default VARCHAR(24) NOT NULL DEFAULT 'ALL',
          board_locked BOOLEAN NOT NULL DEFAULT FALSE,
          domain VARCHAR(32) NOT NULL DEFAULT 'career',
          category VARCHAR(48) NOT NULL DEFAULT 'custom',
          portal_tag VARCHAR(96) DEFAULT 'Custom Course',
          qbank_category VARCHAR(64) DEFAULT '10th',
          marks_right NUMERIC(5,2) NOT NULL DEFAULT 1.0,
          marks_wrong NUMERIC(5,2) NOT NULL DEFAULT 0.0,
          description TEXT DEFAULT '',
          syllabus_units JSONB NOT NULL DEFAULT '[]'::jsonb,
          is_published BOOLEAN NOT NULL DEFAULT TRUE,
          updated_by VARCHAR(64) DEFAULT 'admin',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS public.edu_admin_resources (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          track_key VARCHAR(48) NOT NULL DEFAULT 'class_10',
          school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
          day_number INTEGER DEFAULT NULL,
          hour_number INTEGER DEFAULT NULL,
          series_item_id TEXT DEFAULT '',
          target_app VARCHAR(16) NOT NULL DEFAULT 'both',
          resource_kind VARCHAR(32) NOT NULL DEFAULT 'article',
          title VARCHAR(200) NOT NULL,
          url TEXT DEFAULT '',
          image_data_url TEXT DEFAULT '',
          notes TEXT DEFAULT '',
          ai_summary_en TEXT DEFAULT '',
          ai_summary_ta TEXT DEFAULT '',
          ai_notes_markdown TEXT DEFAULT '',
          study_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          is_published BOOLEAN NOT NULL DEFAULT TRUE,
          updated_by VARCHAR(64) DEFAULT 'admin',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE IF EXISTS public.edu_admin_resources
          ADD COLUMN IF NOT EXISTS study_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

        CREATE INDEX IF NOT EXISTS idx_edu_admin_resources_lookup
          ON public.edu_admin_resources (track_key, target_app, updated_at DESC);

        CREATE TABLE IF NOT EXISTS public.edu_test_series (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          series_code VARCHAR(64) UNIQUE NOT NULL,
          track_key VARCHAR(48) NOT NULL DEFAULT 'class_10',
          series_type VARCHAR(32) NOT NULL DEFAULT 'custom_series',
          title_en VARCHAR(180) NOT NULL,
          title_ta VARCHAR(180) DEFAULT '',
          description TEXT DEFAULT '',
          total_tests INTEGER NOT NULL DEFAULT 0,
          schedule_start DATE NOT NULL DEFAULT CURRENT_DATE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE IF EXISTS public.edu_test_series
          ADD COLUMN IF NOT EXISTS school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
          ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE,
          ADD COLUMN IF NOT EXISTS is_admin_created BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS updated_by VARCHAR(64) DEFAULT 'admin',
          ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

        CREATE TABLE IF NOT EXISTS public.edu_test_series_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          series_id UUID REFERENCES public.edu_test_series(id) ON DELETE CASCADE,
          test_number INTEGER NOT NULL,
          title_en VARCHAR(200) NOT NULL,
          title_ta VARCHAR(200) DEFAULT '',
          syllabus_scope TEXT DEFAULT '',
          book_references TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
          unlock_date DATE NOT NULL DEFAULT CURRENT_DATE,
          duration_minutes INTEGER NOT NULL DEFAULT 20,
          question_count INTEGER NOT NULL DEFAULT 10,
          positive_mark NUMERIC(5,2) NOT NULL DEFAULT 1.0,
          negative_mark NUMERIC(5,2) NOT NULL DEFAULT 0.0,
          subject_filter VARCHAR(64) DEFAULT '',
          question_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE(series_id, test_number)
        );

        ALTER TABLE IF EXISTS public.edu_test_series_items
          ADD COLUMN IF NOT EXISTS track_key VARCHAR(48) DEFAULT '',
          ADD COLUMN IF NOT EXISTS strict_cbt BOOLEAN NOT NULL DEFAULT TRUE,
          ADD COLUMN IF NOT EXISTS security_config JSONB NOT NULL DEFAULT '{}'::jsonb,
          ADD COLUMN IF NOT EXISTS passing_pct INTEGER NOT NULL DEFAULT 40,
          ADD COLUMN IF NOT EXISTS max_violations INTEGER NOT NULL DEFAULT 3,
          ADD COLUMN IF NOT EXISTS shuffle_questions BOOLEAN NOT NULL DEFAULT TRUE,
          ADD COLUMN IF NOT EXISTS shuffle_options BOOLEAN NOT NULL DEFAULT TRUE,
          ADD COLUMN IF NOT EXISTS allow_calculator BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS youtube_url TEXT DEFAULT '',
          ADD COLUMN IF NOT EXISTS google_form_url TEXT DEFAULT '',
          ADD COLUMN IF NOT EXISTS questions JSONB NOT NULL DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE,
          ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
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

async function fetchTutoDayCompletedSet({ phone = '', learnerKey = 'primary', baseCourseId = '', dayNumber = 1 } = {}) {
  const { clean10 } = normalizePhone(phone || '');
  const done = new Set();
  if (!clean10 || !baseCourseId) return done;
  try {
    const { resolveStorageCourseId } = require('./academicCalendarService');
    const storageCourseId = resolveStorageCourseId(baseCourseId, learnerKey);
    const res = await pool.query(
      `SELECT session_number FROM public.tuto_session_progress
       WHERE user_phone = $1 AND course_id = $2 AND day_number = $3`,
      [clean10, storageCourseId, Number(dayNumber) || 1]
    );
    for (const r of res.rows || []) {
      const sn = Number(r.session_number);
      if (sn >= 1 && sn <= 8) done.add(sn);
    }
  } catch {}
  return done;
}

async function fetchSeriesAttemptMap({ phone = '', learnerKey = 'primary' } = {}) {
  const { clean10 } = normalizePhone(phone || '');
  const map = new Map();
  if (!clean10) return map;
  try {
    const res = await pool.query(
      `SELECT DISTINCT ON (series_item_id)
              series_item_id, session_token, status, violation_count, score_summary, submitted_at
       FROM public.testo_cbt_sessions
       WHERE user_phone = $1
         AND learner_key = $2
         AND COALESCE(session_kind, 'hourly') = 'series'
         AND COALESCE(series_item_id, '') <> ''
         AND status <> 'in_progress'
       ORDER BY series_item_id ASC, submitted_at DESC NULLS LAST, started_at DESC`,
      [clean10, String(learnerKey || 'primary')]
    );
    for (const r of res.rows || []) {
      const itemId = String(r.series_item_id || '');
      if (!itemId || map.has(itemId)) continue;
      const sc = r.score_summary && typeof r.score_summary === 'object' ? r.score_summary : {};
      map.set(itemId, {
        session_token: r.session_token,
        status: r.status,
        net_marks: Number(sc.net_marks ?? 0),
        max_marks: Number(sc.max_marks ?? 0),
        accuracy_pct: Number(sc.accuracy_pct ?? 0),
        correct_count: Number(sc.correct_count ?? 0),
        wrong_count: Number(sc.wrong_count ?? 0),
        passed: Boolean(sc.passed),
        proctor_status: sc.proctor_status || 'verified_clean',
        violation_count: Number(r.violation_count || 0),
        submitted_at: r.submitted_at || null,
      });
    }
  } catch {}
  return map;
}

function getTodayIstStrForSeries() {
  const istMs = Date.now() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function matchesSeriesTrackAndBoard({ seriesRow, trackKey, normBoard }) {
  const sTrack = String(seriesRow.track_key || '').toLowerCase();
  const sBoard = String(seriesRow.school_board || 'ALL').toUpperCase();
  const targetTrack = String(trackKey || '').toLowerCase();
  const targetBoard = String(normBoard || 'ALL').toUpperCase();

  let trackOk = false;
  if (!targetTrack || sTrack === 'all' || sTrack === targetTrack) {
    trackOk = true;
  } else if (!seriesRow.is_admin_created) {
    if (targetTrack.startsWith('tnpsc') && sTrack.startsWith('tnpsc')) trackOk = true;
    else if (/^class_(9|10|11|12)$/.test(targetTrack) && sTrack === 'class_10') trackOk = true;
  }
  if (!trackOk) return false;

  if (sBoard === 'ALL' || targetBoard === 'ALL') return true;
  return sBoard === targetBoard;
}

async function listSeparateTestSeries({
  trackInput = 'class_10',
  board = 'ALL',
  phone = '',
  learnerKey = 'primary',
  includeUnpublished = false,
  allTracks = false,
} = {}) {
  await ensureTestoCbtSchema();
  try {
    await ensureV4SeriesAndBankSeeded();
  } catch {}

  const { track, normBoard } = resolvePlanStorageKeys({ trackInput, board });
  const pattern = getExamPatternForTrack(track.key);
  const todayIso = getTodayIstStrForSeries();

  const [seriesRes, itemsRes, attemptMap] = await Promise.all([
    pool.query(`SELECT * FROM public.edu_test_series ORDER BY COALESCE(is_admin_created, FALSE) DESC, created_at DESC`).catch(() => ({ rows: [] })),
    pool.query(`SELECT * FROM public.edu_test_series_items ORDER BY test_number ASC`).catch(() => ({ rows: [] })),
    phone ? fetchSeriesAttemptMap({ phone, learnerKey }) : Promise.resolve(new Map()),
  ]);

  const rawSeries = seriesRes.rows || [];
  const rawItems = itemsRes.rows || [];

  const filteredSeries = rawSeries.filter((s) => {
    if (!includeUnpublished && s.is_published === false) return false;
    if (allTracks) return true;
    return matchesSeriesTrackAndBoard({ seriesRow: s, trackKey: track.key, normBoard });
  });

  return filteredSeries.map((s) => {
    const serPat = getExamPatternForTrack(s.track_key || track.key);
    const serItems = rawItems
      .filter((it) => String(it.series_id) === String(s.id) && (includeUnpublished || it.is_published !== false))
      .map((it) => {
        const qList = Array.isArray(it.questions) ? it.questions : [];
        const rawSec = it.security_config && typeof it.security_config === 'object' ? it.security_config : {};
        const sec = resolveHourSecurityConfig(
          {
            ...rawSec,
            strict_cbt: it.strict_cbt !== undefined ? it.strict_cbt : serPat.strictCbt,
            max_violations: it.max_violations ?? serPat.maxViolations,
            shuffle_questions: it.shuffle_questions ?? serPat.shuffleQuestions,
            shuffle_options: it.shuffle_options ?? serPat.shuffleOptions,
            allow_calculator: it.allow_calculator ?? serPat.allowCalculator,
          },
          serPat || pattern
        );
        const unlockDateStr = it.unlock_date ? String(it.unlock_date).slice(0, 10) : todayIso;
        return {
          id: String(it.id),
          series_id: String(it.series_id),
          test_number: Number(it.test_number || 1),
          title_en: it.title_en,
          title_ta: it.title_ta || it.title_en,
          syllabus_scope: it.syllabus_scope || '',
          subject_filter: it.subject_filter || '',
          duration_minutes: Number(it.duration_minutes || serPat.defaultMinutes || 20),
          question_count: qList.length > 0 ? qList.length : Number(it.question_count || 10),
          has_custom_questions: qList.length > 0,
          questions: includeUnpublished ? qList : undefined,
          positive_mark: Number(it.positive_mark ?? serPat.positiveMark ?? 1),
          negative_mark: Number(it.negative_mark ?? serPat.negativeMark ?? 0),
          passing_pct: Number(it.passing_pct ?? serPat.passingPct ?? 40),
          unlock_date: unlockDateStr,
          is_locked: !includeUnpublished && unlockDateStr > todayIso,
          strict_cbt: sec.strict_cbt,
          enforce_fullscreen: sec.enforce_fullscreen,
          block_copy_paste: sec.block_copy_paste,
          track_tab_switches: sec.track_tab_switches,
          shuffle_questions: sec.shuffle_questions,
          shuffle_options: sec.shuffle_options,
          allow_calculator: sec.allow_calculator,
          max_violations: sec.max_violations,
          security_config: sec,
          youtube_url: sanitizeUrl(it.youtube_url || ''),
          google_form_url: sanitizeUrl(it.google_form_url || ''),
          ai_generated: Boolean(it.ai_generated),
          is_published: it.is_published !== false,
          attempt: attemptMap.get(String(it.id)) || null,
        };
      });

    return {
      id: String(s.id),
      series_code: s.series_code,
      track_key: s.track_key,
      school_board: s.school_board || 'ALL',
      series_type: s.series_type || 'custom_series',
      title_en: s.title_en,
      title_ta: s.title_ta || s.title_en,
      description: s.description || '',
      total_tests: serItems.length || Number(s.total_tests || 0),
      schedule_start: s.schedule_start ? String(s.schedule_start).slice(0, 10) : todayIso,
      is_published: s.is_published !== false,
      is_admin_created: Boolean(s.is_admin_created),
      items: serItems,
    };
  });
}

async function getTestoDaySchedule({ trackInput = 'class_10', courseId = '', board = 'ALL', dayNumber = 1, phone = '', learnerKey = 'primary' } = {}) {
  await ensureTestoCbtSchema();
  try {
    const { ensureAdhocCoursesLoaded } = require('./waExamCoachingService');
    await ensureAdhocCoursesLoaded();
  } catch {}
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const { track, normBoard, baseCourseId, writeKey, lookupKeys } = resolvePlanStorageKeys({ trackInput, courseId, board });
  const pattern = getExamPatternForTrack(track.key);
  const tplMeta = buildAdaptiveTutOTemplate({ trackInput: track.key, board: normBoard, dayNumber: cleanDay });
  const gen = generateUniqueTenClassesForDay(baseCourseId, 'jr-ias', cleanDay);
  const rawClasses = Array.isArray(gen?.classes) ? gen.classes : [];
  const { getUnlockedDayAndProgress, getDayCalendarMetadata } = require('./academicCalendarService');
  const resolvedCourseForUnlock = track.resolved_course_id || track.course_id || baseCourseId;
  const calDayMeta = getDayCalendarMetadata(cleanDay);
  const [storedRows, attemptMap, tutoMerged, tutoDoneSet, separateSeries, courseResources, unlockProg] = await Promise.all([
    fetchStoredDayExams(lookupKeys, cleanDay),
    phone ? fetchDayAttemptMap({ phone, learnerKey, trackKey: track.key, dayNumber: cleanDay }) : Promise.resolve(new Map()),
    buildMergedHourlySlots({ trackInput: track.key, courseId: baseCourseId, board: normBoard, dayNumber: cleanDay }).catch(() => ({ slots: [] })),
    phone ? fetchTutoDayCompletedSet({ phone, learnerKey, baseCourseId: track.resolved_course_id || baseCourseId, dayNumber: cleanDay }) : Promise.resolve(new Set()),
    listSeparateTestSeries({ trackInput: track.key, board: normBoard, phone, learnerKey, includeUnpublished: false }).catch(() => []),
    listCourseResources({ trackInput: track.key, board: normBoard, targetApp: 'testo', includeUnpublished: false, limit: 25 }).catch(() => []),
    phone ? getUnlockedDayAndProgress(phone, resolvedCourseForUnlock, learnerKey, track.key).catch(() => ({ unlocked_day: 1, completed_days: [] })) : Promise.resolve({ unlocked_day: 1, completed_days: [] }),
  ]);
  const tutoSlots = Array.isArray(tutoMerged?.slots) ? tutoMerged.slots : [];

  const slots = HOUR_CBT_TEMPLATES.map((tpl, idx) => {
    const hourNum = tpl.hour;
    let matched = null;
    for (const key of lookupKeys) {
      matched = storedRows.find((r) => r.course_id === key && Number(r.hour_number) === hourNum);
      if (matched) break;
    }
    const baseSrc = rawClasses[idx % Math.max(1, rawClasses.length)] || {};
    const tutoSlot = tutoSlots[idx] || {};
    const qList = Array.isArray(matched?.questions) ? matched.questions : [];
    const sub = matched?.subject || tutoSlot.subject || baseSrc.subject || track.label || 'Core';
    const linkedTopic = tutoSlot.topic_title || baseSrc.title || `Day ${cleanDay} Hour ${hourNum} Lesson`;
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

    const tutoLink = {
      hour_number: hourNum,
      time_window: tutoSlot.time_window || tpl.slot,
      subject: tutoSlot.subject || sub,
      topic_title: linkedTopic,
      micro_note: tutoSlot.micro_note || baseSrc.micro || '',
      youtube_url: sanitizeUrl(tutoSlot.youtube_url || ''),
      content_url: sanitizeUrl(tutoSlot.content_url || ''),
      has_ai_notes: Boolean(tutoSlot.has_ai_content || tutoSlot.ai_content_markdown),
      is_tuto_customized: Boolean(tutoSlot.is_admin_customized),
      tuto_completed: tutoDoneSet.has(hourNum),
    };

    const defaultTitle = tutoSlot.topic_title
      ? `${tutoSlot.topic_title} · ${tpl.title}`
      : `${sub}: ${tpl.title} (Day ${cleanDay})`;

    return {
      hour_number: hourNum,
      slot_time: tpl.slot,
      mode: matched?.exam_pattern || tpl.mode,
      subject: sub,
      exam_title: matched?.exam_title || defaultTitle,
      exam_title_ta: matched?.exam_title_ta || `${sub} — நாள் ${cleanDay} (${tpl.title})`,
      syllabus_scope: matched?.syllabus_scope || tutoSlot.topic_title || baseSrc.title || `Day ${cleanDay} Hour ${hourNum} Syllabus Coverage`,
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
      google_form_url: sanitizeUrl(matched?.google_form_url || ''),
      social_links: Array.isArray(matched?.social_links) ? matched.social_links : [],
      notes_url: sanitizeUrl(matched?.notes_url || ''),
      ai_generated: Boolean(matched?.ai_generated),
      is_admin_published: Boolean(matched),
      updated_at: matched?.updated_at || null,
      attempt: attemptMap.get(hourNum) || null,
      tuto_link: tutoLink,
      questions: qList,
    };
  });

  const completedHoursCount = slots.filter((s) => Boolean(s.attempt)).length;
  const tutoCompletedCount = tutoDoneSet.size;
  const pendingCbtAfterTuto = slots.find((s) => s.tuto_link?.tuto_completed && !s.attempt);
  const firstUnstudiedHour = slots.find((s) => !s.tuto_link?.tuto_completed);
  const recommendedNextStep = pendingCbtAfterTuto
    ? {
        action: 'take_cbt',
        hour_number: pendingCbtAfterTuto.hour_number,
        subject: pendingCbtAfterTuto.subject,
        topic: pendingCbtAfterTuto.tuto_link.topic_title,
        message: `You completed Hour ${pendingCbtAfterTuto.hour_number} in TutO — take its TestO CBT now to lock mastery!`,
      }
    : firstUnstudiedHour
      ? {
          action: 'study_tuto',
          hour_number: firstUnstudiedHour.hour_number,
          subject: firstUnstudiedHour.subject,
          topic: firstUnstudiedHour.tuto_link.topic_title,
          message: `Recommended flow: Study Hour ${firstUnstudiedHour.hour_number} (${firstUnstudiedHour.tuto_link.topic_title}) in TutO, then take this CBT.`,
        }
      : {
          action: 'complete',
          hour_number: 8,
          message: `All 8 Hours studied & assessed for Day ${cleanDay}! Advance to the next day or challenge a Separate Test Series.`,
        };

  const supportedBoards = Array.isArray(tplMeta?.supported_boards) ? tplMeta.supported_boards : [];
  const boardLocked = supportedBoards.length <= 1;

  const unlockedDay = Math.max(1, Math.min(365, Number(unlockProg?.unlocked_day || 1)));
  const completedDaysSet = new Set(Array.isArray(unlockProg?.completed_days) ? unlockProg.completed_days.map(Number) : []);
  const requiredHours = calDayMeta?.required_hours_for_unlock || (calDayMeta?.is_holiday ? 1 : 6);
  const hasPhone = Boolean(String(phone || '').replace(/\D/g, '').length >= 10);
  const isCompletedDay = Boolean(completedDaysSet.has(cleanDay) || (completedHoursCount >= requiredHours && completedHoursCount > 0));
  const dayLocked = hasPhone ? (cleanDay > unlockedDay && !isCompletedDay) : (cleanDay > 1);
  const winStart = Math.max(1, Math.min(351, Math.floor((cleanDay - 1) / 15) * 15 + 1));
  const daysWindow = [];
  for (let d = winStart; d <= Math.min(365, winStart + 14); d++) {
    const dMeta = getDayCalendarMetadata(d);
    daysWindow.push({
      day: d,
      day_number: d,
      completed: completedDaysSet.has(d),
      locked: hasPhone ? (d > unlockedDay && !completedDaysSet.has(d)) : (d > 1),
      is_active: d === unlockedDay,
      is_holiday: Boolean(dMeta?.is_holiday),
      festival_name: dMeta?.festival_name || null,
    });
  }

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
    unlocked_day: unlockedDay,
    completed_days: Array.from(completedDaysSet).sort((a, b) => a - b),
    required_hours: requiredHours,
    day_completed: isCompletedDay,
    day_locked: dayLocked,
    same_day_capacity_unlock: true,
    days_window: daysWindow,
    day_completed_hours: completedHoursCount,
    tuto_completed_hours: tutoCompletedCount,
    integrity_summary: {
      tuto_completed_hours: tutoCompletedCount,
      cbt_completed_hours: completedHoursCount,
      recommended_next_step: recommendedNextStep,
    },
    pattern,
    theme_of_day: gen?.themeOfTheDay || `${track.label} Day ${cleanDay} CBT Blueprint`,
    is_custom_day: storedRows.length > 0,
    slots,
    separate_series: separateSeries,
    course_resources: courseResources,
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
  googleFormUrl = '',
  socialLinks = [],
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
  const cleanForm = sanitizeUrl(googleFormUrl);
  const cleanSocial = Array.isArray(socialLinks) ? socialLinks : [];
  const cleanNotes = sanitizeUrl(notesUrl);

  const res = await pool.query(
    `INSERT INTO public.testo_course_day_exams (
       course_id, track_key, school_board, day_number, hour_number,
       exam_title, exam_title_ta, subject, syllabus_scope, exam_pattern,
       duration_minutes, positive_mark, negative_mark, passing_pct,
       strict_cbt, max_violations, shuffle_questions, shuffle_options,
       allow_calculator, youtube_url, notes_url, questions, ai_generated,
       updated_by, updated_at, security_config, google_form_url, social_links
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9, $10,
       $11, $12, $13, $14,
       $15, $16, $17, $18,
       $19, $20, $21, $22::jsonb, $23,
       $24, NOW(), $25::jsonb, $26, $27::jsonb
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
       security_config = EXCLUDED.security_config,
       google_form_url = EXCLUDED.google_form_url,
       social_links = EXCLUDED.social_links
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
      cleanForm,
      JSON.stringify(cleanSocial),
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
    google_form_url: cleanForm,
    social_links: cleanSocial,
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
  seriesItemId = '',
} = {}) {
  await ensureTestoCbtSchema();
  const { clean10 } = normalizePhone(phone || '');

  // Branch A: Admin Separate Test Series Session
  const cleanSeriesItemId = String(seriesItemId || '').trim();
  if (cleanSeriesItemId) {
    try { await ensureV4SeriesAndBankSeeded(); } catch {}
    const itRes = await pool.query(
      `SELECT i.*, s.series_code, s.title_en AS series_title_en, s.title_ta AS series_title_ta,
              s.track_key AS series_track_key, s.school_board AS series_board,
              s.series_type, s.is_published AS series_published
       FROM public.edu_test_series_items i
       JOIN public.edu_test_series s ON s.id = i.series_id
       WHERE i.id::text = $1
       LIMIT 1`,
      [cleanSeriesItemId]
    );
    const item = itRes.rows[0];
    if (!item || item.series_published === false || item.is_published === false) {
      throw new Error('Selected Test Series exam is not published or not found');
    }
    const unlockDateStr = item.unlock_date ? String(item.unlock_date).slice(0, 10) : '';
    const todayIso = getTodayIstStrForSeries();
    if (unlockDateStr && unlockDateStr > todayIso) {
      throw new Error(`This Test Series exam unlocks on ${unlockDateStr}`);
    }

    const { track, normBoard, writeKey } = resolvePlanStorageKeys({
      trackInput: item.track_key || item.series_track_key || trackInput,
      board: item.series_board || board,
    });
    const pattern = getExamPatternForTrack(track.key);
    const targetSubject = String(item.subject_filter || subject || '').trim();
    const targetCount = Math.max(5, Math.min(100, Number(count || item.question_count || 10)));

    let rawQuestions = [];
    if (Array.isArray(item.questions) && item.questions.length > 0) {
      rawQuestions = item.questions.map((q, i) => normalizeQuestionItem(q, i, targetSubject || 'General'));
    } else {
      rawQuestions = await fetchQuestionBankFallback({
        trackKey: track.key,
        board: normBoard,
        subject: targetSubject,
        count: targetCount,
      });
    }

    const rawSecCfg = item.security_config && typeof item.security_config === 'object' ? item.security_config : {};
    const sec = resolveHourSecurityConfig(
      {
        ...rawSecCfg,
        strict_cbt: item.strict_cbt !== undefined ? item.strict_cbt : pattern.strictCbt,
        max_violations: item.max_violations ?? pattern.maxViolations,
        shuffle_questions: item.shuffle_questions ?? pattern.shuffleQuestions,
        shuffle_options: item.shuffle_options ?? pattern.shuffleOptions,
        allow_calculator: item.allow_calculator ?? pattern.allowCalculator,
      },
      pattern
    );
    const orderedQuestions = shuffleArrayWithSeed(rawQuestions, sec.shuffle_questions)
      .slice(0, Math.max(1, rawQuestions.length))
      .map((q, idx) => ({
        ...randomizeQuestionOptions(q, sec.shuffle_options),
        index: idx,
      }));

    const durationSeconds = Math.max(180, Number(item.duration_minutes || pattern.defaultMinutes) * 60);
    const posMark = Number(item.positive_mark ?? pattern.positiveMark);
    const negMark = Number(item.negative_mark ?? pattern.negativeMark);
    const maxViolations = sec.max_violations;
    const strictCbt = sec.strict_cbt;
    const allowCalculator = sec.allow_calculator;
    const passingPct = Number(item.passing_pct ?? pattern.passingPct);
    const examTitle = item.title_en || `${item.series_title_en || 'Test Series'} #${item.test_number || 1}`;
    const youtubeUrl = sanitizeUrl(item.youtube_url || '');
    const sessionToken = `cbt_${crypto.randomBytes(18).toString('hex')}`;
    const startedAt = new Date();
    const expiresAt = new Date(startedAt.getTime() + durationSeconds * 1000);
    const instructions = [
      ...buildSecurityInstructions(pattern, sec),
      `Separate Test Series: ${item.series_title_en || 'Custom Series'} (Test #${Number(item.test_number || 1)})`,
    ];

    await pool.query(
      `INSERT INTO public.testo_cbt_sessions (
         session_token, user_phone, learner_key, user_name, course_id, track_key, school_board,
         day_number, hour_number, exam_title, strict_cbt, max_violations, duration_seconds,
         positive_mark, negative_mark, passing_pct, allow_calculator, youtube_url,
         question_snapshot, responses, status, started_at, expires_at, security_config,
         session_kind, series_id, series_item_id
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12, $13,
         $14, $15, $16, $17, $18,
         $19::jsonb, '{}'::jsonb, 'in_progress', $20, $21, $22::jsonb,
         'series', $23, $24
       )`,
      [
        sessionToken,
        clean10 || 'guest',
        String(learnerKey || 'primary'),
        String(userName || 'AISOLOGY Scholar').slice(0, 120),
        writeKey,
        track.key,
        normBoard,
        Number(item.test_number || 1),
        0,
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
        String(item.series_id),
        cleanSeriesItemId,
      ]
    );

    const sections = Array.from(new Set(orderedQuestions.map((q) => q.section || 'General')));
    return {
      success: true,
      session_token: sessionToken,
      exam: {
        course_id: writeKey,
        track_key: track.key,
        track_label: track.label,
        board: normBoard,
        day_number: Number(item.test_number || 1),
        hour_number: 0,
        session_kind: 'series',
        series_id: String(item.series_id),
        series_item_id: cleanSeriesItemId,
        series_title: item.series_title_en || 'Test Series',
        exam_title: examTitle,
        exam_title_ta: item.title_ta || examTitle,
        pattern_name: pattern.patternName,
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

  const schedule = await getTestoDaySchedule({ trackInput, courseId, board, dayNumber, phone, learnerKey });
  const cleanHour = Math.max(1, Math.min(8, Number(hourNumber) || 1));
  if (clean10 && clean10.length >= 10 && schedule.day_locked) {
    const err = new Error(
      `Day ${schedule.day_number} CBT is locked. Finish Day ${schedule.unlocked_day} first to automatically unlock Day ${schedule.day_number}!`
    );
    err.status = 403;
    err.code = 'DAY_LOCKED';
    err.unlocked_day = schedule.unlocked_day;
    throw err;
  }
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
      session_kind: 'hourly',
      exam_title: examTitle,
      exam_title_ta: hourCfg?.exam_title_ta || examTitle,
      pattern_name: hourCfg?.mode || schedule.pattern.patternName,
      tuto_link: hourCfg?.tuto_link || null,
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
  let rushedErrorsCount = 0;
  let slowQuestionsCount = 0;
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
    if (qTimeMs > 60000) slowQuestionsCount += 1;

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
      if (qTimeMs < 10000) rushedErrorsCount += 1;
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

  let cohortEval = { cohort_percentile: 50, cohort_total: 0, cutoff_prediction: null };
  try {
    const { computeRealCohortAndCutoff } = require('./testSeriesEngineService');
    cohortEval = await computeRealCohortAndCutoff({
      trackKey: sess.track_key,
      accuracyPct,
      scorePct,
    });
  } catch {}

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
    rushed_errors_count: rushedErrorsCount,
    slow_questions_count: slowQuestionsCount,
    sm2_queued_count: wrong,
    cohort_percentile: cohortEval.cohort_percentile,
    cohort_total: cohortEval.cohort_total,
    cutoff_prediction: cohortEval.cutoff_prediction,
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

  let tutoSync = null;
  if (
    passed &&
    (sess.session_kind || 'hourly') === 'hourly' &&
    Number(sess.hour_number || 0) >= 1 &&
    sess.user_phone &&
    sess.user_phone !== 'guest' &&
    sess.user_phone.length >= 10
  ) {
    try {
      const { complete300x8Session } = require('./waExamCoachingService');
      const { track: resolvedTutoTrack } = resolvePlanStorageKeys({
        trackInput: sess.track_key,
        board: sess.school_board,
      });
      tutoSync = await complete300x8Session({
        phone: sess.user_phone,
        courseId: resolvedTutoTrack.resolved_course_id,
        dayNumber: Number(sess.day_number || 1),
        sessionNumber: Number(sess.hour_number || 1),
        scorePct: Math.round(accuracyPct),
        notes: 'Completed via Linked TestO CBT Pass',
        learnerKey: sess.learner_key || 'primary',
        fullDayPass: Number(sess.hour_number || 0) === 8,
      }).catch(() => null);
    } catch {}
  }

  return {
    success: true,
    session_token: sess.session_token,
    status: finalStatus,
    youtube_url: sess.youtube_url || '',
    tuto_sync: tutoSync,
    day_unlock: tutoSync?.day_unlock || {
      day_number: Number(sess.day_number || 1),
      day_completed: Boolean(tutoSync?.day_completed),
      unlocked_next: Boolean(tutoSync?.unlocked_next),
      unlocked_day: tutoSync?.unlocked_day || Number(sess.day_number || 1),
    },
    exam: {
      track_key: sess.track_key,
      board: sess.school_board,
      learner_key: sess.learner_key || 'primary',
      day_number: Number(sess.day_number || 1),
      hour_number: Number(sess.hour_number || 0),
      session_kind: sess.session_kind || 'hourly',
      series_id: sess.series_id || '',
      series_item_id: sess.series_item_id || '',
      exam_title: sess.exam_title,
      strict_cbt: sess.strict_cbt !== false,
    },
    score_summary: scoreSummary,
    review,
  };
}

async function getSubmittedCbtReview(sessionToken = '') {
  await ensureTestoCbtSchema();
  if (!sessionToken) throw new Error('session_token is required');
  const res = await pool.query(
    `SELECT session_token, exam_title, track_key, school_board, learner_key, day_number, hour_number,
            strict_cbt, status, violation_count, score_summary, youtube_url, question_snapshot, responses,
            COALESCE(session_kind, 'hourly') AS session_kind, series_id, series_item_id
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
      hour_number: Number(sess.hour_number || 0),
      session_kind: sess.session_kind || 'hourly',
      series_id: sess.series_id || '',
      series_item_id: sess.series_item_id || '',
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

async function syncAdminTutoTopicsToTesto({ trackInput = 'class_10', board = 'ALL', dayNumber = 1, updatedBy = 'admin_sync' } = {}) {
  await ensureTestoCbtSchema();
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const { track, normBoard, baseCourseId, lookupKeys } = resolvePlanStorageKeys({ trackInput, board });
  const [tutoMerged, existingTestoRows] = await Promise.all([
    buildMergedHourlySlots({ trackInput: track.key, courseId: baseCourseId, board: normBoard, dayNumber: cleanDay }),
    fetchStoredDayExams(lookupKeys, cleanDay),
  ]);
  const tutoSlots = Array.isArray(tutoMerged?.slots) ? tutoMerged.slots : [];
  const savedRows = [];
  for (let i = 0; i < 8; i++) {
    const h = i + 1;
    const ts = tutoSlots[i] || {};
    const tpl = HOUR_CBT_TEMPLATES[i] || { title: `Hour ${h} CBT`, mode: 'Standard CBT' };
    let existing = null;
    for (const key of lookupKeys) {
      existing = existingTestoRows.find((r) => r.course_id === key && Number(r.hour_number) === h);
      if (existing) break;
    }
    const row = await saveAdminTestoHourExam({
      trackInput: track.key,
      board: normBoard,
      dayNumber: cleanDay,
      hourNumber: h,
      examTitle: ts.topic_title ? `${ts.topic_title} · ${tpl.title}` : (existing?.exam_title || `${track.label} Day ${cleanDay} Hour ${h} CBT`),
      subject: ts.subject || existing?.subject || 'General',
      syllabusScope: ts.micro_note ? `${ts.topic_title || ''} — ${ts.micro_note}` : (ts.topic_title || existing?.syllabus_scope || ''),
      examPattern: existing?.exam_pattern || tpl.mode,
      durationMinutes: existing?.duration_minutes,
      positiveMark: existing?.positive_mark,
      negativeMark: existing?.negative_mark,
      passingPct: existing?.passing_pct,
      strictCbt: existing ? existing.strict_cbt : undefined,
      enforceFullscreen: existing?.security_config?.enforce_fullscreen,
      blockCopyPaste: existing?.security_config?.block_copy_paste,
      trackTabSwitches: existing?.security_config?.track_tab_switches,
      maxViolations: existing?.max_violations,
      shuffleQuestions: existing?.shuffle_questions,
      shuffleOptions: existing?.shuffle_options,
      allowCalculator: existing?.allow_calculator,
      youtubeUrl: existing?.youtube_url || ts.youtube_url || '',
      notesUrl: existing?.notes_url || ts.content_url || '',
      questions: Array.isArray(existing?.questions) ? existing.questions : [],
      aiGenerated: Boolean(existing?.ai_generated),
      updatedBy,
    });
    savedRows.push(row);
  }
  return { success: true, track: track.key, board: normBoard, day_number: cleanDay, synced_hours: savedRows.length, rows: savedRows };
}

async function saveAdminTestSeries({
  seriesId = '',
  seriesCode = '',
  trackInput = 'class_10',
  board = 'ALL',
  seriesType = 'custom_series',
  titleEn = '',
  titleTa = '',
  description = '',
  scheduleStart = '',
  isPublished = true,
  updatedBy = 'admin',
} = {}) {
  await ensureTestoCbtSchema();
  if (!String(titleEn || '').trim()) throw new Error('Series Title is required');
  const { track, normBoard } = resolvePlanStorageKeys({ trackInput, board });
  const cleanTitle = String(titleEn).trim().slice(0, 180);
  const cleanTitleTa = String(titleTa || cleanTitle).trim().slice(0, 180);
  const cleanType = String(seriesType || 'custom_series').trim().slice(0, 32);
  const cleanStart = /^\d{4}-\d{2}-\d{2}$/.test(String(scheduleStart || '').trim())
    ? String(scheduleStart).trim()
    : getTodayIstStrForSeries();

  if (seriesId && String(seriesId).trim()) {
    const up = await pool.query(
      `UPDATE public.edu_test_series
       SET track_key = $2,
           school_board = $3,
           series_type = $4,
           title_en = $5,
           title_ta = $6,
           description = $7,
           schedule_start = $8::date,
           is_published = $9,
           is_admin_created = TRUE,
           updated_by = $10,
           updated_at = NOW()
       WHERE id::text = $1
       RETURNING *`,
      [String(seriesId).trim(), track.key, normBoard, cleanType, cleanTitle, cleanTitleTa, String(description || ''), cleanStart, Boolean(isPublished), String(updatedBy || 'admin').slice(0, 64)]
    );
    if (up.rows[0]) return up.rows[0];
  }

  const slug = cleanTitle.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || 'CUSTOM';
  const genCode = String(seriesCode || `${track.key.toUpperCase()}_${slug}_${Date.now().toString(36).toUpperCase()}`).slice(0, 64);

  const ins = await pool.query(
    `INSERT INTO public.edu_test_series (
       series_code, track_key, school_board, series_type, title_en, title_ta,
       description, total_tests, schedule_start, is_published, is_admin_created, updated_by, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8::date, $9, TRUE, $10, NOW())
     ON CONFLICT (series_code) DO UPDATE SET
       track_key = EXCLUDED.track_key,
       school_board = EXCLUDED.school_board,
       series_type = EXCLUDED.series_type,
       title_en = EXCLUDED.title_en,
       title_ta = EXCLUDED.title_ta,
       description = EXCLUDED.description,
       schedule_start = EXCLUDED.schedule_start,
       is_published = EXCLUDED.is_published,
       is_admin_created = TRUE,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [genCode, track.key, normBoard, cleanType, cleanTitle, cleanTitleTa, String(description || ''), cleanStart, Boolean(isPublished), String(updatedBy || 'admin').slice(0, 64)]
  );
  return ins.rows[0];
}

async function recalculateSeriesTotalTests(seriesId) {
  await pool.query(
    `UPDATE public.edu_test_series
     SET total_tests = (SELECT COUNT(*)::int FROM public.edu_test_series_items WHERE series_id::text = $1),
         updated_at = NOW()
     WHERE id::text = $1`,
    [String(seriesId)]
  ).catch(() => {});
}

async function saveAdminTestSeriesItem({
  itemId = '',
  seriesId = '',
  testNumber = 1,
  titleEn = '',
  titleTa = '',
  syllabusScope = '',
  subjectFilter = '',
  bookReferences = [],
  unlockDate = '',
  durationMinutes,
  questionCount,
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
  googleFormUrl = '',
  questions,
  aiGenerated = false,
  isPublished = true,
} = {}) {
  await ensureTestoCbtSchema();
  if (!seriesId) throw new Error('series_id is required');
  if (!String(titleEn || '').trim()) throw new Error('Test Title is required');

  const serRes = await pool.query(`SELECT * FROM public.edu_test_series WHERE id::text = $1 LIMIT 1`, [String(seriesId)]);
  const parent = serRes.rows[0];
  if (!parent) throw new Error('Parent Test Series not found');

  const defaults = getExamPatternForTrack(parent.track_key || 'class_10');
  const secCfg = resolveHourSecurityConfig(
    { strictCbt, enforceFullscreen, blockCopyPaste, trackTabSwitches, maxViolations, shuffleQuestions, shuffleOptions, allowCalculator },
    defaults
  );

  let existingQuestions = [];
  if (questions === undefined && itemId) {
    const exRes = await pool.query(`SELECT questions FROM public.edu_test_series_items WHERE id::text = $1 LIMIT 1`, [String(itemId)]);
    existingQuestions = Array.isArray(exRes.rows[0]?.questions) ? exRes.rows[0].questions : [];
  }
  const rawQs = questions !== undefined ? questions : existingQuestions;
  const normalizedQs = (Array.isArray(rawQs) ? rawQs : []).map((q, i) => normalizeQuestionItem(q, i, subjectFilter || 'General'));

  const cleanNum = Math.max(1, Number(testNumber) || 1);
  const cleanTitle = String(titleEn).trim().slice(0, 200);
  const cleanTitleTa = String(titleTa || cleanTitle).trim().slice(0, 200);
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(unlockDate || '').trim()) ? String(unlockDate).trim() : getTodayIstStrForSeries();
  const cleanDur = Math.max(3, Math.min(240, Number(durationMinutes ?? defaults.defaultMinutes)));
  const cleanPos = Math.max(0.25, Number(positiveMark ?? defaults.positiveMark));
  const cleanNeg = Math.max(0, Number(negativeMark ?? defaults.negativeMark));
  const cleanPass = Math.max(10, Math.min(100, Number(passingPct ?? defaults.passingPct)));
  const cleanQCount = normalizedQs.length > 0 ? normalizedQs.length : Math.max(5, Math.min(180, Number(questionCount ?? 10)));
  const cleanYt = sanitizeUrl(youtubeUrl);
  const cleanForm = sanitizeUrl(googleFormUrl);
  const refs = Array.isArray(bookReferences) ? bookReferences.map((x) => String(x)).filter(Boolean) : [];

  let savedRow = null;
  if (itemId && String(itemId).trim()) {
    const up = await pool.query(
      `UPDATE public.edu_test_series_items
       SET test_number = $2,
           title_en = $3,
           title_ta = $4,
           syllabus_scope = $5,
           subject_filter = $6,
           book_references = $7::text[],
           unlock_date = $8::date,
           duration_minutes = $9,
           question_count = $10,
           positive_mark = $11,
           negative_mark = $12,
           passing_pct = $13,
           track_key = $14,
           strict_cbt = $15,
           max_violations = $16,
           shuffle_questions = $17,
           shuffle_options = $18,
           allow_calculator = $19,
           security_config = $20::jsonb,
           youtube_url = $21,
           questions = $22::jsonb,
           ai_generated = $23,
           is_published = $24,
           google_form_url = $25,
           updated_at = NOW()
       WHERE id::text = $1
       RETURNING *`,
      [
        String(itemId).trim(), cleanNum, cleanTitle, cleanTitleTa, String(syllabusScope || ''),
        String(subjectFilter || ''), refs, cleanDate, cleanDur, cleanQCount, cleanPos, cleanNeg,
        cleanPass, parent.track_key, secCfg.strict_cbt, secCfg.max_violations, secCfg.shuffle_questions,
        secCfg.shuffle_options, secCfg.allow_calculator, JSON.stringify(secCfg), cleanYt,
        JSON.stringify(normalizedQs), Boolean(aiGenerated), Boolean(isPublished), cleanForm,
      ]
    );
    savedRow = up.rows[0] || null;
  }

  if (!savedRow) {
    const ins = await pool.query(
      `INSERT INTO public.edu_test_series_items (
         series_id, test_number, title_en, title_ta, syllabus_scope, subject_filter, book_references,
         unlock_date, duration_minutes, question_count, positive_mark, negative_mark, passing_pct,
         track_key, strict_cbt, max_violations, shuffle_questions, shuffle_options, allow_calculator,
         security_config, youtube_url, questions, ai_generated, is_published, google_form_url, updated_at
       ) VALUES (
         $1::uuid, $2, $3, $4, $5, $6, $7::text[],
         $8::date, $9, $10, $11, $12, $13,
         $14, $15, $16, $17, $18, $19,
         $20::jsonb, $21, $22::jsonb, $23, $24, $25, NOW()
       )
       ON CONFLICT (series_id, test_number) DO UPDATE SET
         title_en = EXCLUDED.title_en,
         title_ta = EXCLUDED.title_ta,
         syllabus_scope = EXCLUDED.syllabus_scope,
         subject_filter = EXCLUDED.subject_filter,
         book_references = EXCLUDED.book_references,
         unlock_date = EXCLUDED.unlock_date,
         duration_minutes = EXCLUDED.duration_minutes,
         question_count = EXCLUDED.question_count,
         positive_mark = EXCLUDED.positive_mark,
         negative_mark = EXCLUDED.negative_mark,
         passing_pct = EXCLUDED.passing_pct,
         track_key = EXCLUDED.track_key,
         strict_cbt = EXCLUDED.strict_cbt,
         max_violations = EXCLUDED.max_violations,
         shuffle_questions = EXCLUDED.shuffle_questions,
         shuffle_options = EXCLUDED.shuffle_options,
         allow_calculator = EXCLUDED.allow_calculator,
         security_config = EXCLUDED.security_config,
         youtube_url = EXCLUDED.youtube_url,
         questions = EXCLUDED.questions,
         ai_generated = EXCLUDED.ai_generated,
         is_published = EXCLUDED.is_published,
         google_form_url = EXCLUDED.google_form_url,
         updated_at = NOW()
       RETURNING *`,
      [
        parent.id, cleanNum, cleanTitle, cleanTitleTa, String(syllabusScope || ''),
        String(subjectFilter || ''), refs, cleanDate, cleanDur, cleanQCount, cleanPos, cleanNeg,
        cleanPass, parent.track_key, secCfg.strict_cbt, secCfg.max_violations, secCfg.shuffle_questions,
        secCfg.shuffle_options, secCfg.allow_calculator, JSON.stringify(secCfg), cleanYt,
        JSON.stringify(normalizedQs), Boolean(aiGenerated), Boolean(isPublished), cleanForm,
      ]
    );
    savedRow = ins.rows[0];
  }

  await recalculateSeriesTotalTests(parent.id);
  return savedRow;
}

async function aiGenerateAdminSeriesItem({
  seriesId = '',
  itemId = '',
  testNumber = 1,
  titleEn = '',
  subjectFilter = 'General',
  syllabusScope = '',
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
  passingPct,
  unlockDate = '',
  googleFormUrl = '',
  isPublished = true,
} = {}) {
  await ensureTestoCbtSchema();
  if (!seriesId) throw new Error('series_id is required');
  const serRes = await pool.query(`SELECT * FROM public.edu_test_series WHERE id::text = $1 LIMIT 1`, [String(seriesId)]);
  const parent = serRes.rows[0];
  if (!parent) throw new Error('Parent Test Series not found');

  const { track, normBoard } = resolvePlanStorageKeys({ trackInput: parent.track_key, board: parent.school_board });
  const pattern = getExamPatternForTrack(track.key);
  const { key: apiKey, source: geminiSource } = await resolveAdminGeminiKey({ phone, explicitKey: explicitGeminiKey });
  if (!apiKey) throw new Error('Admin Gemini API key is required. Configure it in Admin Profile first.');

  const count = Math.max(5, Math.min(30, Number(questionCount) || 10));
  const cleanTopic = String(syllabusScope || titleEn || `${parent.title_en} Test #${testNumber}`).trim();
  const prompt = `You are the Chief Exam Setter for AISOLOGY Separate Test Series: "${parent.title_en}" (${track.label}, Board: ${normBoard}, Pattern: ${pattern.patternName}).
Generate EXACTLY ${count} high-accuracy CBT multiple-choice questions for Test #${Number(testNumber) || 1}:
Subject: ${subjectFilter || 'General'}
Syllabus Scope: ${cleanTopic}
Difficulty: ${difficulty}

Return strictly valid JSON matching:
{
  "examTitle": "${titleEn || cleanTopic}",
  "examTitleTa": "தமிழ் தேர்வு தலைப்பு",
  "syllabusScope": "${cleanTopic}",
  "questions": [
    {
      "section": "${subjectFilter || 'General'}",
      "difficulty": "Easy|Medium|Hard",
      "question_en": "Clear complete question in English",
      "question_ta": "துல்லியமான தமிழ் கேள்வி",
      "options": { "A": "Opt A", "B": "Opt B", "C": "Opt C", "D": "Opt D" },
      "options_ta": { "A": "விருப்பம் A", "B": "விருப்பம் B", "C": "விருப்பம் C", "D": "விருப்பம் D" },
      "correct_option": "A",
      "explanation_en": "Step-by-step concept solution",
      "explanation_ta": "தமிழில் படிப்படியான விளக்கம்",
      "book_source_ref": "Samacheer / NCERT / Official Reference chapter"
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
  if (!gem?.reply) throw new Error('Gemini API returned empty series exam payload.');

  const parsed = JSON.parse(String(gem.reply).replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim());
  const rawQs = Array.isArray(parsed.questions) ? parsed.questions : [];
  if (!rawQs.length) throw new Error('Gemini did not return any test series questions.');
  const normalizedQs = rawQs.map((q, idx) => normalizeQuestionItem(q, idx, subjectFilter || 'General'));

  const savedItem = await saveAdminTestSeriesItem({
    itemId,
    seriesId,
    testNumber,
    titleEn: String(titleEn || parsed.examTitle || cleanTopic),
    titleTa: String(parsed.examTitleTa || titleEn || parsed.examTitle || cleanTopic),
    syllabusScope: String(syllabusScope || parsed.syllabusScope || cleanTopic),
    subjectFilter,
    unlockDate,
    durationMinutes: durationMinutes ?? pattern.defaultMinutes,
    questionCount: normalizedQs.length,
    positiveMark: positiveMark ?? pattern.positiveMark,
    negativeMark: negativeMark ?? pattern.negativeMark,
    passingPct: passingPct ?? pattern.passingPct,
    strictCbt,
    enforceFullscreen,
    blockCopyPaste,
    trackTabSwitches,
    maxViolations,
    shuffleQuestions,
    shuffleOptions,
    allowCalculator,
    youtubeUrl,
    googleFormUrl,
    questions: normalizedQs,
    aiGenerated: true,
    isPublished,
  });

  return {
    success: true,
    model: gem.model || 'gemini-2.5-flash',
    gemini_source: geminiSource,
    question_count: normalizedQs.length,
    item: savedItem,
  };
}

async function deleteAdminTestSeries(seriesId) {
  await ensureTestoCbtSchema();
  if (!seriesId) throw new Error('series_id is required');
  await pool.query(`DELETE FROM public.edu_test_series WHERE id::text = $1`, [String(seriesId)]);
  return { deleted: true, series_id: String(seriesId) };
}

async function deleteAdminTestSeriesItem(itemId) {
  await ensureTestoCbtSchema();
  if (!itemId) throw new Error('item_id is required');
  const ex = await pool.query(`DELETE FROM public.edu_test_series_items WHERE id::text = $1 RETURNING series_id`, [String(itemId)]);
  const sId = ex.rows[0]?.series_id;
  if (sId) await recalculateSeriesTotalTests(sId);
  return { deleted: true, item_id: String(itemId) };
}

function detectResourceKind(url = '', imageDataUrl = '') {
  const s = String(url || '').trim().toLowerCase();
  if (imageDataUrl && !s) return 'image';
  if (/youtube(?:-nocookie)?\.com\/|youtu\.be\//.test(s)) return 'youtube';
  if (/facebook\.com\/|fb\.watch\//.test(s)) return 'facebook';
  if (/instagram\.com\/|instagr\.am\//.test(s)) return 'instagram';
  if (/docs\.google\.com\/forms\/|forms\.gle\//.test(s)) return 'google_form';
  if (/\.pdf(?:$|\?)/.test(s)) return 'pdf';
  if (/\.(?:png|jpe?g|webp|gif)(?:$|\?)/.test(s) || imageDataUrl) return 'image';
  if (s) return 'article';
  return 'ai_lesson';
}

function isPublicHttpUrlSafe(rawUrl = '') {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (!['http:', 'https:'].includes(u.protocol)) return false;
    const host = String(u.hostname || '').toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host === '::1'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchUrlMetadataSafe(rawUrl = '') {
  const cleanUrl = sanitizeUrl(rawUrl);
  if (!cleanUrl || !isPublicHttpUrlSafe(cleanUrl)) {
    return { url: cleanUrl, fetched_title: '', fetched_description: '' };
  }
  const kind = detectResourceKind(cleanUrl);
  if (kind === 'youtube') {
    try {
      const r = await axios.get(`https://www.youtube.com/oembed?url=${encodeURIComponent(cleanUrl)}&format=json`, {
        timeout: 3500,
      });
      return {
        url: cleanUrl,
        fetched_title: String(r.data?.title || '').trim(),
        fetched_description: r.data?.author_name ? `YouTube Creator: ${r.data.author_name}` : '',
      };
    } catch {
      return { url: cleanUrl, fetched_title: '', fetched_description: '' };
    }
  }
  try {
    const r = await axios.get(cleanUrl, {
      timeout: 3500,
      maxContentLength: 220000,
      headers: {
        'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    const html = typeof r.data === 'string' ? r.data.slice(0, 80000) : '';
    const pickMeta = (prop) => {
      const rx1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
      const rx2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
      return (html.match(rx1)?.[1] || html.match(rx2)?.[1] || '').replace(/\s+/g, ' ').trim();
    };
    const titleTag = (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
    return {
      url: cleanUrl,
      fetched_title: pickMeta('og:title') || titleTag,
      fetched_description: pickMeta('og:description') || pickMeta('description'),
    };
  } catch {
    return { url: cleanUrl, fetched_title: '', fetched_description: '' };
  }
}

async function listUnifiedCourses({ includeUnpublished = false } = {}) {
  await ensureTestoCbtSchema();
  const { ensureAdhocCoursesLoaded, getAllKnownCatalogEntries } = require('./waExamCoachingService');
  await ensureAdhocCoursesLoaded(true).catch(() => {});
  return getAllKnownCatalogEntries(includeUnpublished);
}

async function saveAdminAdhocCourse({
  trackKey = '',
  courseId = '',
  label = '',
  shortLabel = '',
  boardDefault = 'ALL',
  boardLocked = false,
  domain = 'career',
  category = 'custom',
  portalTag = '',
  qbankCategory = '10th',
  marksRight = 1,
  marksWrong = 0,
  description = '',
  syllabusUnits = [],
  isPublished = true,
  updatedBy = 'admin',
} = {}) {
  await ensureTestoCbtSchema();
  const { upsertAdhocCacheEntry } = require('./waExamCoachingService');
  const rawSlug = String(trackKey || label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  if (!rawSlug) throw new Error('track_key or course label is required');
  if (!String(label || '').trim()) throw new Error('Course label/title is required');

  const cleanLabel = String(label).trim().slice(0, 160);
  const cleanCourseId = String(courseId || `custom-${rawSlug}`).trim().slice(0, 64);
  const cleanBoard = String(boardDefault || 'ALL').trim().toUpperCase().slice(0, 24);
  const cleanUnits = Array.isArray(syllabusUnits) ? syllabusUnits : [];

  const res = await pool.query(
    `INSERT INTO public.edu_adhoc_courses (
       track_key, course_id, label, short_label, academic_class, board_default, board_locked,
       domain, category, portal_tag, qbank_category, marks_right, marks_wrong,
       description, syllabus_units, is_published, updated_by, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8, $9, $10, $11, $12, $13,
       $14, $15::jsonb, $16, $17, NOW()
     )
     ON CONFLICT (track_key) DO UPDATE SET
       course_id = EXCLUDED.course_id,
       label = EXCLUDED.label,
       short_label = EXCLUDED.short_label,
       academic_class = EXCLUDED.academic_class,
       board_default = EXCLUDED.board_default,
       board_locked = EXCLUDED.board_locked,
       domain = EXCLUDED.domain,
       category = EXCLUDED.category,
       portal_tag = EXCLUDED.portal_tag,
       qbank_category = EXCLUDED.qbank_category,
       marks_right = EXCLUDED.marks_right,
       marks_wrong = EXCLUDED.marks_wrong,
       description = EXCLUDED.description,
       syllabus_units = EXCLUDED.syllabus_units,
       is_published = EXCLUDED.is_published,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [
      rawSlug,
      cleanCourseId,
      cleanLabel,
      String(shortLabel || cleanLabel).slice(0, 64),
      rawSlug.toUpperCase(),
      cleanBoard,
      Boolean(boardLocked),
      String(domain || 'career').slice(0, 32),
      String(category || 'custom').slice(0, 48),
      String(portalTag || `${cleanLabel} Track`).slice(0, 96),
      String(qbankCategory || '10th').slice(0, 64),
      Math.max(0.25, Number(marksRight ?? 1)),
      Math.max(0, Number(marksWrong ?? 0)),
      String(description || ''),
      JSON.stringify(cleanUnits),
      Boolean(isPublished),
      String(updatedBy || 'admin').slice(0, 64),
    ]
  );

  const row = res.rows[0] || {
    track_key: rawSlug,
    course_id: cleanCourseId,
    label: cleanLabel,
    short_label: shortLabel || cleanLabel,
    academic_class: rawSlug.toUpperCase(),
    board_default: cleanBoard,
    board_locked: Boolean(boardLocked),
    domain,
    category,
    portal_tag: portalTag || cleanLabel,
    qbank_category: qbankCategory,
    marks_right: Number(marksRight ?? 1),
    marks_wrong: Number(marksWrong ?? 0),
    description,
    syllabus_units: cleanUnits,
    is_published: Boolean(isPublished),
  };
  const catalogEntry = upsertAdhocCacheEntry(row);
  return { row, catalog_entry: catalogEntry };
}

async function deleteAdminAdhocCourse(trackKey) {
  await ensureTestoCbtSchema();
  const { removeAdhocCacheEntry } = require('./waExamCoachingService');
  const k = String(trackKey || '').trim().toLowerCase();
  if (!k) throw new Error('track_key is required');
  await pool.query(`DELETE FROM public.edu_adhoc_courses WHERE track_key = $1`, [k]);
  removeAdhocCacheEntry(k);
  return { deleted: true, track_key: k };
}

async function saveAdminResource({
  id = '',
  trackInput = 'class_10',
  board = 'ALL',
  dayNumber = null,
  hourNumber = null,
  seriesItemId = '',
  targetApp = 'both',
  resourceKind = '',
  title = '',
  url = '',
  imageDataUrl = '',
  notes = '',
  aiSummaryEn = '',
  aiSummaryTa = '',
  aiNotesMarkdown = '',
  studyPayload = {},
  isPublished = true,
  updatedBy = 'admin',
} = {}) {
  await ensureTestoCbtSchema();
  const { track, normBoard } = resolvePlanStorageKeys({ trackInput, board });
  const cleanUrl = sanitizeUrl(url);
  const cleanImage = String(imageDataUrl || '').trim();
  const kind = String(resourceKind || detectResourceKind(cleanUrl, cleanImage)).slice(0, 32);
  const cleanTarget = ['tuto', 'testo', 'both'].includes(String(targetApp || 'both').toLowerCase())
    ? String(targetApp || 'both').toLowerCase()
    : 'both';
  const cleanDay = dayNumber ? Math.max(1, Math.min(365, Number(dayNumber))) : null;
  const cleanHour = hourNumber ? Math.max(1, Math.min(8, Number(hourNumber))) : null;
  const cleanTitle = String(title || `${kind.toUpperCase()} Resource (${track.label})`).trim().slice(0, 200);
  const cleanPayload = studyPayload && typeof studyPayload === 'object' ? studyPayload : {};

  if (id && String(id).trim()) {
    const up = await pool.query(
      `UPDATE public.edu_admin_resources
       SET track_key = $2, school_board = $3, day_number = $4, hour_number = $5,
           series_item_id = $6, target_app = $7, resource_kind = $8, title = $9,
           url = $10, image_data_url = $11, notes = $12, ai_summary_en = $13,
           ai_summary_ta = $14, ai_notes_markdown = $15, study_payload = $16::jsonb,
           is_published = $17, updated_by = $18, updated_at = NOW()
       WHERE id::text = $1
       RETURNING *`,
      [
        String(id).trim(), track.key, normBoard, cleanDay, cleanHour,
        String(seriesItemId || ''), cleanTarget, kind, cleanTitle,
        cleanUrl, cleanImage, String(notes || ''), String(aiSummaryEn || ''),
        String(aiSummaryTa || ''), String(aiNotesMarkdown || ''), JSON.stringify(cleanPayload),
        Boolean(isPublished), String(updatedBy || 'admin').slice(0, 64),
      ]
    );
    if (up.rows[0]) return up.rows[0];
  }

  const ins = await pool.query(
    `INSERT INTO public.edu_admin_resources (
       track_key, school_board, day_number, hour_number, series_item_id,
       target_app, resource_kind, title, url, image_data_url, notes,
       ai_summary_en, ai_summary_ta, ai_notes_markdown, study_payload, is_published, updated_by, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,NOW())
     RETURNING *`,
    [
      track.key, normBoard, cleanDay, cleanHour, String(seriesItemId || ''),
      cleanTarget, kind, cleanTitle, cleanUrl, cleanImage, String(notes || ''),
      String(aiSummaryEn || ''), String(aiSummaryTa || ''), String(aiNotesMarkdown || ''),
      JSON.stringify(cleanPayload), Boolean(isPublished), String(updatedBy || 'admin').slice(0, 64),
    ]
  );
  return ins.rows[0] || {
    id: `res_${Date.now()}`,
    track_key: track.key,
    school_board: normBoard,
    day_number: cleanDay,
    hour_number: cleanHour,
    series_item_id: String(seriesItemId || ''),
    target_app: cleanTarget,
    resource_kind: kind,
    title: cleanTitle,
    url: cleanUrl,
    image_data_url: cleanImage,
    notes: String(notes || ''),
    ai_summary_en: String(aiSummaryEn || ''),
    ai_summary_ta: String(aiSummaryTa || ''),
    ai_notes_markdown: String(aiNotesMarkdown || ''),
    study_payload: cleanPayload,
    is_published: Boolean(isPublished),
  };
}

async function getAdminResourceById(id) {
  await ensureTestoCbtSchema();
  if (!id) return null;
  const res = await pool.query(
    `SELECT * FROM public.edu_admin_resources WHERE id::text = $1 LIMIT 1`,
    [String(id)]
  ).catch(() => ({ rows: [] }));
  return res.rows[0] || null;
}

async function listCourseResources({
  trackInput = 'class_10',
  board = 'ALL',
  targetApp = '',
  dayNumber = null,
  includeUnpublished = false,
  limit = 25,
} = {}) {
  await ensureTestoCbtSchema();
  const { track, normBoard } = resolvePlanStorageKeys({ trackInput, board });
  const conds = [];
  const params = [];

  if (!includeUnpublished) {
    conds.push(`COALESCE(is_published, TRUE) = TRUE`);
  }
  if (trackInput && String(trackInput).toUpperCase() !== 'ALL') {
    params.push(track.key);
    conds.push(`(track_key = $${params.length} OR track_key = 'all')`);
  }
  if (normBoard && normBoard !== 'ALL') {
    params.push(normBoard);
    conds.push(`(school_board = $${params.length} OR school_board = 'ALL')`);
  }
  const tApp = String(targetApp || '').toLowerCase();
  if (tApp === 'tuto' || tApp === 'testo') {
    params.push(tApp);
    conds.push(`(target_app = $${params.length} OR target_app = 'both')`);
  }
  if (dayNumber) {
    params.push(Number(dayNumber));
    conds.push(`(day_number IS NULL OR day_number = $${params.length})`);
  }

  params.push(Math.max(1, Math.min(100, Number(limit) || 25)));
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const res = await pool.query(
    `SELECT * FROM public.edu_admin_resources ${where} ORDER BY updated_at DESC LIMIT $${params.length}`,
    params
  ).catch(() => ({ rows: [] }));
  return res.rows || [];
}

async function deleteAdminResource(id) {
  await ensureTestoCbtSchema();
  if (!id) throw new Error('resource id is required');
  await pool.query(`DELETE FROM public.edu_admin_resources WHERE id::text = $1`, [String(id)]);
  return { deleted: true, id: String(id) };
}

async function generateAiContentFromAdminMedia({
  trackInput = 'class_10',
  board = 'ALL',
  dayNumber = 1,
  hourNumber = 1,
  seriesId = '',
  seriesItemId = '',
  testNumber = 1,
  targetApp = 'both', // 'tuto' | 'testo' | 'both' | 'full_day_8h' | 'pdf_oneliner'
  mode = '',          // optional override: 'tuto_hour' | 'full_day_8h' | 'testo_cbt' | 'pdf_oneliner' | 'all_in_one'
  title = '',
  promptText = '',
  sourceUrl = '',
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  questionCount = 8,
  phone = '',
  explicitGeminiKey = '',
  autoPublish = true,
  updatedBy = 'admin_ai',
} = {}) {
  await ensureTestoCbtSchema();
  const { track, normBoard } = resolvePlanStorageKeys({ trackInput, board });
  const pattern = getExamPatternForTrack(track.key);
  const { key: apiKey, source: geminiSource } = await resolveAdminGeminiKey({ phone, explicitKey: explicitGeminiKey });
  if (!apiKey) {
    throw new Error('Admin Gemini API key is required. Configure it in Admin Profile first.');
  }

  const cleanUrl = sanitizeUrl(sourceUrl);
  const cleanImage = String(imageBase64 || '').trim();
  const resourceKind = detectResourceKind(cleanUrl, cleanImage);
  const urlMeta = cleanUrl ? await fetchUrlMetadataSafe(cleanUrl).catch(() => ({ fetched_title: '', fetched_description: '' })) : {};
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const cleanHour = Math.max(1, Math.min(8, Number(hourNumber) || 1));
  const qCount = Math.max(3, Math.min(25, Number(questionCount) || 8));
  const effMode = String(mode || (targetApp === 'full_day_8h' ? 'full_day_8h' : targetApp === 'pdf_oneliner' ? 'pdf_oneliner' : targetApp) || 'all_in_one').toLowerCase();
  const wantFullDay = effMode === 'full_day_8h';

  const mediaHint = [
    cleanUrl ? `Shared Link (${resourceKind}): ${cleanUrl}` : '',
    urlMeta.fetched_title ? `Extracted Post/Video Title: ${urlMeta.fetched_title}` : '',
    urlMeta.fetched_description ? `Extracted Description/Context: ${urlMeta.fetched_description}` : '',
    cleanImage ? `An educational image / screenshot / worksheet photo is attached for visual AI extraction.` : '',
    title ? `Admin Title / Idea: ${title}` : '',
    promptText ? `Admin Instructions / Notes: ${promptText}` : '',
  ].filter(Boolean).join('\n');

  const prompt = `You are the Master Academic Director & Exam Designer for AISOLOGY (${track.label}, Board: ${normBoard}).
Turn the Admin's shared content/idea below into a complete, accurate bilingual (English + தமிழ்) learning & assessment package:
Target Course: ${track.label} (${track.key}, Board: ${normBoard})
Day ${cleanDay} · Hour ${cleanHour}
Creation Mode: ${effMode}
${mediaHint || 'Generate concept notes, one-liners, and choose-the-best-answer MCQs.'}

Respond strictly with valid JSON matching:
{
  "title_en": "Clear academic title (<=120 chars)",
  "title_ta": "தமிழ் தலைப்பு",
  "subject": "Core Subject Name",
  "summary_en": "3-sentence crisp conceptual summary in English",
  "summary_ta": "3-4 வாக்கியங்களில் எளிய தமிழ் விளக்கம்",
  "one_liners": [
    { "en": "High-yield exam one-liner fact 1", "ta": "தமிழ் ஒரு-வரி குறிப்பு 1" },
    { "en": "High-yield exam one-liner fact 2", "ta": "தமிழ் ஒரு-வரி குறிப்பு 2" }
  ],
  "tuto_notes_markdown": "Detailed structured lesson notes with formulas/memory tips in English + தமிழ்",
  ${wantFullDay ? `"eight_hours": [
    { "hour_number": 1, "subject": "Subject", "topic_title": "Hour 1 Topic", "micro_note": "1-sentence goal", "ai_content_markdown": "Study notes for Hour 1" }
  ],` : ''}
  "questions": [
    {
      "section": "Core Subject",
      "difficulty": "Medium",
      "question_en": "Choose the best answer MCQ question",
      "question_ta": "சரியான விடையைத் தேர்ந்தெடுக்கவும்",
      "options": { "A": "Opt A", "B": "Opt B", "C": "Opt C", "D": "Opt D" },
      "options_ta": { "A": "விருப்பம் A", "B": "விருப்பம் B", "C": "விருப்பம் C", "D": "விருப்பம் D" },
      "correct_option": "A",
      "explanation_en": "Step-by-step concept explanation",
      "explanation_ta": "தமிழ் விளக்கம்",
      "book_source_ref": "Curriculum Reference"
    }
  ]
}
Include at least 8 sharp one_liners${wantFullDay ? ', ALL 8 progressively structured hours inside eight_hours,' : ''} and EXACTLY ${qCount} questions in questions.`;

  const gem = await callGemini({
    apiKey,
    userPrompt: prompt,
    imageData: cleanImage ? { mimeType: imageMimeType || 'image/jpeg', data: cleanImage.replace(/^data:[^;]+;base64,/, '') } : null,
    maxOutputTokens: 4096,
    responseMimeType: 'application/json',
    timeoutMs: 32000,
  });
  if (!gem?.reply) throw new Error('Gemini API returned empty AI content.');

  const parsed = JSON.parse(String(gem.reply).replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim());
  const normalizedQs = (Array.isArray(parsed.questions) ? parsed.questions : []).map((q, idx) =>
    normalizeQuestionItem(q, idx, parsed.subject || 'General')
  );
  const oneLiners = Array.isArray(parsed.one_liners) ? parsed.one_liners : [];
  const finalTitle = String(title || parsed.title_en || urlMeta.fetched_title || `${track.label} Day ${cleanDay} Resource`).trim();
  const oneLinerMd = oneLiners.length
    ? `\n\n### ⚡ High-Yield One-Liners\n` +
      oneLiners.map((ol, i) => `${i + 1}. **${typeof ol === 'object' ? (ol.en || '') : ol}**${typeof ol === 'object' && ol.ta ? `\n   _${ol.ta}_` : ''}`).join('\n')
    : '';
  const finalNotesMd = String(
    (parsed.tuto_notes_markdown || `### ${finalTitle}\n\n${parsed.summary_en || ''}`) + oneLinerMd
  ).trim();

  let savedResource = null;
  let savedTutoPlan = null;
  let savedTestoExam = null;
  let savedSeriesItem = null;

  if (autoPublish) {
    const imgToStore = cleanImage
      ? (cleanImage.startsWith('data:') ? cleanImage : `data:${imageMimeType || 'image/jpeg'};base64,${cleanImage}`)
      : '';

    const publishTuto = ['tuto', 'tuto_hour', 'both', 'all_in_one', 'full_day_8h', 'pdf_oneliner'].includes(effMode);
    const publishTesto = ['testo', 'testo_cbt', 'both', 'all_in_one', 'pdf_oneliner'].includes(effMode);
    const targetAppDb = publishTuto && publishTesto ? 'both' : (publishTesto ? 'testo' : 'tuto');

    savedResource = await saveAdminResource({
      trackInput: track.key,
      board: normBoard,
      dayNumber: cleanDay,
      hourNumber: cleanHour,
      seriesItemId: String(seriesItemId || ''),
      targetApp: targetAppDb,
      resourceKind,
      title: finalTitle,
      url: cleanUrl,
      imageDataUrl: imgToStore.length <= 450000 ? imgToStore : '',
      notes: promptText || urlMeta.fetched_description || parsed.summary_en || '',
      aiSummaryEn: parsed.summary_en || '',
      aiSummaryTa: parsed.summary_ta || '',
      aiNotesMarkdown: finalNotesMd,
      studyPayload: {
        one_liners: oneLiners,
        questions: normalizedQs,
        subject: parsed.subject || 'General',
        title_ta: parsed.title_ta || finalTitle,
      },
      isPublished: true,
      updatedBy,
    });

    if (publishTuto) {
      const { saveAdminHourlyPlan } = require('./tutoHourlyPlanService');
      const existingMerged = await buildMergedHourlySlots({ trackInput: track.key, board: normBoard, dayNumber: cleanDay });
      const aiEight = Array.isArray(parsed.eight_hours) ? parsed.eight_hours : [];
      const nextSlots = (existingMerged.slots || []).map((s, idx) => {
        const hr = Number(s.hour_number || idx + 1);
        const aiH = aiEight.find((x) => Number(x.hour_number) === hr) || aiEight[idx];
        if (wantFullDay && aiH) {
          return {
            ...s,
            subject: aiH.subject || parsed.subject || s.subject,
            topic_title: aiH.topic_title || finalTitle,
            micro_note: aiH.micro_note || parsed.summary_en || s.micro_note,
            youtube_url: hr === cleanHour && resourceKind === 'youtube' ? cleanUrl : (s.youtube_url || ''),
            content_url: hr === cleanHour && resourceKind !== 'youtube' && cleanUrl ? cleanUrl : (s.content_url || ''),
            ai_content_markdown: aiH.ai_content_markdown || (hr === cleanHour ? finalNotesMd : s.ai_content_markdown || ''),
            has_ai_content: true,
          };
        }
        if (hr !== cleanHour) return s;
        return {
          ...s,
          subject: parsed.subject || s.subject,
          topic_title: finalTitle,
          micro_note: parsed.summary_en || promptText || s.micro_note,
          youtube_url: resourceKind === 'youtube' ? cleanUrl : (s.youtube_url || ''),
          content_url: resourceKind !== 'youtube' && cleanUrl ? cleanUrl : (s.content_url || ''),
          ai_content_markdown: finalNotesMd,
          has_ai_content: true,
        };
      });
      savedTutoPlan = await saveAdminHourlyPlan({
        trackInput: track.key,
        board: normBoard,
        dayNumber: cleanDay,
        hourlySlots: nextSlots,
        updatedBy,
      }).catch(() => null);
    }

    if (publishTesto && normalizedQs.length > 0) {
      if (seriesId) {
        savedSeriesItem = await saveAdminTestSeriesItem({
          itemId: seriesItemId,
          seriesId,
          testNumber,
          titleEn: finalTitle,
          titleTa: parsed.title_ta || finalTitle,
          syllabusScope: parsed.summary_en || promptText || finalTitle,
          subjectFilter: parsed.subject || 'General',
          youtubeUrl: resourceKind === 'youtube' ? cleanUrl : '',
          googleFormUrl: resourceKind === 'google_form' ? cleanUrl : '',
          questions: normalizedQs,
          aiGenerated: true,
          isPublished: true,
        }).catch(() => null);
      } else {
        savedTestoExam = await saveAdminTestoHourExam({
          trackInput: track.key,
          board: normBoard,
          dayNumber: cleanDay,
          hourNumber: cleanHour,
          examTitle: finalTitle,
          examTitleTa: parsed.title_ta || finalTitle,
          subject: parsed.subject || 'General',
          syllabusScope: parsed.summary_en || promptText || finalTitle,
          examPattern: pattern.patternName,
          durationMinutes: pattern.defaultMinutes,
          positiveMark: pattern.positiveMark,
          negativeMark: pattern.negativeMark,
          passingPct: pattern.passingPct,
          youtubeUrl: resourceKind === 'youtube' ? cleanUrl : '',
          googleFormUrl: resourceKind === 'google_form' ? cleanUrl : '',
          notesUrl: !['youtube', 'google_form'].includes(resourceKind) && cleanUrl ? cleanUrl : '',
          questions: normalizedQs,
          aiGenerated: true,
          updatedBy,
        }).catch(() => null);
      }
    }
  }

  return {
    success: true,
    model: gem.model || 'gemini-2.5-flash',
    gemini_source: geminiSource,
    resource_kind: resourceKind,
    mode: effMode,
    extracted_meta: urlMeta,
    title_en: finalTitle,
    title_ta: parsed.title_ta || finalTitle,
    subject: parsed.subject || 'General',
    summary_en: parsed.summary_en || '',
    summary_ta: parsed.summary_ta || '',
    one_liners: oneLiners,
    ai_notes_markdown: finalNotesMd,
    questions: normalizedQs,
    saved_resource: savedResource,
    saved_tuto_plan: Boolean(savedTutoPlan),
    saved_testo_exam: Boolean(savedTestoExam),
    saved_series_item: savedSeriesItem,
    pdf_download_path: savedResource?.id ? `/api/testo/resources/${savedResource.id}/pdf` : '',
    print_sheet_path: savedResource?.id ? `/api/testo/resources/${savedResource.id}/print` : '',
  };
}

async function getTrackCohortLeaderboard({ trackKey = '', phone = '', limit = 15 } = {}) {
  await ensureTestoCbtSchema();
  const cleanTrack = String(trackKey || '').trim().toLowerCase();
  const { clean10 } = normalizePhone(phone || '');
  const maxRows = Math.max(3, Math.min(50, Number(limit) || 15));

  const res = await pool
    .query(
      `SELECT user_phone,
              COALESCE(MAX(NULLIF(TRIM(user_name), '')), 'Learner') AS learner_name,
              ROUND(AVG(accuracy_percentage)::numeric, 1) AS avg_accuracy,
              MAX(accuracy_percentage)::numeric AS best_accuracy,
              COUNT(*)::int AS tests_taken,
              COALESCE(SUM(score), 0)::int AS total_score
       FROM public.tuto_student_test_results
       WHERE ($1 = '' OR LOWER(COALESCE(category, '')) = $1)
       GROUP BY user_phone
       ORDER BY AVG(accuracy_percentage) DESC, COUNT(*) DESC
       LIMIT $2`,
      [cleanTrack, maxRows]
    )
    .catch(() => ({ rows: [] }));

  const leaders = (res.rows || []).map((r, i) => ({
    rank: i + 1,
    learner_name: r.learner_name || 'Learner',
    phone_masked: r.user_phone ? `••••${String(r.user_phone).slice(-4)}` : '••••',
    is_me: Boolean(clean10 && r.user_phone === clean10),
    avg_accuracy: Number(r.avg_accuracy || 0),
    best_accuracy: Number(r.best_accuracy || 0),
    tests_taken: Number(r.tests_taken || 0),
    total_score: Number(r.total_score || 0),
  }));

  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const daysToSun = (7 - istNow.getUTCDay()) % 7;
  const nextSun = new Date(istNow.getTime() + daysToSun * 86400000).toISOString().slice(0, 10);

  return {
    track_key: cleanTrack || 'all',
    leaders,
    my_rank: leaders.find((l) => l.is_me)?.rank || null,
    sunday_mega_test: {
      title: 'AISOLOGY Sunday Mega Cohort Test',
      next_date_ist: nextSun,
      window_ist: '10:00 AM – 08:00 PM IST',
      rewards: 'Real State/District Percentile + Topper Badge',
    },
  };
}

module.exports = {
  ensureTestoCbtSchema,
  getExamPatternForTrack,
  getTestoDaySchedule,
  saveAdminTestoHourExam,
  generateAdminAiCbtExam,
  syncAdminTutoTopicsToTesto,
  listSeparateTestSeries,
  saveAdminTestSeries,
  saveAdminTestSeriesItem,
  aiGenerateAdminSeriesItem,
  deleteAdminTestSeries,
  deleteAdminTestSeriesItem,
  listUnifiedCourses,
  saveAdminAdhocCourse,
  deleteAdminAdhocCourse,
  detectResourceKind,
  fetchUrlMetadataSafe,
  saveAdminResource,
  getAdminResourceById,
  listCourseResources,
  deleteAdminResource,
  generateAiContentFromAdminMedia,
  startSecureCbtSession,
  saveCbtProgressHeartbeat,
  reportCbtProctorViolation,
  submitSecureCbtSession,
  getSubmittedCbtReview,
  listStudentCbtHistory,
  summarizeCbtHistory,
  findCoursesMissingNextDayTestoExams,
  normalizeQuestionItem,
  getTrackCohortLeaderboard,
};
