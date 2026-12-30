const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { generateUniqueTenClassesForDay } = require('../curriculum365');
const { awardStudentQuizXp } = require('./autoBotEngine');

const EXAM_TRACK_CATALOG = [
  { key: 'lkg', label: 'LKG Foundation', academic_class: 'LKG', board_default: 'TNSB', course_id: 'school-lkg', day_candidates: ['school-lkg'], qbank_category: 'LKG to 5th Grade', marks_right: 1, marks_wrong: 0, portal_tag: 'KG Foundation' },
  { key: 'ukg', label: 'UKG Early Mastery', academic_class: 'UKG', board_default: 'TNSB', course_id: 'school-ukg', day_candidates: ['school-ukg'], qbank_category: 'LKG to 5th Grade', marks_right: 1, marks_wrong: 0, portal_tag: 'KG Foundation' },
  { key: 'class_1', label: '1st Standard', academic_class: 'class_1', board_default: 'TNSB', course_id: 'school-std-1', day_candidates: ['school-std-1'], qbank_category: 'LKG to 5th Grade', marks_right: 1, marks_wrong: 0, portal_tag: 'Primary CBSE/TNSB' },
  { key: 'class_2', label: '2nd Standard', academic_class: 'class_2', board_default: 'TNSB', course_id: 'school-std-2', day_candidates: ['school-std-2'], qbank_category: 'LKG to 5th Grade', marks_right: 1, marks_wrong: 0, portal_tag: 'Primary CBSE/TNSB' },
  { key: 'class_3', label: '3rd Standard', academic_class: 'class_3', board_default: 'TNSB', course_id: 'school-std-3', day_candidates: ['school-std-3'], qbank_category: 'LKG to 5th Grade', marks_right: 1, marks_wrong: 0, portal_tag: 'Primary CBSE/TNSB' },
  { key: 'class_4', label: '4th Standard', academic_class: 'class_4', board_default: 'TNSB', course_id: 'school-std-4', day_candidates: ['school-std-4'], qbank_category: 'LKG to 5th Grade', marks_right: 1, marks_wrong: 0, portal_tag: 'Primary CBSE/TNSB' },
  { key: 'class_5', label: '5th Standard', academic_class: 'class_5', board_default: 'TNSB', course_id: 'school-std-5', day_candidates: ['school-std-5'], qbank_category: 'LKG to 5th Grade', marks_right: 1, marks_wrong: 0, portal_tag: 'Primary CBSE/TNSB' },
  { key: 'class_6', label: '6th Standard', academic_class: 'class_6', board_default: 'TNSB', course_id: 'school-std-6', day_candidates: ['school-std-6', 'school-std-9'], qbank_category: '10th', marks_right: 1, marks_wrong: 0, portal_tag: 'Middle CBSE/TNSB' },
  { key: 'class_7', label: '7th Standard', academic_class: 'class_7', board_default: 'TNSB', course_id: 'school-std-7', day_candidates: ['school-std-7', 'school-std-9'], qbank_category: '10th', marks_right: 1, marks_wrong: 0, portal_tag: 'Middle CBSE/TNSB' },
  { key: 'class_8', label: '8th Standard (NTSE)', academic_class: 'class_8', board_default: 'TNSB', course_id: 'school-std-8', day_candidates: ['school-std-8', 'school-std-9'], qbank_category: '10th', marks_right: 1, marks_wrong: 0, portal_tag: 'NTSE & Middle Board' },
  { key: 'class_9', label: '9th Standard', academic_class: 'class_9', board_default: 'TNSB', course_id: 'school-std-9', day_candidates: ['school-std-9'], qbank_category: '10th', marks_right: 1, marks_wrong: 0, portal_tag: 'High School Board' },
  { key: 'class_10', label: '10th Board (CBSE/TNSB SSLC)', academic_class: 'class_10', board_default: 'TNSB', course_id: 'school-std-10', day_candidates_tnsb: ['tnsb-ta-10', 'tnsb-en-10', 'school-std-10'], day_candidates_cbse: ['cbse-10', 'school-std-10'], qbank_category: '10th', marks_right: 1, marks_wrong: 0, portal_tag: '10th Board Exam' },
  { key: 'class_11', label: '11th (+1 Higher Secondary)', academic_class: 'class_11', board_default: 'TNSB', course_id: 'school-std-11', day_candidates_tnsb: ['tnsb-ta-12-sci', 'school-std-12'], day_candidates_cbse: ['cbse-12-sci', 'school-std-12'], qbank_category: '12th', marks_right: 1, marks_wrong: 0, portal_tag: '+1 CBSE/TNSB' },
  { key: 'class_12', label: '12th Board (CBSE/TNSB HSC)', academic_class: 'class_12', board_default: 'TNSB', course_id: 'school-std-12', day_candidates_tnsb: ['tnsb-ta-12-sci', 'school-std-12'], day_candidates_cbse: ['cbse-12-sci', 'school-std-12'], qbank_category: '12th', marks_right: 1, marks_wrong: 0, portal_tag: '12th Board Centum' },
  { key: 'neet', label: 'NEET (UG) Medical (/720)', academic_class: 'NEET', board_default: 'CBSE', course_id: 'entrance-neet', day_candidates: ['entrance-neet', 'exam-neet-ug'], qbank_category: 'NEET / JEE', marks_right: 4, marks_wrong: 1, portal_tag: 'NTA NEET Medical' },
  { key: 'jee', label: 'JEE Main & Advanced', academic_class: 'JEE', board_default: 'CBSE', course_id: 'entrance-jee', day_candidates: ['entrance-jee'], qbank_category: 'NEET / JEE', marks_right: 4, marks_wrong: 1, portal_tag: 'IIT/NIT JEE' },
  { key: 'nda', label: 'NDA & Defence Services', academic_class: 'NDA', board_default: 'CBSE', course_id: 'defense-exams', day_candidates: ['defense-exams', 'upsc-cse'], qbank_category: 'TNPSC / UPSC / Govt Exams', marks_right: 2.5, marks_wrong: 0.83, portal_tag: 'UPSC NDA/CDS' },
  { key: 'gate', label: 'GATE Engineering (CS / ECE / Mech / Civil)', academic_class: 'GATE', board_default: 'CBSE', course_id: 'exam-gate-engineering', day_candidates: ['exam-gate-engineering', 'college-engg-pro'], qbank_category: 'JEE', marks_right: 2, marks_wrong: 0.66, portal_tag: 'GATE PG & PSU' },
  { key: 'cuet', label: 'CUET (UG / PG Central Universities)', academic_class: 'CUET', board_default: 'CBSE', course_id: 'school-std-12', day_candidates: ['school-std-12', 'cbse-12-sci'], qbank_category: '12th', marks_right: 5, marks_wrong: 1, portal_tag: 'NTA CUET Admission' },
  { key: 'clat', label: 'CLAT Law Entrance (NLU)', academic_class: 'CLAT', board_default: 'CBSE', course_id: 'upsc-cse', day_candidates: ['upsc-cse'], qbank_category: 'Aptitude & Reasoning', marks_right: 1, marks_wrong: 0.25, portal_tag: 'CLAT National Law' },
  { key: 'tnpsc_1', label: 'TNPSC Group 1', academic_class: 'TNPSC_1', board_default: 'TNSB', course_id: 'tnpsc-group1', day_candidates: ['tnpsc-group1', 'exam-tnpsc-grp1'], qbank_category: 'TNPSC Group 1', marks_right: 1.5, marks_wrong: 0, portal_tag: 'TNPSC Group 1' },
  { key: 'tnpsc_2', label: 'TNPSC Group 2 & 2A', academic_class: 'TNPSC_2', board_default: 'TNSB', course_id: 'tnpsc-group2', day_candidates: ['tnpsc-group2', 'tnpsc-group4'], qbank_category: 'TNPSC', marks_right: 1.5, marks_wrong: 0, portal_tag: 'TNPSC Group 2/2A' },
  { key: 'tnpsc_4', label: 'TNPSC Group 4 & VAO', academic_class: 'TNPSC_4', board_default: 'TNSB', course_id: 'tnpsc-group4', day_candidates: ['tnpsc-group4', 'exam-tnpsc-grp4'], qbank_category: 'TNPSC', marks_right: 1.5, marks_wrong: 0, portal_tag: 'TNPSC Group 4/VAO' },
  { key: 'tnusrb', label: 'TNUSRB Police SI & Constable', academic_class: 'TNUSRB', board_default: 'TNSB', course_id: 'exam-tnusrb-police', day_candidates: ['exam-tnusrb-police', 'tnpsc-group4'], qbank_category: 'TNPSC', marks_right: 1, marks_wrong: 0, portal_tag: 'TN Police Uniformed' },
  { key: 'trb_tet', label: 'TRB PG/BT & TNTET Teacher Exams', academic_class: 'TRB_TET', board_default: 'TNSB', course_id: 'exam-trb-tntet-teacher', day_candidates: ['exam-trb-tntet-teacher', 'tnpsc-group4'], qbank_category: 'TNPSC', marks_right: 1, marks_wrong: 0, portal_tag: 'TN Teacher Eligibility' },
  { key: 'upsc', label: 'UPSC CSE (IAS / IPS / IFS)', academic_class: 'UPSC', board_default: 'CBSE', course_id: 'upsc-cse', day_candidates: ['upsc-cse'], qbank_category: 'TNPSC / UPSC / Govt Exams', marks_right: 2, marks_wrong: 0.66, portal_tag: 'UPSC Civil Services' },
  { key: 'ifs', label: 'UPSC IFS (Indian Forest Service)', academic_class: 'IFS', board_default: 'CBSE', course_id: 'ifs-forest', day_candidates: ['ifs-forest', 'upsc-cse'], qbank_category: 'TNPSC / UPSC / Govt Exams', marks_right: 2, marks_wrong: 0.66, portal_tag: 'IFS Forestry & Ecology' },
  { key: 'mba', label: 'MBA (CAT / XAT / TANCET)', academic_class: 'MBA', board_default: 'CBSE', course_id: 'mba-cat-tancet', day_candidates: ['mba-cat-tancet'], qbank_category: 'Aptitude & Reasoning', marks_right: 3, marks_wrong: 1, portal_tag: 'CAT / TANCET MBA Prep' },
  { key: 'banking', label: 'Banking (IBPS PO / SBI / RBI)', academic_class: 'BANKING', board_default: 'CBSE', course_id: 'banking-ibps-sbi', day_candidates: ['banking-ibps-sbi'], qbank_category: 'Aptitude & Reasoning', marks_right: 1, marks_wrong: 0.25, portal_tag: 'IBPS / SBI Bank PO' },
  { key: 'ssc', label: 'SSC CGL / CHSL & RRB Railway', academic_class: 'SSC', board_default: 'CBSE', course_id: 'exam-ssc-cgl-chsl', day_candidates: ['exam-ssc-cgl-chsl', 'banking-ibps-sbi'], qbank_category: 'Aptitude & Reasoning', marks_right: 2, marks_wrong: 0.5, portal_tag: 'SSC & Railway Govt' },
  { key: 'sports_academy', label: 'Sports Academy (SAI / Athlete + Study)', academic_class: 'SPORTS', board_default: 'TN', course_id: 'sports-academy', day_candidates: ['sports-academy'], qbank_category: '10th', marks_right: 1, marks_wrong: 0, portal_tag: 'Athlete Conditioning + Study' },
  { key: 'international', label: 'International (ICSE / IGCSE / IB)', academic_class: 'INTL', board_default: 'INTL', course_id: 'intl-icse-igcse-ib', day_candidates: ['school-std-10', 'cbse-10'], qbank_category: '10th', marks_right: 1, marks_wrong: 0, portal_tag: 'ICSE / Cambridge / IB' },
  { key: 'college', label: 'College UG & Engg (B.Sc / B.Com / B.E)', academic_class: 'COLLEGE', board_default: 'CBSE', course_id: 'college-ug-pro', day_candidates: ['college-ug-pro', 'school-std-12', 'upsc-cse'], qbank_category: '12th', marks_right: 1, marks_wrong: 0, portal_tag: 'College Semester Mastery' },
  { key: 'college_ug', label: 'College Arts & Science (B.Sc / B.Com / B.A)', academic_class: 'COLLEGE_UG', board_default: 'CBSE', course_id: 'college-ug-pro', day_candidates: ['college-ug-pro', 'school-std-12'], qbank_category: '12th', marks_right: 1, marks_wrong: 0, portal_tag: 'UG Semester + Placement' },
  { key: 'college_engg', label: 'College Engineering & Tech (B.E / B.Tech)', academic_class: 'COLLEGE_ENGG', board_default: 'CBSE', course_id: 'college-engg-pro', day_candidates: ['college-engg-pro', 'jee-main-adv'], qbank_category: 'JEE', marks_right: 1, marks_wrong: 0, portal_tag: 'B.E / B.Tech DSA & GATE' },
];

