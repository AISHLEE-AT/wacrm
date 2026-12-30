const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { evaluateMarksCutoff } = require('./autoBotEngine');
const {
  ADMITO_CATEGORY_LIST,
  ADMITO_INSTITUTION_CATALOG,
  ADMITO_COURSE_SWOT_LIBRARY,
  CURATED_COUNSELING_VIDEOS,
} = require('./admitoCatalogData');

let admitoSchemaPromise = null;

async function ensureAdmitoTables() {
  if (admitoSchemaPromise) return admitoSchemaPromise;
  admitoSchemaPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.edu_admission_profiles (
        user_phone TEXT PRIMARY KEY,
        student_name TEXT DEFAULT '',
        stage TEXT DEFAULT 'plus1_plus2',
        current_class TEXT DEFAULT '',
        board TEXT DEFAULT 'TNSB',
        subject_stream TEXT DEFAULT '',
        marks_pct TEXT DEFAULT '',
        entrance_exam TEXT DEFAULT '',
        entrance_score TEXT DEFAULT '',
        english_level TEXT DEFAULT 'basic_school',
        preferred_region TEXT DEFAULT 'tn',
        target_course_id TEXT DEFAULT '',
        target_goal TEXT DEFAULT '',
        budget_band TEXT DEFAULT 'govt_aided',
        family_income_band TEXT DEFAULT 'under_2_5l',
        community TEXT DEFAULT 'BC',
        first_graduate BOOLEAN DEFAULT FALSE,
        district TEXT DEFAULT '',
        career_dream TEXT DEFAULT '',
        student_intro_video_url TEXT DEFAULT '',
        counselor_video_url TEXT DEFAULT '',
        counselor_video_title TEXT DEFAULT '',
        counselor_notes TEXT DEFAULT '',
        counselor_phone TEXT DEFAULT '',
        swot_json JSONB DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.edu_admission_videos (
        id BIGSERIAL PRIMARY KEY,
        target_phone TEXT DEFAULT 'ALL',
        stage TEXT DEFAULT 'all',
        title TEXT NOT NULL,
        tamil_title TEXT DEFAULT '',
        youtube_url TEXT NOT NULL,
        youtube_id TEXT DEFAULT '',
        summary TEXT DEFAULT '',
        created_by TEXT DEFAULT 'admin',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `).catch((err) => {
      admitoSchemaPromise = null;
      console.warn('[ADMITO SCHEMA WARN]', err.message);
    });
  })();
  return admitoSchemaPromise;
}

function extractYoutubeId(rawUrl = '') {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const m =
    s.match(/[?&]v=([A-Za-z0-9_-]{6,15})/) ||
    s.match(/youtu\.be\/([A-Za-z0-9_-]{6,15})/) ||
    s.match(/youtube\.com\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,15})/);
  return m ? m[1] : '';
}

function getEnrichedCourses(courses = ADMITO_COURSE_SWOT_LIBRARY) {
  const instMap = new Map(ADMITO_INSTITUTION_CATALOG.map((c) => [c.id, c]));
  return courses.map((course) => {
    const related = (course.related_college_ids || [])
      .map((id) => instMap.get(id))
      .filter(Boolean)
      .map((col) => ({
        id: col.id,
        name: col.name,
        tamil_name: col.tamil_name || '',
        city: col.city,
        board: col.board,
        region: col.region,
        fees_band: col.fees_band,
        portal_url: col.portal_url,
      }));
    return { ...course, related_colleges: related };
  });
}

function computeDeterministicStudentSwot(profile = {}, targetCourse = null, targetCollege = null) {
  const stage = String(profile.stage || 'plus1_plus2').toLowerCase();
  const marksNum = Number(String(profile.marks_pct || profile.entrance_score || '').replace(/[^0-9.]/g, '')) || 0;
  const eng = String(profile.english_level || 'basic_school').toLowerCase();
  const budget = String(profile.budget_band || 'govt_aided').toLowerCase();
  const isFirstGrad = Boolean(profile.first_graduate);
  const region = String(profile.preferred_region || 'tn').toLowerCase();

  const strengths = [];
  const weaknesses = [];
  const opportunities = [];
  const threats = [];

  if (marksNum >= 85) {
    strengths.push('High score momentum (>85%): strong chance for Govt Merit / Top NIRF seats.');
  } else if (marksNum > 0) {
    strengths.push(`Clear academic record (${marksNum}): focused mock improvement can lift rank quickly.`);
  } else {
    strengths.push('Early career planning puts you ahead of 80% students who decide last-minute.');
  }

  if (isFirstGrad) {
    strengths.push('Eligible for First-Graduate Fee Waiver + TN Tamil Pudhalvan / Pudhumai Penn ₹1,000/mo.');
  }
  if (eng === 'fluent_ielts') {
    strengths.push('Strong English readiness: ready for National Interviews, IELTS & Study Abroad.');
  }

  if (eng === 'beginner' || eng === 'basic_school') {
    weaknesses.push('English fluency gap: practice 20 mins daily in AISOLOGY SIA Spoken English before interviews.');
  }
  if (marksNum > 0 && marksNum < 70) {
    weaknesses.push('Score needs boost in core subjects — finish daily Wrong Answers Practice (TestO) for 30 days.');
  } else if (!profile.entrance_exam) {
    weaknesses.push('Entrance exam target not locked yet — finalize 1 primary exam + 1 safe backup exam.');
  }

  if (stage === 'school' || stage === 'school_lkg_10') {
    opportunities.push('Apply early for JNV / KVS Free Merit CBSE or TN RTE 25% Quota seats & Foundation olympiads.');
  } else if (stage === 'iti' || stage === 'diploma') {
    opportunities.push('Apply cleanly for TN Govt ITI (₹0 Tuition + ₹750/mo Stipend) or DoTE Polytechnic -> Direct 2nd-Year B.E Lateral Entry.');
  } else if (stage === 'pg' || stage === 'pg_aspirant') {
    opportunities.push('Target GATE (₹12,400/mo stipend), TANCET Govt MBA/MCA, or Germany ₹0 Tuition MS.');
  } else {
    opportunities.push('Apply across TNEA/CUET/TNGASA/TN Medical Counseling simultaneously — keep both Merit & Aided backups.');
  }
  if (region === 'abroad') {
    opportunities.push('Germany Public Universities charge ₹0 tuition; UK/Singapore/Canada offer merit scholarships.');
  }

  if (budget === 'govt_free' || budget === 'govt_aided') {
    threats.push('Avoid unapproved private colleges demanding donations — always check NAAC / AICTE / NMC status first.');
  }
  threats.push('Beware of fake abroad agents & missing state counseling registration deadlines.');

  if (targetCourse?.swot) {
    if (targetCourse.swot.s?.[0]) strengths.push(`${targetCourse.title}: ${targetCourse.swot.s[0]}`);
    if (targetCourse.swot.o?.[0]) opportunities.push(`Course Scope: ${targetCourse.swot.o[0]}`);
  }
  if (targetCollege?.swot) {
    if (targetCollege.swot.s?.[0]) strengths.push(`${targetCollege.name}: ${targetCollege.swot.s[0]}`);
    if (targetCollege.swot.t?.[0]) threats.push(`College Check: ${targetCollege.swot.t[0]}`);
  }

  const nextActionsEn = [
    stage === 'pg' || stage === 'pg_aspirant'
      ? 'Lock PG exam target (GATE / TANCET / CAT) and build 30-day TestO daily practice.'
      : 'Submit final marks + budget cleanly so AdmitO ranks top 5 zero-risk Govt/Aided seats.',
    eng === 'beginner' || eng === 'basic_school'
      ? 'Turn on 15-min daily SIA Bilingual English Helper to boost college & visa confidence.'
      : 'Compare minimum 3 colleges (1 Dream, 1 Safe Merit, 1 Financial Aid) before counseling lock.',
    'Watch your personalized Counseling YouTube Guide & verify official TN / National portal dates.',
  ];

  const tamilSummary = `உங்கள் SWOT சுருக்கம்: பலம் — ${strengths[0]} | சரி செய்ய வேண்டியது — ${weaknesses[0] || 'தினசரி தேர்வு பயிற்சி'} | வாய்ப்பு — ${opportunities[0]}`;

  return {
    generated_at: new Date().toISOString(),
    source: 'admito_swot_engine',
    strengths,
    weaknesses,
    opportunities,
    threats,
    next_actions: nextActionsEn,
    tamil_summary: tamilSummary,
  };
}

async function getAdmitoHub(rawPhone = '', stageFilter = '', categoryFilter = '') {
  await ensureAdmitoTables();
  const clean10 = normalizePhone(rawPhone || '').clean10;
  let savedProfile = null;
  let customVideos = [];

  if (clean10) {
    const [profRes, stuRes, vidRes] = await Promise.all([
      pool.query(`SELECT * FROM public.edu_admission_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(`SELECT full_name, exam_goal, school_board, unlocked_day FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT * FROM public.edu_admission_videos WHERE target_phone = $1 OR target_phone = 'ALL' ORDER BY (CASE WHEN target_phone = $1 THEN 0 ELSE 1 END), created_at DESC LIMIT 12`,
        [clean10]
      ).catch(() => ({ rows: [] })),
    ]);
    savedProfile = profRes.rows[0] || (stuRes.rows[0]
      ? {
          user_phone: clean10,
          student_name: stuRes.rows[0].full_name || '',
          board: stuRes.rows[0].school_board || 'TNSB',
          target_goal: stuRes.rows[0].exam_goal || '',
        }
      : null);
    customVideos = vidRes.rows || [];
  }

  const stageNorm = String(stageFilter || savedProfile?.stage || '').trim().toLowerCase();
  const catNorm = String(categoryFilter || '').trim().toLowerCase();
  const enrichedCourses = getEnrichedCourses(ADMITO_COURSE_SWOT_LIBRARY);

  const institutions = ADMITO_INSTITUTION_CATALOG.filter((c) => {
    if (catNorm && catNorm !== 'all' && c.category !== catNorm) return false;
    if (stageNorm && stageNorm !== 'all') {
      if (stageNorm.includes('plus')) return c.stage === 'ug' || c.stage === 'school' || c.stage === 'diploma' || c.stage === 'iti';
      if (c.stage !== stageNorm) return false;
    }
    return true;
  });

  const personalSwot = savedProfile?.swot_json && Object.keys(savedProfile.swot_json).length > 0
    ? savedProfile.swot_json
    : computeDeterministicStudentSwot(savedProfile || {});

  const personalVideoUrl = savedProfile?.counselor_video_url || '';
  const allVideos = [
    ...(personalVideoUrl
      ? [{
          id: 'personal_counselor_video',
          target_phone: clean10,
          stage: savedProfile?.stage || 'all',
          is_personal: true,
          title: savedProfile?.counselor_video_title || 'Your Personal Admission Counseling Video',
          tamil_title: 'உங்களுக்கான தனிப்பட்ட ஆலோசனை வீடியோ',
          youtube_url: personalVideoUrl,
          youtube_id: extractYoutubeId(personalVideoUrl),
          summary: savedProfile?.counselor_notes || 'Recorded counseling session attached by AISOLOGY Counselor.',
        }]
      : []),
    ...(savedProfile?.student_intro_video_url
      ? [{
          id: 'student_intro_video',
          target_phone: clean10,
          stage: savedProfile?.stage || 'all',
          is_student_recording: true,
          title: 'Your Recorded Student Intro / Goal Video',
          tamil_title: 'மாணவர் பதிவு செய்த அறிமுக வீடியோ',
          youtube_url: savedProfile.student_intro_video_url,
          youtube_id: extractYoutubeId(savedProfile.student_intro_video_url),
          summary: 'Student self-recorded video uploaded on YouTube & linked to AdmitO profile.',
        }]
      : []),
    ...customVideos.map((v) => ({ ...v, youtube_id: v.youtube_id || extractYoutubeId(v.youtube_url) })),
    ...CURATED_COUNSELING_VIDEOS,
  ];

  return {
    module: {
      name: 'AdmitO',
      title: 'AdmitO — Complete Courses, Specializations, Schools & Colleges Guide',
      tamil_title: 'AdmitO — முழுப் படிப்புகள், தகுதிகள், பள்ளிகள், கல்லூரிகள் & SWOT வழிகாட்டி',
      tagline: 'India & Tamil Nadu Complete Courses (CA, Law, Film, Fashion, ITI, Diploma, UG, PG), Schools & Counseling Links',
    },
    categories: ADMITO_CATEGORY_LIST,
    profile: savedProfile,
    swot: personalSwot,
    institutions,
    all_institutions: ADMITO_INSTITUTION_CATALOG,
    courses_swot: enrichedCourses,
    all_courses: enrichedCourses,
    videos: allVideos,
  };
}