function normalizeBoard(input = '', fallback = 'TNSB') {
  const s = String(input || '').toUpperCase();
  if (s.includes('IGCSE') || s.includes('ICSE') || s.includes('ISC') || s.includes('INTL') || /\bIB\b/.test(s)) return 'INTL';
  if (s.includes('CBSE') || s.includes('NCERT')) return 'CBSE';
  if (s.includes('TNSB') || s.includes('STATE') || s.includes('SAMACHEER') || s.includes('SSLC') || s.includes('HSC')) return 'TNSB';
  return ['CBSE', 'INTL'].includes(fallback) ? fallback : 'TNSB';
}

let _adhocCoursesCache = [];
let _adhocCoursesLoaded = false;

function mapAdhocRowToCatalogEntry(r = {}) {
  const key = String(r.track_key || '').trim().toLowerCase();
  const cId = String(r.course_id || `custom-${key}`).trim();
  const boardDef = String(r.board_default || 'ALL').trim().toUpperCase();
  return {
    key,
    label: String(r.label || key),
    short: String(r.short_label || r.label || key),
    academic_class: String(r.academic_class || key.toUpperCase()),
    board_default: boardDef === 'ALL' ? 'CBSE' : boardDef,
    course_id: cId,
    day_candidates: [cId],
    qbank_category: String(r.qbank_category || '10th'),
    marks_right: Number(r.marks_right ?? 1),
    marks_wrong: Number(r.marks_wrong ?? 0),
    portal_tag: String(r.portal_tag || 'Custom Course'),
    category: String(r.category || 'custom'),
    domain: String(r.domain || 'career'),
    description: String(r.description || ''),
    is_adhoc: true,
    is_published: r.is_published !== false,
    board_locked: Boolean(r.board_locked),
    syllabus_units: Array.isArray(r.syllabus_units) ? r.syllabus_units : [],
  };
}

function getAllKnownCatalogEntries(includeUnpublished = false) {
  const map = new Map();
  for (const base of EXAM_TRACK_CATALOG) {
    map.set(base.key, { ...base, domain: base.domain || (['lkg', 'ukg', 'international'].includes(base.key) || /^class_\d+$/.test(base.key) ? 'school' : (base.key.startsWith('college') ? 'college' : 'career')) });
  }
  for (const custom of _adhocCoursesCache) {
    if (!includeUnpublished && custom.is_published === false) continue;
    const prev = map.get(custom.key);
    map.set(custom.key, prev ? { ...prev, ...custom, key: prev.key } : custom);
  }
  return Array.from(map.values());
}

async function ensureAdhocCoursesLoaded(force = false) {
  if (_adhocCoursesLoaded && !force) return _adhocCoursesCache;
  try {
    await pool.query(`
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
      )
    `);
    const res = await pool.query(`SELECT * FROM public.edu_adhoc_courses ORDER BY updated_at DESC`);
    _adhocCoursesCache = (res.rows || []).map(mapAdhocRowToCatalogEntry);
    _adhocCoursesLoaded = true;
  } catch {
    // Allow isolated test DB runs cleanly
  }
  return _adhocCoursesCache;
}

function upsertAdhocCacheEntry(entry) {
  const mapped = mapAdhocRowToCatalogEntry(entry);
  _adhocCoursesCache = [
    ..._adhocCoursesCache.filter((c) => c.key !== mapped.key),
    mapped,
  ];
  _adhocCoursesLoaded = true;
  return mapped;
}

function removeAdhocCacheEntry(trackKey) {
  const k = String(trackKey || '').trim().toLowerCase();
  _adhocCoursesCache = _adhocCoursesCache.filter((c) => c.key !== k);
}

function resolveExamTrack(rawInput = '', preferredBoard = 'TNSB') {
  const raw = String(rawInput || '').trim().toLowerCase();
  const s = raw.replace(/[_-]+/g, ' ');
  const board = normalizeBoard(s, preferredBoard);
  const fullList = getAllKnownCatalogEntries(true);

  let found = fullList.find((t) => t.key === raw || t.course_id?.toLowerCase() === raw) || null;
  if (found) {
    // exact catalog or ad-hoc key matched
  } else if (/\blkg\b|lower\s*kg/.test(s)) found = fullList.find((t) => t.key === 'lkg');
  else if (/\bukg\b|upper\s*kg|\bkg\b/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'ukg');
  else if (/\bneet\b|medical|mbbs/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'neet');
  else if (/\bjee\b|iit|nit/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'jee');
  else if (/\bnda\b|defence|defense|\bcds\b|agniveer/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'nda');
  else if (/\bupsc\b|\bias\b|\bips\b|civil\s+service/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'upsc');
  else if (/\bicse\b|\bisc\b|\bigcse\b|\bcambridge\b|\binternational\b|\bib\b/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'international');
  else if (/\bcollege\b|\bb\.?sc\b|\bb\.?com\b|\bb\.?e\b|\bb\.?tech\b|\bbca\b|\bpolytechnic\b/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'college');
  else if (/tnpsc.*1|group\s*1|grp\s*1/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'tnpsc_1');
  else if (/tnpsc.*2|group\s*2|grp\s*2/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'tnpsc_2');
  else if (/\btnpsc\b|vao|group\s*4|grp\s*4/.test(s)) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'tnpsc_4');
  else {
    const stdMatch = s.match(/(?:class[_\s-]*|std[_\s-]*|\b)(1[0-2]|[1-9])(?:st|nd|rd|th)?(?:\b|[_])/i);
    if (stdMatch) {
      found = EXAM_TRACK_CATALOG.find((t) => t.key === `class_${stdMatch[1]}`);
    } else if (/\b(?:\+2|hsc|twelfth)\b/.test(s)) {
      found = EXAM_TRACK_CATALOG.find((t) => t.key === 'class_12');
    } else if (/\b(?:\+1|eleventh)\b/.test(s)) {
      found = EXAM_TRACK_CATALOG.find((t) => t.key === 'class_11');
    } else if (/\bsslc\b/.test(s)) {
      found = EXAM_TRACK_CATALOG.find((t) => t.key === 'class_10');
    }
  }

  if (/\b(?:ifs|indian\s*forest)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'ifs');
  } else if (/\bgate\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'gate');
  } else if (/\bcuet\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'cuet');
  } else if (/\bclat\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'clat');
  } else if (/\b(?:tnusrb|police|constable)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'tnusrb');
  } else if (/\b(?:trb|tntet|tet|teacher)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'trb_tet');
  } else if (/\b(?:mba|cat|xat|tancet)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'mba');
  } else if (/\b(?:ssc|rrb|railway|ntpc)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'ssc');
  } else if (/\b(?:bank|banking|ibps|sbi|rbi)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'banking');
  } else if (/\b(?:sport|sports|sports_academy|athlete|sai)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'sports_academy');
  } else if (/\b(?:college_engg|b\.?tech|b\.?e\b|engineering)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'college_engg');
  } else if (/\b(?:college_ug|b\.?sc|b\.?com|b\.?a\b|bba|bca)\b/.test(s)) {
    found = EXAM_TRACK_CATALOG.find((t) => t.key === 'college_ug');
  }
  if (!found) found = EXAM_TRACK_CATALOG.find((t) => t.key === 'class_10');
  const effBoard = normalizeBoard(s, board || found.board_default);
  const candidates =
    effBoard === 'CBSE' && found.day_candidates_cbse
      ? found.day_candidates_cbse
      : effBoard === 'TNSB' && found.day_candidates_tnsb
        ? found.day_candidates_tnsb
        : found.day_candidates || [found.course_id];

  return {
    ...found,
    school_board: effBoard,
    resolved_course_id: candidates[0] || found.course_id,
    day_candidates: candidates,
  };
}

async function getOrSyncStudentExamProfile(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return null;

  const [spRes, profRes, balRes, histRes, dayRes] = await Promise.all([
    pool.query(`SELECT * FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT full_name, district FROM public.profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT testo_points, farm_points FROM public.gameo_balances WHERE user_id = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT COUNT(*) AS test_cnt, COALESCE(AVG(accuracy_percentage), 0) AS avg_acc FROM public.tuto_student_test_results WHERE user_phone = $1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT COUNT(*) FILTER (WHERE is_day_completed) AS days_done FROM public.tuto_student_day_progress WHERE user_id = $1 OR user_phone = $1`, [clean10]).catch(() => ({ rows: [] })),
  ]);

  let sp = spRes.rows[0];
  if (!sp) {
    const fullName = profRes.rows[0]?.full_name || 'Student';
    const ins = await pool.query(
      `INSERT INTO public.tuto_student_profiles (user_phone, full_name, academic_class, school_board, active_course_id)
       VALUES ($1, $2, 'class_10', 'TNSB', 'tnsb-ta-10')
       ON CONFLICT (user_phone) DO UPDATE SET updated_at = NOW()
       RETURNING *`,
      [clean10, fullName]
    ).catch(() => ({ rows: [] }));
    sp = ins.rows[0] || {
      user_phone: clean10,
      full_name: fullName,
      academic_class: 'class_10',
      school_board: 'TNSB',
      active_course_id: 'tnsb-ta-10',
      current_streak: 1,
      total_xp: 0,
    };
  }

  const track = resolveExamTrack(`${sp.academic_class} ${sp.school_board} ${sp.active_course_id}`, sp.school_board);
  const testoPoints = Number(balRes.rows[0]?.testo_points ?? 100);
  const profileXp = Number(sp.total_xp || 0);

  return {
    phone: clean10,
    full_name: sp.full_name || profRes.rows[0]?.full_name || 'Student',
    academic_class: sp.academic_class,
    school_board: sp.school_board,
    active_course_id: sp.active_course_id || track.resolved_course_id,
    futuristic_ambition: sp.futuristic_ambition || 'jr-ias',
    current_streak: Number(sp.current_streak || 1),
    total_xp: Math.max(testoPoints, profileXp),
    testo_points: testoPoints,
    tests_taken: Number(histRes.rows[0]?.test_cnt || 0),
    avg_accuracy: Math.round(Number(histRes.rows[0]?.avg_acc || 0)),
    days_completed: Number(dayRes.rows[0]?.days_done || 0),
    track,
  };
}