async function saveAdmitoProfile(payload = {}) {
  await ensureAdmitoTables();
  const clean10 = normalizePhone(payload.phone || payload.user_phone || '').clean10;
  if (!clean10 || clean10.length !== 10) {
    throw new Error('Valid 10-digit mobile number is required to save admission dossier');
  }

  const targetCourse = ADMITO_COURSE_SWOT_LIBRARY.find((c) => c.id === payload.target_course_id) || null;
  const targetCollege = ADMITO_INSTITUTION_CATALOG.find((c) => c.id === payload.target_college_id) || null;
  const swotJson = computeDeterministicStudentSwot(payload, targetCourse, targetCollege);

  const upsert = await pool.query(
    `INSERT INTO public.edu_admission_profiles (
       user_phone, student_name, stage, current_class, board, subject_stream, marks_pct,
       entrance_exam, entrance_score, english_level, preferred_region, target_course_id,
       target_goal, budget_band, family_income_band, community, first_graduate, district,
       career_dream, student_intro_video_url, swot_json, updated_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,NOW()
     )
     ON CONFLICT (user_phone) DO UPDATE SET
       student_name = COALESCE(NULLIF(EXCLUDED.student_name,''), public.edu_admission_profiles.student_name),
       stage = EXCLUDED.stage,
       current_class = EXCLUDED.current_class,
       board = EXCLUDED.board,
       subject_stream = EXCLUDED.subject_stream,
       marks_pct = EXCLUDED.marks_pct,
       entrance_exam = EXCLUDED.entrance_exam,
       entrance_score = EXCLUDED.entrance_score,
       english_level = EXCLUDED.english_level,
       preferred_region = EXCLUDED.preferred_region,
       target_course_id = EXCLUDED.target_course_id,
       target_goal = EXCLUDED.target_goal,
       budget_band = EXCLUDED.budget_band,
       family_income_band = EXCLUDED.family_income_band,
       community = EXCLUDED.community,
       first_graduate = EXCLUDED.first_graduate,
       district = EXCLUDED.district,
       career_dream = EXCLUDED.career_dream,
       student_intro_video_url = COALESCE(NULLIF(EXCLUDED.student_intro_video_url,''), public.edu_admission_profiles.student_intro_video_url),
       swot_json = EXCLUDED.swot_json,
       updated_at = NOW()
     RETURNING *`,
    [
      clean10,
      String(payload.student_name || '').trim(),
      String(payload.stage || 'plus1_plus2').trim(),
      String(payload.current_class || '').trim(),
      String(payload.board || 'TNSB').trim(),
      String(payload.subject_stream || '').trim(),
      String(payload.marks_pct || '').trim(),
      String(payload.entrance_exam || '').trim(),
      String(payload.entrance_score || '').trim(),
      String(payload.english_level || 'basic_school').trim(),
      String(payload.preferred_region || 'tn').trim(),
      String(payload.target_course_id || '').trim(),
      String(payload.target_goal || '').trim(),
      String(payload.budget_band || 'govt_aided').trim(),
      String(payload.family_income_band || 'under_2_5l').trim(),
      String(payload.community || 'BC').trim(),
      Boolean(payload.first_graduate),
      String(payload.district || '').trim(),
      String(payload.career_dream || '').trim(),
      String(payload.student_intro_video_url || '').trim(),
      JSON.stringify(swotJson),
    ]
  );

  return {
    success: true,
    profile: upsert.rows[0] || { ...payload, user_phone: clean10, swot_json: swotJson },
    swot: swotJson,
  };
}