async function enrollStudentExamTrack({ phone, trackInput, board, full_name } = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone required');

  const cur = await getOrSyncStudentExamProfile(clean10);
  const targetInput = trackInput || cur?.academic_class || 'class_10';
  const effBoard = normalizeBoard(board || trackInput, cur?.school_board || 'TNSB');
  const track = resolveExamTrack(targetInput, effBoard);
  const ambition = track.key === 'neet' ? 'jr-dr' : track.key === 'jee' ? 'jr-er' : track.key === 'nda' ? 'jr-ctn' : 'jr-ias';

  await pool.query(
    `INSERT INTO public.tuto_student_profiles (user_phone, full_name, academic_class, school_board, futuristic_ambition, active_course_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_phone) DO UPDATE SET
       full_name = COALESCE(NULLIF($2, ''), tuto_student_profiles.full_name),
       academic_class = EXCLUDED.academic_class,
       school_board = EXCLUDED.school_board,
       futuristic_ambition = EXCLUDED.futuristic_ambition,
       active_course_id = EXCLUDED.active_course_id,
       updated_at = NOW()`,
    [clean10, full_name || cur?.full_name || 'Student', track.academic_class, track.school_board, ambition, track.resolved_course_id]
  );

  // Sync family_members academic_class label when registered under Student Hub
  await pool.query(
    `UPDATE public.family_members SET academic_class = $2, updated_at = NOW()
     WHERE hub_category = 'student' AND family_id IN (SELECT id FROM families WHERE head_phone = $1)`,
    [clean10, `${track.academic_class} (${track.school_board})`]
  ).catch(() => {});

  return getOrSyncStudentExamProfile(clean10);
}

async function fetchMockQuestionsForTrack({ trackKey = 'class_10', board = 'TNSB', subject = '', count = 5 } = {}) {
  const track = resolveExamTrack(trackKey, board);
  const n = Math.min(20, Math.max(3, Number(count) || 5));
  const cleanSubj = String(subject || '').trim();

  // Primary category-matched + optional subject-matched query
  const params = [track.qbank_category];
  let whereSql = `exam_category = $1`;
  if (cleanSubj && cleanSubj.toLowerCase() !== 'all') {
    params.push(`%${cleanSubj}%`);
    whereSql += ` AND (subject ILIKE $2 OR topic ILIKE $2)`;
  }

  const boundsRes = await pool.query(
    `SELECT COALESCE(MIN(sequence_number), 1) AS min_seq, COALESCE(MAX(sequence_number), 30500) AS max_seq FROM public.edu_question_bank`
  ).catch(() => ({ rows: [{ min_seq: 1, max_seq: 30500 }] }));
  const minSeq = Number(boundsRes.rows[0]?.min_seq || 1);
  const maxSeq = Number(boundsRes.rows[0]?.max_seq || 30500);
  const pivotSeq = minSeq + Math.floor(Math.random() * Math.max(1, maxSeq - minSeq));
  const sampleLimit = Math.min(40, n * 3);

  // Fast indexed sequence_number sampling instead of ORDER BY random()
  const upperParams = [...params, pivotSeq, sampleLimit];
  let res = await pool.query(
    `SELECT id, question_uid, subject, topic, difficulty, exam_category,
            question_format, book_source_ref, pyq_year, pyq_exam,
            question_text, question_text_ta, options, options_ta, correct_option, explanation, explanation_ta
     FROM public.edu_question_bank
     WHERE ${whereSql} AND sequence_number >= $${params.length + 1}
     ORDER BY sequence_number ASC
     LIMIT $${params.length + 2}`,
    upperParams
  ).catch(() => ({ rows: [] }));

  if (res.rows.length < n) {
    const lowerParams = [...params, pivotSeq, sampleLimit];
    const wrapRes = await pool.query(
      `SELECT id, question_uid, subject, topic, difficulty, exam_category,
              question_format, book_source_ref, pyq_year, pyq_exam,
              question_text, question_text_ta, options, options_ta, correct_option, explanation, explanation_ta
       FROM public.edu_question_bank
       WHERE ${whereSql} AND sequence_number < $${params.length + 1}
       ORDER BY sequence_number ASC
       LIMIT $${params.length + 2}`,
      lowerParams
    ).catch(() => ({ rows: [] }));
    res.rows = [...res.rows, ...(wrapRes.rows || [])];
  }

  for (let i = res.rows.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [res.rows[i], res.rows[j]] = [res.rows[j], res.rows[i]];
  }
  res.rows = res.rows.slice(0, n);

  // Graceful broadening without subject filter or across related academic categories so student always gets `n` real Qs
  if (res.rows.length < n) {
    const haveIds = res.rows.map((r) => r.id);
    const need = n - res.rows.length;
    const moreRes = await pool.query(
      `SELECT id, question_uid, subject, topic, difficulty, exam_category,
              question_format, book_source_ref, pyq_year, pyq_exam,
              question_text, question_text_ta, options, options_ta, correct_option, explanation, explanation_ta
       FROM public.edu_question_bank
       WHERE (exam_category = $1 OR exam_category IN ('10th', '12th', 'TNPSC / UPSC / Govt Exams'))
         AND ($2::uuid[] IS NULL OR NOT (id = ANY($2::uuid[])))
         AND sequence_number >= $3
       ORDER BY (exam_category = $1) DESC, sequence_number ASC
       LIMIT ${need}`,
      [track.qbank_category, haveIds.length > 0 ? haveIds : null, Math.max(1, Math.floor(pivotSeq / 2))]
    ).catch(() => ({ rows: [] }));
    res.rows = [...res.rows, ...(moreRes.rows || [])];
  }

  return { track, questions: res.rows.slice(0, n) };
}

function formatMockQuestionPayload(mockState) {
  const idx = mockState.current_idx || 0;
  const q = mockState.questions[idx];
  if (!q) return null;
  const total = mockState.questions.length;
  const opts = q.options || {};
  const qText = q.question_text_ta && mockState.school_board === 'TNSB'
    ? `${q.question_text}\n_${q.question_text_ta}_`
    : q.question_text;

  const msg =
    `📝 *Q${idx + 1}/${total} • ${mockState.track_label} (${mockState.school_board})*\n` +
    `📚 _${q.subject || mockState.track_label} • ${q.difficulty || 'Standard'}_\n\n` +
    `${qText}\n\n` +
    `*A)* ${opts.A || ''}\n` +
    `*B)* ${opts.B || ''}\n` +
    `*C)* ${opts.C || ''}\n` +
    `*D)* ${opts.D || ''}\n\n` +
    `_Scoring: +${mockState.marks_right} / -${mockState.marks_wrong} • Tap Select Answer below or reply A, B, C, or D._`;

  const trimOpt = (prefix, txt) => `${prefix}${String(txt || '').trim()}`.slice(0, 24);
  const rows = [
    { id: 'mockans_A', title: trimOpt('A) ', opts.A || 'Option A'), description: String(opts.A || '').slice(0, 70) },
    { id: 'mockans_B', title: trimOpt('B) ', opts.B || 'Option B'), description: String(opts.B || '').slice(0, 70) },
    { id: 'mockans_C', title: trimOpt('C) ', opts.C || 'Option C'), description: String(opts.C || '').slice(0, 70) },
    { id: 'mockans_D', title: trimOpt('D) ', opts.D || 'Option D'), description: String(opts.D || '').slice(0, 70) },
    { id: 'mockans_SKIP', title: '⏭️ Skip / End Question', description: 'Skip this question & advance to next' },
  ];

  return { question: q, index: idx, total, message: msg, rows };
}

async function startWhatsAppMockExam({ phone, trackInput, board, subject = '', count = 5 } = {}) {
  const profile = await getOrSyncStudentExamProfile(phone);
  if (!profile) throw new Error('Valid student phone required');

  const effTrackInput = trackInput || `${profile.academic_class} ${profile.school_board}`;
  const effBoard = board || profile.school_board || 'TNSB';
  const { track, questions } = await fetchMockQuestionsForTrack({
    trackKey: effTrackInput,
    board: effBoard,
    subject,
    count,
  });

  if (questions.length === 0) throw new Error('No questions available right now');

  const mockState = {
    mock_id: `MOCK-${Date.now().toString(36).toUpperCase()}`,
    track_key: track.key,
    track_label: track.label,
    school_board: track.school_board,
    course_id: track.resolved_course_id,
    marks_right: track.marks_right,
    marks_wrong: track.marks_wrong,
    started_at: Date.now(),
    current_idx: 0,
    correct_count: 0,
    wrong_count: 0,
    skipped_count: 0,
    answers: [],
    questions: questions.map((q) => ({
      id: q.id,
      subject: q.subject,
      difficulty: q.difficulty,
      question_text: q.question_text,
      question_text_ta: q.question_text_ta,
      options: q.options,
      correct_option: String(q.correct_option || 'A').trim().toUpperCase(),
      explanation: q.explanation_ta || q.explanation || '',
    })),
  };

  await pool.query(
    `INSERT INTO whatsapp_sessions (phone, step, active_hub, context, updated_at)
     VALUES ($1, 'exam_mock_active', 'student', $2::jsonb, NOW())
     ON CONFLICT (phone) DO UPDATE SET
       step = 'exam_mock_active',
       active_hub = 'student',
       context = EXCLUDED.context,
       updated_at = NOW()`,
    [profile.phone, JSON.stringify(mockState)]
  );

  return { mockState, questionCard: formatMockQuestionPayload(mockState) };
}