async function runAdmitoSwotAnalysis({ phone = '', targetCourseId = '', targetCollegeId = '', profile = {}, useAi = false } = {}) {
  await ensureAdmitoTables();
  let mergedProfile = { ...profile };
  const clean10 = normalizePhone(phone || '').clean10;
  if (clean10) {
    const res = await pool.query(`SELECT * FROM public.edu_admission_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] }));
    if (res.rows[0]) mergedProfile = { ...res.rows[0], ...mergedProfile };
  }

  const course = ADMITO_COURSE_SWOT_LIBRARY.find((c) => c.id === targetCourseId) || null;
  const college = ADMITO_INSTITUTION_CATALOG.find((c) => c.id === targetCollegeId) || null;
  const baseSwot = computeDeterministicStudentSwot(mergedProfile, course, college);

  if (useAi) {
    try {
      const { callAi } = require('./aiRouter');
      const aiPrompt =
        `Provide a concise bilingual (simple English + Tamil one-liner) SWOT for a student: ` +
        `Stage=${mergedProfile.stage || '12th'}, Board=${mergedProfile.board || 'TNSB'}, Marks=${mergedProfile.marks_pct || 'N/A'}, ` +
        `English=${mergedProfile.english_level || 'basic'}, Goal=${course?.title || mergedProfile.target_goal || 'UG/PG'}, ` +
        `College=${college?.name || 'Top Merit'}. Keep words very simple for parents & rural students.`;
      const aiOut = await callAi({ prompt: aiPrompt, role: 'student', userPhone: clean10, maxTokens: 320 });
      if (aiOut?.text) {
        baseSwot.ai_counselor_note = String(aiOut.text).trim();
        baseSwot.source = 'admito_ai_hybrid';
      }
    } catch (_) {}
  }

  if (clean10) {
    await pool.query(
      `UPDATE public.edu_admission_profiles SET swot_json = $2::jsonb, updated_at = NOW() WHERE user_phone = $1`,
      [clean10, JSON.stringify(baseSwot)]
    ).catch(() => {});
  }

  return { success: true, swot: baseSwot, course, college };
}

async function attachAdmitoVideoLink({
  actorPhone = 'admin',
  targetPhone = 'ALL',
  stage = 'all',
  title = 'Personal Admission Counseling Video',
  tamilTitle = '',
  youtubeUrl = '',
  counselorNotes = '',
} = {}) {
  await ensureAdmitoTables();
  const cleanUrl = String(youtubeUrl || '').trim();
  const ytId = extractYoutubeId(cleanUrl);
  if (!cleanUrl || !ytId) {
    throw new Error('Please enter a valid YouTube video URL (youtube.com/watch?v=... or youtu.be/...)');
  }

  const cleanTarget = String(targetPhone || 'ALL').trim().toUpperCase() === 'ALL'
    ? 'ALL'
    : normalizePhone(targetPhone).clean10;
  if (!cleanTarget) throw new Error('Invalid target phone or ALL scope');

  if (cleanTarget !== 'ALL') {
    await pool.query(
      `INSERT INTO public.edu_admission_profiles (user_phone, counselor_video_url, counselor_video_title, counselor_notes, counselor_phone, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_phone) DO UPDATE SET
         counselor_video_url = EXCLUDED.counselor_video_url,
         counselor_video_title = EXCLUDED.counselor_video_title,
         counselor_notes = COALESCE(NULLIF(EXCLUDED.counselor_notes,''), public.edu_admission_profiles.counselor_notes),
         counselor_phone = EXCLUDED.counselor_phone,
         updated_at = NOW()`,
      [cleanTarget, cleanUrl, String(title || 'Personal Counseling Video').trim(), String(counselorNotes || '').trim(), normalizePhone(actorPhone).clean10 || 'admin']
    );
  }

  const ins = await pool.query(
    `INSERT INTO public.edu_admission_videos (target_phone, stage, title, tamil_title, youtube_url, youtube_id, summary, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [cleanTarget, String(stage || 'all').trim(), String(title).trim(), String(tamilTitle || '').trim(), cleanUrl, ytId, String(counselorNotes || '').trim(), normalizePhone(actorPhone).clean10 || 'admin']
  );

  return { success: true, video: ins.rows[0] || { target_phone: cleanTarget, youtube_url: cleanUrl, youtube_id: ytId, title } };
}

async function listAdmitoStudentDossiers({ search = '', stage = 'all', limit = 50 } = {}) {
  await ensureAdmitoTables();
  const res = await pool.query(
    `SELECT * FROM public.edu_admission_profiles ORDER BY updated_at DESC LIMIT $1`,
    [Math.min(200, Math.max(5, Number(limit) || 50))]
  ).catch(() => ({ rows: [] }));

  let list = res.rows || [];
  const q = String(search || '').trim().toLowerCase();
  const st = String(stage || 'all').trim().toLowerCase();
  if (st && st !== 'all') list = list.filter((r) => String(r.stage || '').toLowerCase() === st);
  if (q) {
    list = list.filter((r) =>
      `${r.user_phone} ${r.student_name} ${r.district} ${r.target_goal} ${r.board}`.toLowerCase().includes(q)
    );
  }
  return { count: list.length, students: list };
}

async function evaluateAdmitoCutoff({ stream = 'tnea', score = 0, community = 'BC' } = {}) {
  const st = String(stream || 'tnea').toLowerCase();
  const val = Number(score) || 0;
  const comm = String(community || 'BC').toUpperCase();

  if (st.includes('clat') || st.includes('law')) {
    return {
      exam: 'CLAT / Law Admission (/120)',
      score: val,
      community: comm,
      band_recommendation: val >= 90
        ? 'Top-3 NLU Zone (NLSIU Bengaluru / NALSAR Hyderabad / WB NUJS)'
        : val >= 70
          ? 'Strong NLU & TNNLU Tiruchirappalli Domicile Zone'
          : 'TNDALU Govt Law Colleges (Chennai/Madurai/CBE) Merit Route on 12th Marks (NO CLAT needed)',
      portal: 'https://consortiumofnlus.ac.in',
    };
  }
  if (st.includes('cat') || st.includes('tancet') || st.includes('mba') || st.includes('mca')) {
    return {
      exam: st.includes('cat') ? 'IIM CAT Percentile (/100)' : 'TANCET MBA / MCA Percentile (/100)',
      score: val,
      community: comm,
      band_recommendation: val >= 95
        ? 'IIM Trichy / IIM ABC / IIT DoMS / Anna Univ CEG Top Merit Band'
        : val >= 80
          ? 'PSG IM Coimbatore / SSN / Thiagarajar / Liba / Anna Univ Regional MBA & MCA'
          : 'Keep TestO Quant & DI daily practice active to jump above 92+ percentile!',
      portal: st.includes('cat') ? 'https://iimcat.ac.in' : 'https://tancet.annauniv.edu',
    };
  }
  if (st.includes('gate')) {
    return {
      exam: 'GATE PG Engineering (/100 Marks or Score)',
      score: val,
      community: comm,
      band_recommendation: val >= 55
        ? 'IISc / IIT Madras / NIT Trichy M.Tech + ₹12,400/mo AICTE Stipend & PSU Calls'
        : val >= 32
          ? 'Anna University CEG / MIT / NIT Self-Sponsored + Govt M.E with Stipend Eligibility'
          : 'Focus on previous 10-year TestO GATE drills to cross qualifying marks cleanly.',
      portal: 'https://gate2026.iitg.ac.in',
    };
  }
  if (st.includes('diploma') || st.includes('iti')) {
    return {
      exam: '10th Std Board Marks (/500) -> ITI & Polytechnic',
      score: val,
      community: comm,
      band_recommendation: val >= 420
        ? 'Top Govt Polytechnics (CPT Tharamani Chennai / PSG Poly / Thiagarajar) Merit Guarantee'
        : val >= 300
          ? 'Govt & Aided Polytechnics + Top Govt NCVT ITI Electrician / CNC / Fitter Trades'
          : 'Direct TN Govt ITI Counseling (₹0 Tuition + ₹750/mo Stipend + Lateral Diploma Path)',
      portal: st.includes('iti') ? 'https://skilltraining.tn.gov.in' : 'https://www.tndte.gov.in',
    };
  }
  if (st.includes('nift') || st.includes('nid') || st.includes('design')) {
    return {
      exam: 'NIFT / NID / UCEED Design Entrance (/100)',
      score: val,
      community: comm,
      band_recommendation: val >= 75
        ? 'NIFT Chennai / Delhi / Bengaluru & NID Top Merit Studio Round Zone (+Sarthak Waiver Eligible)'
        : 'FDDI Chennai / NIFT-TEA Tiruppur / State Apparel & Design Colleges Merit Zone',
      portal: 'https://www.nift.ac.in',
    };
  }

  if (typeof evaluateMarksCutoff === 'function') {
    return evaluateMarksCutoff({ stream, score, community });
  }
  return { exam: String(stream).toUpperCase(), score, community, band_recommendation: 'Saved for counselor review.' };
}

module.exports = {
  ensureAdmitoTables,
  extractYoutubeId,
  ADMITO_CATEGORY_LIST,
  ADMITO_INSTITUTION_CATALOG,
  ADMITO_COURSE_SWOT_LIBRARY,
  CURATED_COUNSELING_VIDEOS,
  computeDeterministicStudentSwot,
  getEnrichedCourses,
  getAdmitoHub,
  saveAdmitoProfile,
  runAdmitoSwotAnalysis,
  attachAdmitoVideoLink,
  listAdmitoStudentDossiers,
  evaluateAdmitoCutoff,
};