async function gradeAndAdvanceWhatsAppMock({ phone, pickedOption } = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) return null;

  const sRes = await pool.query(`SELECT step, context FROM whatsapp_sessions WHERE phone = $1 LIMIT 1`, [clean10]);
  const sess = sRes.rows[0];
  if (!sess || sess.step !== 'exam_mock_active' || !sess.context?.questions) return null;

  const mock = sess.context;
  const idx = Number(mock.current_idx || 0);
  const q = mock.questions[idx];
  if (!q) return null;

  const pick = String(pickedOption || 'SKIP').trim().toUpperCase();
  const isSkip = !['A', 'B', 'C', 'D'].includes(pick);
  const isRight = !isSkip && pick === q.correct_option;

  if (isSkip) mock.skipped_count = (mock.skipped_count || 0) + 1;
  else if (isRight) mock.correct_count = (mock.correct_count || 0) + 1;
  else mock.wrong_count = (mock.wrong_count || 0) + 1;

  mock.answers.push({ q_id: q.id, subject: q.subject, picked: pick, correct: q.correct_option, ok: isRight });

  const feedbackLine = isSkip
    ? `⏭️ *Skipped Q${idx + 1}.* Correct Answer: *${q.correct_option}*\n💡 ${q.explanation || ''}`
    : isRight
      ? `✅ *Q${idx + 1} Correct!* (+${mock.marks_right} marks)\n💡 ${q.explanation || ''}`
      : `❌ *Q${idx + 1} Wrong* (Picked *${pick}*, Correct: *${q.correct_option}*${mock.marks_wrong ? `, -${mock.marks_wrong}` : ''})\n💡 ${q.explanation || ''}`;

  mock.current_idx = idx + 1;

  // Check if exam completed
  if (mock.current_idx >= mock.questions.length) {
    const total = mock.questions.length;
    const rawScore = Math.max(0, Math.round((mock.correct_count * mock.marks_right - mock.wrong_count * mock.marks_wrong) * 100) / 100);
    const maxScore = Math.round(total * mock.marks_right * 100) / 100;
    const accuracy = Math.round((mock.correct_count / total) * 100);
    const spentSec = Math.max(10, Math.round((Date.now() - (mock.started_at || Date.now())) / 1000));
    const earnedXp = mock.correct_count * 15 + 25;

    const profRes = await pool.query(`SELECT full_name FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] }));
    const studentName = profRes.rows[0]?.full_name || 'Student';

    await Promise.all([
      pool.query(
        `INSERT INTO public.tuto_student_test_results (
           user_phone, user_name, test_title, category, subject, total_questions,
           correct_count, wrong_count, skipped_count, score, accuracy_percentage, time_spent_seconds, answers_summary, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,NOW())`,
        [
          clean10,
          studentName,
          `${mock.track_label} (${mock.school_board}) Mock`,
          mock.track_key.toUpperCase(),
          mock.questions[0]?.subject || 'Mixed',
          total,
          mock.correct_count,
          mock.wrong_count,
          mock.skipped_count,
          rawScore,
          accuracy,
          spentSec,
          JSON.stringify(mock.answers),
        ]
      ),
      awardStudentQuizXp(clean10, earnedXp),
      pool.query(
        `UPDATE public.tuto_student_profiles SET total_xp = COALESCE(total_xp, 0) + $2, updated_at = NOW() WHERE user_phone = $1`,
        [clean10, earnedXp]
      ).catch(() => {}),
      pool.query(
        `UPDATE whatsapp_sessions SET step = 'ready', context = '{}'::jsonb, updated_at = NOW() WHERE phone = $1`,
        [clean10]
      ),
    ]);

    const weakSubjects = [...new Set(mock.answers.filter((a) => !a.ok).map((a) => a.subject))].slice(0, 2);
    const scorecardMsg =
      `${feedbackLine}\n\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `🏆 *ONLINE EXAM SCORECARD COMPLETE!*\n` +
      `🎓 *Track:* ${mock.track_label} (${mock.school_board})\n` +
      `📊 *Score:* *${rawScore} / ${maxScore}* (*${accuracy}%* accuracy)\n` +
      `✅ Right: *${mock.correct_count}* | ❌ Wrong: *${mock.wrong_count}* | ⏭️ Skip: *${mock.skipped_count}*\n` +
      `⚡ *Reward Earned:* *+${earnedXp} GameO XP* (Time: ${spentSec}s)\n` +
      (weakSubjects.length > 0 ? `🎯 *Revision Focus:* ${weakSubjects.join(', ')}\n` : `🌟 *Outstanding Centum Form!*\n`) +
      `🌐 Full 100+ Q TestO: ${(process.env.CDN_PUBLIC_URL || 'https://cdn.aisology.win').replace(/\/+$/, '')}/testo/`;

    return {
      finished: true,
      summary: { total, correct: mock.correct_count, wrong: mock.wrong_count, skipped: mock.skipped_count, score: rawScore, maxScore, accuracy, earnedXp, weakSubjects },
      message: scorecardMsg,
      buttons: [
        { id: 'act_mock_start', title: '🔁 Retake Mock' },
        { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
        { id: 'act_exam_report', title: '📊 Scorecard' },
      ],
    };
  }

  await pool.query(
    `UPDATE whatsapp_sessions SET context = $2::jsonb, updated_at = NOW() WHERE phone = $1`,
    [clean10, JSON.stringify(mock)]
  );

  return {
    finished: false,
    feedbackLine,
    nextQuestionCard: formatMockQuestionPayload(mock),
  };
}

async function getDailyTutoLesson({ phone, trackInput, board, dayNumber } = {}) {
  const profile = await getOrSyncStudentExamProfile(phone);
  if (!profile) throw new Error('Valid student phone required');

  const track = trackInput
    ? resolveExamTrack(trackInput, board || profile.school_board)
    : profile.track;
  const targetDay = Math.max(1, Number(dayNumber) || (profile.days_completed + 1));

  // Try pre-authored board/exam course day plan in `tuto_day_plans`
  const dpRes = await pool.query(
    `SELECT * FROM public.tuto_day_plans
     WHERE course_id = ANY($1::varchar[]) AND day_number = $2
     ORDER BY (course_id = $3) DESC LIMIT 1`,
    [track.day_candidates, targetDay, track.resolved_course_id]
  ).catch(() => ({ rows: [] }));

  const row = dpRes.rows[0];
  if (row) {
    const taskList = Array.isArray(row.tasks) ? row.tasks.slice(0, 3).map((t, i) => `  ${i + 1}. ${typeof t === 'string' ? t : t.title || t.task || 'Practice step'}`).join('\n') : '';
    return {
      source: 'tuto_day_plans',
      course_id: row.course_id,
      day_number: row.day_number,
      track_label: track.label,
      school_board: track.school_board,
      subject: row.subject,
      chapter_title: row.chapter_title || row.title,
      topic_title: row.topic_title || row.title,
      topic_tamil_title: row.topic_tamil_title || '',
      xp_reward: Number(row.xp_reward || 150),
      estimated_minutes: Number(row.estimated_minutes || 45),
      summary_lines: taskList || `Study ${row.topic_title || row.title} & solve 5 TestO practice MCQs.`,
    };
  }

  // Fallback to 365-day unique curriculum engine (`curriculum365.js`) covering LKG..12th, NDA, skills, ambitions!
  const gen = generateUniqueTenClassesForDay(track.resolved_course_id, profile.futuristic_ambition || 'jr-ias', targetDay);
  const topClasses = (gen.classes || []).slice(0, 3).map((c, i) => `  ${i + 1}. *${c.subject}:* ${c.title}`).join('\n');
  return {
    source: 'curriculum365',
    course_id: track.resolved_course_id,
    day_number: targetDay,
    track_label: track.label,
    school_board: track.school_board,
    subject: gen.classes?.[0]?.subject || track.label,
    chapter_title: gen.themeOfTheDay || track.label,
    topic_title: gen.classes?.[0]?.title || gen.themeOfTheDay,
    topic_tamil_title: '',
    xp_reward: 150,
    estimated_minutes: 45,
    summary_lines: topClasses,
  };
}

async function completeTutoDayLesson({ phone, courseId, dayNumber } = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid student phone required');
  const profile = await getOrSyncStudentExamProfile(clean10);
  const cId = courseId || profile?.active_course_id || 'school-std-10';
  const day = Math.max(1, Number(dayNumber) || 1);
  const xpEarned = 150;

  await Promise.all([
    pool.query(
      `INSERT INTO public.tuto_student_day_progress (
         user_id, user_phone, user_name, course_id, day_number, completed_steps,
         test_score, is_day_completed, earned_xp, status, completed_at, updated_at
       ) VALUES ($1, $1, $2, $3, $4, '{"whatsapp_lesson":true}'::jsonb, 100, TRUE, $5, 'completed', NOW(), NOW())
       ON CONFLICT (user_id, course_id, day_number) DO UPDATE SET
         is_day_completed = TRUE,
         earned_xp = GREATEST(tuto_student_day_progress.earned_xp, $5),
         status = 'completed',
         completed_at = COALESCE(tuto_student_day_progress.completed_at, NOW()),
         updated_at = NOW()`,
      [clean10, profile?.full_name || 'Student', cId, day, xpEarned]
    ),
    awardStudentQuizXp(clean10, xpEarned),
    pool.query(
      `UPDATE public.tuto_student_profiles SET total_xp = COALESCE(total_xp, 0) + $2, updated_at = NOW() WHERE user_phone = $1`,
      [clean10, xpEarned]
    ).catch(() => {}),
  ]);

  try {
    const { logStudyActivity } = require('./educationDashboardService');
    await logStudyActivity({ phone: clean10, minutes: 25, lessons: 1, xp: xpEarned }).catch(() => {});
  } catch (_) {}

  return { course_id: cId, day_number: day, xp_earned: xpEarned };
}

async function getStudentExamReportCard(rawPhone) {
  const profile = await getOrSyncStudentExamProfile(rawPhone);
  if (!profile) return null;

  const recentRes = await pool.query(
    `SELECT test_title, category, subject, total_questions, correct_count, wrong_count, score, accuracy_percentage, time_spent_seconds, created_at
     FROM public.tuto_student_test_results
     WHERE user_phone = $1
     ORDER BY created_at DESC LIMIT 5`,
    [profile.phone]
  ).catch(() => ({ rows: [] }));

  return {
    profile,
    recent_tests: recentRes.rows || [],
  };
}

const EIGHT_HOURLY_SLOTS = [
  ['06:00 - 07:00', 'Core Concept Foundation'],
  ['07:00 - 08:00', 'Worked Examples & Numericals'],
  ['16:00 - 17:00', 'Secondary Subject Mastery'],
  ['17:00 - 18:00', 'Textbook / Samacheer / NCERT Line-by-Line'],
  ['18:00 - 19:00', 'Language / Lab / Practical Skills'],
  ['19:00 - 20:00', 'Active Recall & PYQ Drills'],
  ['20:00 - 21:00', 'AI Photo/Voice Doubt Clearing'],
  ['21:00 - 22:00', 'Daily Assessment Quiz & Revision'],
];

const getHourlySlotsForTrack = (trackKey = '') => {
  const k = String(trackKey || '').toLowerCase();
  if (k === 'lkg' || k === 'ukg') {
    return [
      ['08:00 - 09:00', 'Joyful Phonics, ABC Rhymes & Sounds'],
      ['09:30 - 10:30', 'Number Magic, Counting & Shapes Play'],
      ['11:00 - 12:00', 'Picture EVS (Fruits, Animals & Nature)'],
      ['14:00 - 15:00', 'Cursive Pre-Writing & Tracing Strokes'],
      ['15:30 - 16:30', 'Tamil Paadal, Thirukkural Stories & Drawing'],
      ['17:00 - 18:00', 'Play-Way Brain Puzzles & Color Match'],
      ['18:30 - 19:30', 'Good Habits, Cleanliness & Parent Story'],
      ['20:00 - 21:00', 'Gentle Picture Recall & Star Check'],
    ];
  }
  if (/^class_[1-5]$/.test(k)) {
    return [
      ['06:30 - 07:30', 'Language Core (English & Tamil Prose)'],
      ['08:00 - 09:00', 'Mathematics Arithmetic & Mental Drills'],
      ['15:30 - 16:30', 'Environmental Science / General Science'],
      ['16:30 - 17:30', 'Homework Completion & Neat Handwriting'],
      ['17:30 - 18:30', 'Grammar, Vocabulary & Spoken Practice'],
      ['18:30 - 19:30', 'Creative Reasoning, Logic & Drawing'],
      ['19:30 - 20:30', 'Quarterly / Half-Yearly Chapter Recap'],
      ['20:30 - 21:30', 'Fun Concept Quiz & Next-Day Prep'],
    ];
  }
  if (k.startsWith('college') || k === 'gate') {
    return [
      ['06:00 - 07:00', k === 'college_ug' ? 'Core Major Theory Paper I' : 'Engineering Maths & Linear Algebra'],
      ['08:00 - 09:00', k === 'college_ug' ? 'Allied / Electives Problem Sets' : 'DSA, Algorithms & Core Tech Subject'],
      ['10:30 - 11:30', 'Semester Units Line-by-Line Notes'],
      ['14:00 - 15:00', 'Coding Lab / Practicals / Project Build'],
      ['16:00 - 17:00', 'Campus Placement Quantitative & Reasoning'],
      ['18:00 - 19:00', 'GATE / PG Entrance PYQ Solving'],
      ['19:30 - 20:30', 'Model End-Sem Descriptive Answer Writing'],
      ['21:00 - 22:00', 'Daily Quick Quiz & Interview Recall'],
    ];
  }
  if (k === 'tnusrb' || k === 'trb_tet') {
    return [
      ['06:00 - 07:00', k === 'tnusrb' ? 'Morning Running & Endurance Prep' : 'Child Development & Pedagogy'],
      ['08:00 - 09:00', 'பொதுத்தமிழ் இலக்கணம் & செய்யுள்'],
      ['10:00 - 11:00', k === 'tnusrb' ? 'General Knowledge & Indian Polity' : 'Core Teaching Subject Mastery'],
      ['11:30 - 12:30', k === 'tnusrb' ? 'Psychology & Mental Ability Reasoning' : 'English Language & Grammar Drills'],
      ['15:00 - 16:00', 'Samacheer 6–10 Line-by-Line Study'],
      ['16:30 - 17:30', 'Previous Question Papers (PYQ) Analysis'],
      ['19:00 - 20:00', 'Doubt Solving & Memory Tricks'],
      ['21:00 - 22:00', 'Daily Timed Mock Test (+1 Pattern)'],
    ];
  }
  if (k === 'sports_academy' || k === 'sports') {
    return [
      ['06:00 - 07:00', 'Morning Conditioning, Endurance & Mobility'],
      ['07:30 - 08:30', 'Core Academics (Maths & Science Foundation)'],
      ['10:00 - 11:00', 'Sports Science, Biomechanics & Nutrition'],
      ['11:30 - 12:30', 'Match Tactics, Film & Decision Breakdown'],
      ['14:30 - 15:30', 'Board / School Syllabus Applied Practice'],
      ['16:30 - 17:30', 'Evening Ground Drills, Speed & Skill Lab'],
      ['19:00 - 20:00', 'Recovery, Breathwork & Mental Toughness'],
      ['21:00 - 22:00', 'Daily Assessment Quiz & Readiness Log'],
    ];
  }
  if (k === 'ifs') {
    return [
      ['06:00 - 07:00', 'Forest Ecology & Biodiversity Core'],
      ['08:00 - 09:00', 'Silviculture, Agroforestry & Soils'],
      ['10:00 - 11:00', 'Optional Paper I / II (Botany, Zoology, Geo)'],
      ['11:30 - 12:30', 'Environment Laws, IUCN & Conservation'],
      ['14:30 - 15:30', 'GS Polity, History & Economy'],
      ['16:30 - 17:30', 'CSAT Reasoning & Numerical Drills'],
      ['19:00 - 20:00', 'Mains Descriptive Answer Writing Practice'],
      ['21:00 - 22:00', 'Current Affairs & Daily Prelims Revision'],
    ];
  }
  if (k === 'mba' || k === 'banking') {
    return [
      ['06:00 - 07:00', 'Quantitative Aptitude & Speed Arithmetic'],
      ['08:00 - 09:00', 'Data Interpretation & Analytical Sets'],
      ['10:00 - 11:00', 'Verbal Ability & Reading Comprehension'],
      ['11:30 - 12:30', 'Logical Reasoning & Seating Puzzles'],
      ['14:30 - 15:30', k === 'mba' ? 'Business GK & Case Decision Making' : 'Banking, RBI & Financial Awareness'],
      ['16:30 - 17:30', 'Sectional Timed Speed Test (CAT / IBPS)'],
      ['19:00 - 20:00', 'Error Log Fix & Shortcut Formulas'],
      ['21:00 - 22:00', 'Daily Mock Quiz & Vocabulary Flashcards'],
    ];
  }
  if (k === 'upsc' || k.startsWith('tnpsc')) {
    return [
      ['06:00 - 07:00', 'Polity, Constitution & Governance'],
      ['08:00 - 09:00', 'History, Heritage & Unit 8 TN Studies'],
      ['10:00 - 11:00', 'Economy, Geography & Budget Highlights'],
      ['11:30 - 12:30', 'General Tamil / CSAT Aptitude Drill'],
      ['14:30 - 15:30', 'General Science, Environment & Tech'],
      ['16:30 - 17:30', 'PYQ Practice & Mains Answer Structure'],
      ['19:00 - 20:00', 'Daily Editorial & Current Affairs Notes'],
      ['21:00 - 22:00', 'Daily 365x8 CBT Quiz & Active Recall'],
    ];
  }
  return EIGHT_HOURLY_SLOTS;
};

async function get300x8DaySchedule({ phone = '', trackInput = '', board = '', dayNumber = 1, learnerKey = 'primary' } = {}) {
  await ensureAdhocCoursesLoaded().catch(() => {});
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const profile = phone ? await getOrSyncStudentExamProfile(phone).catch(() => null) : null;
  const track = trackInput
    ? resolveExamTrack(trackInput, board || profile?.school_board || 'TNSB')
    : (profile?.track || resolveExamTrack('class_10', board || 'TNSB'));

  const { buildMergedHourlySlots, resolvePlanStorageKeys } = require('./tutoHourlyPlanService');
  const merged = await buildMergedHourlySlots({
    trackInput: trackInput || track.key,
    courseId: track.course_id || track.resolved_course_id,
    board: board || track.school_board || 'TNSB',
    dayNumber: cleanDay,
    ambitionId: profile?.futuristic_ambition || 'jr-ias',
  });
  const gen = merged.gen || generateUniqueTenClassesForDay(track.resolved_course_id, profile?.futuristic_ambition || 'jr-ias', cleanDay);
  const sessions = merged.slots || [];

  const {
    resolveStorageCourseId,
    getDayCalendarMetadata,
    getUnlockedDayAndProgress,
  } = require('./academicCalendarService');
  const storageCourseId = resolveStorageCourseId(track.resolved_course_id, learnerKey);

  let completedSessions = [];
  if (profile?.phone) {
    const pRes = await pool.query(
      `SELECT session_number, score_pct, updated_at FROM public.tuto_session_progress
       WHERE user_phone = $1 AND course_id = $2 AND day_number = $3
       ORDER BY session_number ASC`,
      [profile.phone, storageCourseId, cleanDay]
    ).catch(() => ({ rows: [] }));
    completedSessions = pRes.rows || [];
  }

  // Fetch paired TestO Hour CBT statuses & attempts so TuTo displays Exam Integrity on every Hour
  let testoSlotMap = new Map();
  let testoAttemptMap = new Map();
  try {
    const { lookupKeys } = resolvePlanStorageKeys({
      trackInput: track.key,
      courseId: track.course_id || track.resolved_course_id,
      board: board || track.school_board || 'TNSB',
    });
    const [examRes, attRes] = await Promise.all([
      pool.query(
        `SELECT * FROM public.testo_course_day_exams WHERE day_number = $1 AND course_id = ANY($2::text[])`,
        [cleanDay, lookupKeys]
      ).catch(() => ({ rows: [] })),
      profile?.phone
        ? pool.query(
            `SELECT DISTINCT ON (hour_number)
                    hour_number, session_token, status, violation_count, score_summary
             FROM public.testo_cbt_sessions
             WHERE user_phone = $1 AND learner_key = $2 AND track_key = $3 AND day_number = $4
               AND status <> 'in_progress' AND COALESCE(session_kind, 'hourly') = 'hourly'
             ORDER BY hour_number ASC, submitted_at DESC NULLS LAST, started_at DESC`,
            [profile.phone, String(learnerKey || 'primary'), track.key, cleanDay]
          ).catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
    ]);
    for (const r of examRes.rows || []) {
      const hr = Number(r.hour_number);
      if (hr >= 1 && hr <= 8 && !testoSlotMap.has(hr)) testoSlotMap.set(hr, r);
    }
    for (const r of attRes.rows || []) {
      const hr = Number(r.hour_number);
      if (hr >= 1 && hr <= 8 && !testoAttemptMap.has(hr)) {
        const sc = r.score_summary && typeof r.score_summary === 'object' ? r.score_summary : {};
        testoAttemptMap.set(hr, {
          session_token: r.session_token,
          net_marks: Number(sc.net_marks ?? 0),
          max_marks: Number(sc.max_marks ?? 0),
          accuracy_pct: Number(sc.accuracy_pct ?? 0),
          passed: Boolean(sc.passed),
        });
      }
    }
  } catch {}

  const calendarDay = getDayCalendarMetadata(cleanDay);
  const completedSessionSet = new Set((completedSessions || []).map((r) => Number(r.session_number)));
  const enrichedSessions = Array.isArray(sessions)
    ? sessions.map((s) => {
        const baseMode = s.mode;
        const hrNum = Number(s.session_number || s.hour_number || 1);
        const tEx = testoSlotMap.get(hrNum) || null;
        const tAtt = testoAttemptMap.get(hrNum) || null;
        return {
          ...s,
          slot_time: s.slot_time || s.time_window,
          time_window: s.time_window || s.slot_time,
          completed: completedSessionSet.has(hrNum),
          testo_link: {
            hour_number: hrNum,
            exam_title: tEx?.exam_title || `${s.topic_title || s.subject || 'Hour'} CBT`,
            question_count: Array.isArray(tEx?.questions) && tEx.questions.length ? tEx.questions.length : 10,
            has_custom_cbt: Boolean(tEx && Array.isArray(tEx.questions) && tEx.questions.length > 0),
            has_google_form: Boolean(tEx?.google_form_url),
            google_form_url: tEx?.google_form_url || '',
            strict_cbt: tEx ? Boolean(tEx.strict_cbt) : true,
            attempt: tAtt,
          },
          mode: calendarDay.is_holiday
            ? `${baseMode} (Light ${calendarDay.festival_name || 'Review'} Focus)`
            : baseMode,
        };
      })
    : [];
  const unlockInfo = profile?.phone
    ? await getUnlockedDayAndProgress(profile.phone, track.resolved_course_id, learnerKey, track.key).catch(() => null)
    : null;
  const requiredHours = calendarDay.required_hours_for_unlock || (calendarDay.is_holiday ? 1 : 6);
  const unlockedDay = unlockInfo?.unlocked_day || 1;
  const completedDays = Array.isArray(unlockInfo?.completed_days) ? unlockInfo.completed_days : [];
  const hoursDoneForDay = Number(
    unlockInfo?.hours_by_day?.[cleanDay] ?? (Array.isArray(completedSessions) ? completedSessions.length : 0)
  );
  const isCompletedDay = Boolean(
    completedDays.includes(cleanDay) || hoursDoneForDay >= requiredHours
  );

  return {
    course_id: track.resolved_course_id,
    canonical_course_id: track.course_id || track.resolved_course_id,
    learner_key: learnerKey || 'primary',
    track_key: track.key,
    track_label: track.label,
    school_board: track.school_board,
    day_number: cleanDay,
    total_days: 365,
    sessions_per_day: 8,
    total_sessions: 2920,
    is_admin_customized: Boolean(merged.is_custom),
    admin_updated_at: merged.admin_updated_at || null,
    theme_of_day: calendarDay.holiday_type === 'festival'
      ? `🎉 ${calendarDay.festival_name}: ${merged.topic_title || gen.themeOfTheDay || track.label}`
      : merged.topic_title || gen.themeOfTheDay || track.label,
    completed_today: completedSessions,
    hours_done_today: hoursDoneForDay,
    required_hours: requiredHours,
    calendar_day: calendarDay,
    unlocked_day: unlockedDay,
    day_locked: cleanDay > unlockedDay && !isCompletedDay,
    day_completed: isCompletedDay,
    sessions: enrichedSessions,
  };
}

async function complete300x8Session({ phone, courseId = '', dayNumber = 1, sessionNumber = 1, scorePct = 90, notes = '', learnerKey = 'primary', fullDayPass = false } = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone required');
  const profile = await getOrSyncStudentExamProfile(clean10);
  const cId = courseId || profile?.active_course_id || 'school-std-10';
  const {
    resolveStorageCourseId,
    getDayCalendarMetadata,
    completeDayAndUnlockNext,
  } = require('./academicCalendarService');
  const storageCourseId = resolveStorageCourseId(cId, learnerKey);
  const day = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const sess = Math.max(1, Math.min(8, Number(sessionNumber) || 1));

  await pool.query(
    `INSERT INTO public.tuto_session_progress (user_phone, course_id, day_number, session_number, score_pct, notes, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_phone, course_id, day_number, session_number) DO UPDATE SET
       score_pct = COALESCE(EXCLUDED.score_pct, tuto_session_progress.score_pct),
       notes = COALESCE(NULLIF(EXCLUDED.notes, ''), tuto_session_progress.notes),
       updated_at = NOW()`,
    [clean10, storageCourseId, day, sess, scorePct, notes || 'Completed via AISOLOGY 365x8']
  );

  await awardStudentQuizXp(clean10, 20);
  const unlockOut = await completeDayAndUnlockNext({
    phone: clean10,
    courseId: cId,
    dayNumber: day,
    learnerKey,
    fullDayPass: Boolean(fullDayPass),
  }).catch(() => null);
  try {
    const { logStudyActivity } = require('./educationDashboardService');
    if (typeof logStudyActivity === 'function') {
      await logStudyActivity({ phone: clean10, minutes: 45, lessons: 1, xp: 20 });
    }
  } catch { /* ignore circular fallback */ }

  const totalRes = await pool.query(
    `SELECT COUNT(*) AS cnt FROM public.tuto_session_progress WHERE user_phone = $1 AND course_id = $2`,
    [clean10, storageCourseId]
  ).catch(() => ({ rows: [{ cnt: 1 }] }));

  return {
    phone: clean10,
    course_id: cId,
    learner_key: learnerKey || 'primary',
    day_number: day,
    session_number: sess,
    completed_total: Number(totalRes.rows[0]?.cnt || 1),
    total_days: 365,
    total_sessions: 2920,
    xp_earned: 20,
    calendar_day: getDayCalendarMetadata(day),
    day_unlock: unlockOut,
    unlocked_day: unlockOut?.unlocked_day || day,
    day_completed: Boolean(unlockOut?.day_completed),
    unlocked_next: Boolean(unlockOut?.unlocked_next),
    completed_hours_today: unlockOut?.completed_hours || 1,
    required_hours: unlockOut?.required_hours || 6,
  };
}

module.exports = {
  EXAM_TRACK_CATALOG,
  getAllKnownCatalogEntries,
  ensureAdhocCoursesLoaded,
  upsertAdhocCacheEntry,
  removeAdhocCacheEntry,
  normalizeBoard,
  resolveExamTrack,
  getHourlySlotsForTrack,
  getOrSyncStudentExamProfile,
  enrollStudentExamTrack,
  fetchMockQuestionsForTrack,
  startWhatsAppMockExam,
  gradeAndAdvanceWhatsAppMock,
  getDailyTutoLesson,
  completeTutoDayLesson,
  getStudentExamReportCard,
  get300x8DaySchedule,
  complete300x8Session,
};
