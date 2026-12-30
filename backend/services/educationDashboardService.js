const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const {
  resolveExamTrack,
  getOrSyncStudentExamProfile,
  enrollStudentExamTrack,
  getDailyTutoLesson,
} = require('./waExamCoachingService');
const { getStudentScholarships } = require('./makkalSiaEngines');

let _eduSchemaEnsured = false;

async function ensureEducationOsTables() {
  if (_eduSchemaEnsured) return;
  await pool.query(`
    ALTER TABLE public.tuto_student_profiles
      ADD COLUMN IF NOT EXISTS exam_goal VARCHAR(32) DEFAULT 'class_10',
      ADD COLUMN IF NOT EXISTS daily_target_minutes INTEGER DEFAULT 45,
      ADD COLUMN IF NOT EXISTS current_streak INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS longest_streak INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS last_study_date DATE,
      ADD COLUMN IF NOT EXISTS preferred_lang VARCHAR(8) DEFAULT 'en',
      ADD COLUMN IF NOT EXISTS onboarding_synced BOOLEAN DEFAULT TRUE;

    CREATE TABLE IF NOT EXISTS public.edu_study_activity_log (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_phone VARCHAR(20) NOT NULL,
      activity_date DATE NOT NULL DEFAULT CURRENT_DATE,
      minutes_spent INTEGER NOT NULL DEFAULT 0,
      lessons_done INTEGER NOT NULL DEFAULT 0,
      tests_done INTEGER NOT NULL DEFAULT 0,
      doubts_asked INTEGER NOT NULL DEFAULT 0,
      xp_earned INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_phone, activity_date)
    );

    CREATE TABLE IF NOT EXISTS public.edu_subject_mastery (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_phone VARCHAR(20) NOT NULL,
      track_key VARCHAR(32) NOT NULL DEFAULT 'class_10',
      subject_name VARCHAR(64) NOT NULL,
      attempted_count INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      accuracy_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
      last_practiced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_phone, track_key, subject_name)
    );

    CREATE TABLE IF NOT EXISTS public.edu_saved_bookmarks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_phone VARCHAR(20) NOT NULL,
      item_type VARCHAR(24) NOT NULL DEFAULT 'question',
      item_ref_id TEXT NOT NULL,
      subject VARCHAR(64) DEFAULT 'General',
      title TEXT NOT NULL,
      content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_phone, item_type, item_ref_id)
    );

    CREATE TABLE IF NOT EXISTS public.edu_doubt_threads (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_phone VARCHAR(20) NOT NULL,
      track_key VARCHAR(32) DEFAULT 'class_10',
      subject VARCHAR(64) DEFAULT 'General',
      question_text TEXT NOT NULL,
      has_image BOOLEAN NOT NULL DEFAULT FALSE,
      ai_answer TEXT NOT NULL,
      provider VARCHAR(48) DEFAULT 'ai',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.edu_scholarships_saved (
      user_phone VARCHAR(20) NOT NULL,
      scholarship_code VARCHAR(64) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'saved',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_phone, scholarship_code)
    );
  `).catch(() => {});
  _eduSchemaEnsured = true;
}

function getDefaultSubjectsForTrack(trackKey = 'class_10') {
  const k = String(trackKey || 'class_10').toLowerCase();
  if (k === 'neet') return ['Biology', 'Physics', 'Chemistry'];
  if (k === 'jee') return ['Mathematics', 'Physics', 'Chemistry'];
  if (k === 'ifs') return ['Forestry & Ecology', 'Botany & Zoology', 'GS Polity & Env', 'CSAT'];
  if (k === 'mba') return ['Quant Aptitude', 'DILR & Puzzles', 'VARC English', 'Business GK'];
  if (k === 'banking') return ['Quant & DI', 'Reasoning Puzzles', 'Banking Awareness', 'English Grammar'];
  if (k === 'sports_academy' || k === 'sports') {
    return ['Athletic Conditioning', 'Sports Science & Nutrition', 'Core Academics', 'Tactics & Psychology'];
  }
  if (k === 'college_engg') return ['DSA & Algorithms', 'Core Engineering', 'GATE & Aptitude', 'Mini Project & Lab'];
  if (k === 'college_ug' || k === 'college') {
    return ['Core Major', 'Coding & Aptitude', 'Communication', 'Lab & Assessment'];
  }
  if (k.startsWith('tnpsc') || k === 'upsc' || k === 'nda') {
    return ['General Tamil', 'Polity & History', 'Aptitude', 'General Science'];
  }
  if (['lkg', 'ukg', 'class_1', 'class_2', 'class_3', 'class_4', 'class_5'].includes(k)) {
    return ['Mathematics', 'English', 'Tamil', 'Environmental Science'];
  }
  return ['Mathematics', 'Science', 'Tamil', 'English', 'Social Science'];
}

function mapOnboardingSelectionsToTrack(selections = {}) {
  const goal = String(selections?.exam_goal || '').toLowerCase();
  const cls = String(selections?.academic_class || '').toLowerCase();
  const customCourse = String(selections?.exam_track || selections?.course || '').trim();
  const rawPicked = (customCourse || cls || '').trim();
  const legacyBuckets = new Set(['class_lkg_5', 'class_6_9', 'class_11_12', 'college_grad']);
  if (rawPicked && !legacyBuckets.has(rawPicked.toLowerCase())) {
    const exactTrack = resolveExamTrack(rawPicked, selections?.school_board || 'TNSB');
    if (exactTrack && exactTrack.key) {
      return {
        trackKey: exactTrack.key,
        board: selections?.school_board || exactTrack.school_board || exactTrack.board_default || 'TNSB',
      };
    }
  }
  if (goal.includes('neet') || cls.includes('neet')) return { trackKey: 'neet', board: 'CBSE' };
  if (goal.includes('jee') || cls.includes('jee')) return { trackKey: 'jee', board: 'CBSE' };
  if (goal.includes('ifs') || cls.includes('ifs')) return { trackKey: 'ifs', board: 'CBSE' };
  if (goal.includes('mba') || cls.includes('mba') || goal.includes('cat') || goal.includes('tancet')) {
    return { trackKey: 'mba', board: 'CBSE' };
  }
  if (goal.includes('bank') || cls.includes('bank') || goal.includes('ibps') || goal.includes('sbi')) {
    return { trackKey: 'banking', board: 'CBSE' };
  }
  if (goal.includes('sport') || cls.includes('sport') || cls.includes('athlete')) {
    return { trackKey: 'sports_academy', board: 'TN' };
  }
  if (goal.includes('tnpsc')) return { trackKey: 'tnpsc_4', board: 'TNSB' };
  if (goal.includes('upsc') || cls.includes('upsc')) return { trackKey: 'upsc', board: 'CBSE' };
  if (goal.includes('nda') || cls.includes('nda')) return { trackKey: 'nda', board: 'CBSE' };
  if (goal.includes('engg') || goal.includes('btech') || cls.includes('engg')) {
    return { trackKey: 'college_engg', board: 'CBSE' };
  }
  if (goal.includes('spoken') || goal.includes('college')) return { trackKey: 'college_ug', board: 'CBSE' };
  if (cls.includes('cbse')) {
    return { trackKey: cls.includes('12') ? 'class_12' : 'class_10', board: 'CBSE' };
  }
  if (cls.includes('11_12') || cls.includes('12') || cls.includes('+2')) return { trackKey: 'class_12', board: 'TNSB' };
  if (cls.includes('6_9') || cls.includes('8')) return { trackKey: 'class_8', board: 'TNSB' };
  if (cls.includes('lkg_5') || cls.includes('5')) return { trackKey: 'lkg', board: 'TNSB' };
  return { trackKey: cls || 'class_10', board: 'TNSB' };
}

async function ensureEduSeedForStudent(rawPhone, {
  fullName,
  examGoal,
  academicClass,
  schoolBoard,
  preferredLang = 'en',
  resetDayOne = false,
} = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return null;

  const track = resolveExamTrack(examGoal || academicClass || 'class_10', schoolBoard || 'TNSB');
  const enrolled = await enrollStudentExamTrack({
    phone: clean10,
    trackInput: track.key,
    board: track.school_board,
    full_name: fullName,
  }).catch(() => null);

  await pool.query(
    `UPDATE public.tuto_student_profiles
     SET exam_goal = $2,
         preferred_lang = COALESCE(NULLIF($3, ''), preferred_lang),
         unlocked_day = CASE WHEN $4 THEN 1 ELSE GREATEST(COALESCE(unlocked_day, 1), 1) END,
         onboarding_synced = TRUE,
         updated_at = NOW()
     WHERE user_phone = $1`,
    [clean10, track.key, preferredLang, Boolean(resetDayOne)]
  ).catch(() => {});

  if (resetDayOne) {
    await pool.query(
      `INSERT INTO public.edu_family_learners (
         family_phone, learner_key, learner_name, track_key, school_board, course_id, exam_term, unlocked_day, is_active, updated_at
       ) VALUES ($1, 'primary', $2, $3, $4, $5, 'annual', 1, TRUE, NOW())
       ON CONFLICT (family_phone, learner_key) DO UPDATE SET
         track_key = EXCLUDED.track_key,
         school_board = EXCLUDED.school_board,
         course_id = EXCLUDED.course_id,
         unlocked_day = CASE WHEN public.edu_family_learners.course_id = EXCLUDED.course_id THEN GREATEST(COALESCE(public.edu_family_learners.unlocked_day, 1), 1) ELSE 1 END,
         is_active = TRUE,
         updated_at = NOW()`,
      [clean10, String(fullName || 'Scholar').slice(0, 80), track.key, track.school_board, track.resolved_course_id]
    ).catch(() => {});
  }

  const subjects = getDefaultSubjectsForTrack(track.key);
  await Promise.all(
    subjects.map((subj) =>
      pool.query(
        `INSERT INTO public.edu_subject_mastery (user_phone, track_key, subject_name)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_phone, track_key, subject_name) DO NOTHING`,
        [clean10, track.key, subj]
      ).catch(() => {})
    )
  );

  return enrolled || getOrSyncStudentExamProfile(clean10);
}

async function recomputeConsecutiveStreak(clean10) {
  const actRes = await pool.query(
    `SELECT activity_date::text AS d
     FROM public.edu_study_activity_log
     WHERE user_phone = $1 AND (minutes_spent > 0 OR lessons_done > 0 OR tests_done > 0 OR xp_earned > 0)
     ORDER BY activity_date DESC
     LIMIT 60`,
    [clean10]
  ).catch(() => ({ rows: [] }));

  const days = actRes.rows.map((r) => String(r.d).slice(0, 10));
  if (!days.length) return { current_streak: 0, last_study_date: null };

  const uniqueSet = new Set(days);
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const iso = (dt) => dt.toISOString().slice(0, 10);
  let cursor = new Date(istNow);
  if (!uniqueSet.has(iso(cursor))) {
    cursor = new Date(istNow.getTime() - 86400000);
  }
  let streak = 0;
  while (uniqueSet.has(iso(cursor))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - 86400000);
  }
  return { current_streak: streak, last_study_date: days[0] };
}

async function logStudyActivity({
  phone,
  minutes = 10,
  lessons = 0,
  tests = 0,
  doubts = 0,
  xp = 0,
} = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) return null;

  const mins = Math.max(0, Math.round(Number(minutes) || 0));
  const less = Math.max(0, Math.round(Number(lessons) || 0));
  const tsts = Math.max(0, Math.round(Number(tests) || 0));
  const dbts = Math.max(0, Math.round(Number(doubts) || 0));
  const xpAdd = Math.max(0, Math.round(Number(xp) || 0));

  const logRes = await pool.query(
    `INSERT INTO public.edu_study_activity_log (
       user_phone, activity_date, minutes_spent, lessons_done, tests_done, doubts_asked, xp_earned, updated_at
     ) VALUES ($1, (NOW() AT TIME ZONE 'Asia/Kolkata')::date, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_phone, activity_date) DO UPDATE SET
       minutes_spent = edu_study_activity_log.minutes_spent + EXCLUDED.minutes_spent,
       lessons_done = edu_study_activity_log.lessons_done + EXCLUDED.lessons_done,
       tests_done = edu_study_activity_log.tests_done + EXCLUDED.tests_done,
       doubts_asked = edu_study_activity_log.doubts_asked + EXCLUDED.doubts_asked,
       xp_earned = edu_study_activity_log.xp_earned + EXCLUDED.xp_earned,
       updated_at = NOW()
     RETURNING *`,
    [clean10, mins, less, tsts, dbts, xpAdd]
  );

  const { current_streak, last_study_date } = await recomputeConsecutiveStreak(clean10);
  await pool.query(
    `UPDATE public.tuto_student_profiles
     SET current_streak = $2,
         longest_streak = GREATEST(COALESCE(longest_streak, 0), $2),
         last_study_date = COALESCE($3::date, last_study_date),
         total_xp = COALESCE(total_xp, 0) + $4,
         updated_at = NOW()
     WHERE user_phone = $1`,
    [clean10, current_streak, last_study_date, xpAdd]
  ).catch(() => {});

  return { activity: logRes.rows[0], current_streak };
}

async function recordSubjectMastery({
  phone,
  trackKey = 'class_10',
  subject = 'General',
  totalQuestions = 0,
  correctCount = 0,
} = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) return null;

  const track = resolveExamTrack(trackKey);
  const subj = String(subject || 'General').trim().slice(0, 64) || 'General';
  const att = Math.max(0, Math.round(Number(totalQuestions) || 0));
  const cor = Math.max(0, Math.min(att, Math.round(Number(correctCount) || 0)));

  const res = await pool.query(
    `INSERT INTO public.edu_subject_mastery (
       user_phone, track_key, subject_name, attempted_count, correct_count, accuracy_pct, last_practiced_at
     ) VALUES (
       $1, $2, $3, $4, $5, CASE WHEN $4 > 0 THEN ROUND(($5::numeric / $4::numeric) * 100, 2) ELSE 0 END, NOW()
     )
     ON CONFLICT (user_phone, track_key, subject_name) DO UPDATE SET
       attempted_count = edu_subject_mastery.attempted_count + EXCLUDED.attempted_count,
       correct_count = edu_subject_mastery.correct_count + EXCLUDED.correct_count,
       accuracy_pct = CASE
         WHEN (edu_subject_mastery.attempted_count + EXCLUDED.attempted_count) > 0
         THEN ROUND(((edu_subject_mastery.correct_count + EXCLUDED.correct_count)::numeric / (edu_subject_mastery.attempted_count + EXCLUDED.attempted_count)::numeric) * 100, 2)
         ELSE 0
       END,
       last_practiced_at = NOW()
     RETURNING *`,
    [clean10, track.key, subj, att, cor]
  );
  return res.rows[0];
}

async function submitEduTestAndSync({
  phone,
  userName,
  testTitle = 'TestO Practice CBT',
  trackKey = 'class_10',
  subject = 'General',
  totalQuestions = 5,
  correctCount = 0,
  wrongCount = 0,
  skippedCount = 0,
  score = 0,
  accuracyPercentage,
  timeSpentSeconds = 60,
  answersSummary = {},
} = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit student phone is required');

  const profile = await getOrSyncStudentExamProfile(clean10).catch(() => null);
  const track = resolveExamTrack(trackKey || profile?.academic_class || 'class_10', profile?.school_board || 'TNSB');
  const totalQ = Math.max(1, Math.round(Number(totalQuestions) || 1));
  const cor = Math.max(0, Math.round(Number(correctCount) || 0));
  const wrg = Math.max(0, Math.round(Number(wrongCount) || 0));
  const skp = Math.max(0, Math.round(Number(skippedCount) || 0));
  const acc = accuracyPercentage !== undefined
    ? Number(accuracyPercentage)
    : Number(((cor / totalQ) * 100).toFixed(2));
  const xpGain = Math.max(20, cor * 15 + 10);
  const minsSpent = Math.max(3, Math.round((Number(timeSpentSeconds) || 180) / 60));

  const ins = await pool.query(
    `INSERT INTO public.tuto_student_test_results (
       user_phone, user_name, test_title, category, subject, total_questions,
       correct_count, wrong_count, skipped_count, score, accuracy_percentage,
       time_spent_seconds, answers_summary, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,NOW())
     RETURNING *`,
    [
      clean10,
      userName || profile?.full_name || 'Student',
      testTitle,
      track.label,
      subject,
      totalQ,
      cor,
      wrg,
      skp,
      Number(score) || cor * (track.marks_right || 1) - wrg * (track.marks_wrong || 0),
      acc,
      Number(timeSpentSeconds) || 60,
      JSON.stringify(answersSummary || {}),
    ]
  );

  await Promise.all([
    recordSubjectMastery({
      phone: clean10,
      trackKey: track.key,
      subject,
      totalQuestions: totalQ,
      correctCount: cor,
    }),
    logStudyActivity({
      phone: clean10,
      minutes: minsSpent,
      tests: 1,
      xp: xpGain,
    }),
  ]);

  return {
    result: ins.rows[0],
    xp_earned: xpGain,
    track: track.key,
  };
}

async function updateStudentGoal({ phone, examGoal, schoolBoard, dailyTargetMinutes } = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone required');
  await ensureEduSeedForStudent(clean10, { examGoal, schoolBoard });
  if (dailyTargetMinutes !== undefined) {
    const mins = Math.max(15, Math.min(240, Math.round(Number(dailyTargetMinutes) || 45)));
    await pool.query(
      `UPDATE public.tuto_student_profiles SET daily_target_minutes = $2, updated_at = NOW() WHERE user_phone = $1`,
      [clean10, mins]
    );
  }
  return getStudentDashboardPayload(clean10);
}

async function addBookmark({ phone, itemType = 'question', itemRefId, subject = 'General', title, contentJson = {} } = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10 || !itemRefId || !title) throw new Error('phone, item_ref_id and title are required');
  const r = await pool.query(
    `INSERT INTO public.edu_saved_bookmarks (user_phone, item_type, item_ref_id, subject, title, content_json)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     ON CONFLICT (user_phone, item_type, item_ref_id) DO UPDATE SET
       title = EXCLUDED.title,
       subject = EXCLUDED.subject,
       content_json = EXCLUDED.content_json
     RETURNING *`,
    [clean10, itemType, String(itemRefId), subject, String(title).slice(0, 300), JSON.stringify(contentJson || {})]
  );
  return r.rows[0];
}

async function listBookmarks(rawPhone, itemType = '') {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return [];
  const params = [clean10];
  let sql = `SELECT * FROM public.edu_saved_bookmarks WHERE user_phone = $1`;
  if (itemType) {
    params.push(itemType);
    sql += ` AND item_type = $2`;
  }
  sql += ` ORDER BY created_at DESC LIMIT 60`;
  const r = await pool.query(sql, params);
  return r.rows;
}

async function removeBookmark(rawPhone, bookmarkId) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10 || !bookmarkId) throw new Error('phone and bookmark id are required');
  await pool.query(
    `DELETE FROM public.edu_saved_bookmarks WHERE id = $1 AND user_phone = $2`,
    [bookmarkId, clean10]
  );
  return { removed: true, id: bookmarkId };
}

async function saveDoubtThread({ phone, trackKey = 'class_10', subject = 'General', questionText, hasImage = false, aiAnswer, provider = 'ai' } = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10 || !questionText || !aiAnswer) return null;
  const ins = await pool.query(
    `INSERT INTO public.edu_doubt_threads (user_phone, track_key, subject, question_text, has_image, ai_answer, provider)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [clean10, trackKey, subject, String(questionText).slice(0, 1500), Boolean(hasImage), String(aiAnswer), provider]
  );
  await logStudyActivity({ phone: clean10, minutes: 5, doubts: 1, xp: 15 }).catch(() => {});
  return ins.rows[0];
}

async function listDoubtThreads(rawPhone) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return [];
  const r = await pool.query(
    `SELECT * FROM public.edu_doubt_threads WHERE user_phone = $1 ORDER BY created_at DESC LIMIT 20`,
    [clean10]
  );
  return r.rows;
}

async function toggleSavedScholarship({ phone, scholarshipCode, status = 'saved' } = {}) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10 || !scholarshipCode) throw new Error('phone and scholarship_code required');
  const ex = await pool.query(
    `SELECT * FROM public.edu_scholarships_saved WHERE user_phone = $1 AND scholarship_code = $2`,
    [clean10, scholarshipCode]
  );
  if (ex.rows.length && status === 'remove') {
    await pool.query(
      `DELETE FROM public.edu_scholarships_saved WHERE user_phone = $1 AND scholarship_code = $2`,
      [clean10, scholarshipCode]
    );
    return { scholarship_code: scholarshipCode, status: null };
  }
  const r = await pool.query(
    `INSERT INTO public.edu_scholarships_saved (user_phone, scholarship_code, status, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (user_phone, scholarship_code) DO UPDATE SET status = EXCLUDED.status, updated_at = NOW()
     RETURNING *`,
    [clean10, scholarshipCode, status]
  );
  return r.rows[0];
}

async function getStudentDashboardPayload(rawPhone) {
  await ensureEducationOsTables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return null;

  let profile = await getOrSyncStudentExamProfile(clean10);
  const trackKey = profile?.exam_goal || profile?.track?.key || 'class_10';
  await ensureEduSeedForStudent(clean10, {
    fullName: profile?.full_name,
    examGoal: trackKey,
    schoolBoard: profile?.school_board || 'TNSB',
  });
  profile = await getOrSyncStudentExamProfile(clean10);

  const { getUnlockedDayAndProgress, listFamilyLearners, getDayCalendarMetadata } = require('./academicCalendarService');
  const { listActiveAdminAlerts } = require('./adminAlertService');
  const resolvedCourseId = profile?.active_course_id || profile?.track?.resolved_course_id || 'school-std-10';
  const [unlockProg, alertsSummary, famLearnersRes, revDueRes] = await Promise.all([
    getUnlockedDayAndProgress(clean10, resolvedCourseId, 'primary').catch(() => ({ unlocked_day: 1, completed_days: [], hours_by_day: {} })),
    listActiveAdminAlerts({ phone: clean10, track: trackKey, limit: 10 }).catch(() => ({ alerts: [], unread_count: 0, latest_alert: null })),
    listFamilyLearners(clean10).catch(() => ({ active_learner_key: 'primary', learners: [] })),
    pool.query(
      `SELECT COUNT(*)::int AS cnt FROM public.edu_revision_queue
       WHERE user_phone = $1 AND next_due_date <= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date)`,
      [clean10]
    ).catch(() => ({ rows: [{ cnt: 0 }] })),
  ]);
  const unlockedDay = Math.max(1, Number(unlockProg?.unlocked_day || 1));
  const hoursDoneToday = Number(unlockProg?.hours_by_day?.[unlockedDay] || 0);
  const requiredHours = Number(getDayCalendarMetadata(unlockedDay)?.required_hours_for_unlock || 6);
  const dueRevisionCount = Number(revDueRes?.rows?.[0]?.cnt || 0);

  const [actRes, masteryRes, testsRes, bmRes, doubtsRes, schRes, lesson] = await Promise.all([
    pool.query(
      `SELECT activity_date::text AS date, minutes_spent, lessons_done, tests_done, doubts_asked, xp_earned
       FROM public.edu_study_activity_log
       WHERE user_phone = $1 AND activity_date >= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '6 days')
       ORDER BY activity_date ASC`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT subject_name, attempted_count, correct_count, accuracy_pct, last_practiced_at
       FROM public.edu_subject_mastery
       WHERE user_phone = $1 AND track_key = $2
       ORDER BY attempted_count DESC, subject_name ASC`,
      [clean10, trackKey]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT id, test_title, category, subject, total_questions, correct_count, wrong_count, score, accuracy_percentage, time_spent_seconds, created_at
       FROM public.tuto_student_test_results
       WHERE user_phone = $1
       ORDER BY created_at DESC LIMIT 6`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    listBookmarks(clean10).catch(() => []),
    listDoubtThreads(clean10).catch(() => []),
    pool.query(
      `SELECT scholarship_code, status FROM public.edu_scholarships_saved WHERE user_phone = $1`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    getDailyTutoLesson({ phone: clean10, trackInput: trackKey, board: profile?.school_board || 'TNSB', dayNumber: unlockedDay }).catch(() => null),
  ]);

  const actMap = new Map(actRes.rows.map((r) => [String(r.date).slice(0, 10), r]));
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const activity_7d = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(istNow.getTime() - i * 86400000);
    const isoDate = d.toISOString().slice(0, 10);
    const hit = actMap.get(isoDate);
    activity_7d.push({
      date: isoDate,
      label: d.toLocaleDateString('en-US', { weekday: 'short' }),
      minutes_spent: Number(hit?.minutes_spent || 0),
      lessons_done: Number(hit?.lessons_done || 0),
      tests_done: Number(hit?.tests_done || 0),
      doubts_asked: Number(hit?.doubts_asked || 0),
      xp_earned: Number(hit?.xp_earned || 0),
    });
  }
  const todayStats = activity_7d[activity_7d.length - 1] || { minutes_spent: 0, xp_earned: 0 };

  const mastery = masteryRes.rows.length
    ? masteryRes.rows.map((m) => ({
        subject_name: m.subject_name,
        attempted_count: Number(m.attempted_count || 0),
        correct_count: Number(m.correct_count || 0),
        accuracy_pct: Number(m.accuracy_pct || 0),
      }))
    : getDefaultSubjectsForTrack(trackKey).map((s) => ({
        subject_name: s,
        attempted_count: 0,
        correct_count: 0,
        accuracy_pct: 0,
      }));

  const sortedWeak = [...mastery].sort((a, b) => {
    if ((a.attempted_count === 0) !== (b.attempted_count === 0)) {
      return a.attempted_count > 0 ? -1 : 1;
    }
    return a.accuracy_pct - b.accuracy_pct;
  });
  const weakest_subject = sortedWeak[0] || mastery[0] || null;

  const savedSchMap = new Map(schRes.rows.map((r) => [r.scholarship_code, r.status]));
  const scholarships = getStudentScholarships().map((s) => ({
    ...s,
    saved_status: savedSchMap.get(s.id) || null,
  }));

  const targetMins = Number(profile?.daily_target_minutes || 45);
  const avgAcc = Number(profile?.avg_accuracy || profile?.avg_accuracy_pct || 0);
  let cohortEval = {
    cohort_percentile: Math.min(99.5, Math.max(45, Number((50 + Number(profile?.total_xp || 0) / 60 + avgAcc * 0.25).toFixed(1)))),
    cohort_total: 0,
    cutoff_prediction: null,
  };
  try {
    const { computeRealCohortAndCutoff } = require('./testSeriesEngineService');
    cohortEval = await computeRealCohortAndCutoff({ trackKey, accuracyPct: avgAcc });
  } catch {}

  return {
    student: {
      ...profile,
      exam_goal: trackKey,
      unlocked_day: unlockedDay,
      completed_days_count: Array.isArray(unlockProg?.completed_days) ? unlockProg.completed_days.length : 0,
      hours_done_today: hoursDoneToday,
      required_hours: requiredHours,
      due_revision_count: dueRevisionCount,
      active_learner_key: famLearnersRes?.active_learner_key || 'primary',
      daily_target_minutes: targetMins,
      today_minutes: todayStats.minutes_spent,
      today_goal_pct: Math.min(100, Math.round((todayStats.minutes_spent / Math.max(1, targetMins)) * 100)),
      current_streak: Number(profile?.current_streak || 0),
      longest_streak: Number(profile?.longest_streak || 0),
      leaderboard_percentile: cohortEval.cohort_percentile,
      cohort_total: cohortEval.cohort_total,
      cutoff_prediction: cohortEval.cutoff_prediction,
      bookmark_count: bmRes.length,
    },
    unlocked_day: unlockedDay,
    hours_done_today: hoursDoneToday,
    required_hours: requiredHours,
    due_revision_count: dueRevisionCount,
    active_learner_key: famLearnersRes?.active_learner_key || 'primary',
    family_learners: Array.isArray(famLearnersRes?.learners) ? famLearnersRes.learners : [],
    admin_alerts: alertsSummary?.alerts || [],
    admin_alerts_unread: Number(alertsSummary?.unread_count || 0),
    latest_admin_alert: alertsSummary?.latest_alert || null,
    next_lesson: lesson,
    activity_7d,
    subject_mastery: mastery,
    weakest_subject,
    recent_tests: testsRes.rows || [],
    bookmarks: bmRes,
    doubts: doubtsRes,
    scholarships,
  };
}

module.exports = {
  ensureEducationOsTables,
  getDefaultSubjectsForTrack,
  mapOnboardingSelectionsToTrack,
  ensureEduSeedForStudent,
  logStudyActivity,
  recordSubjectMastery,
  submitEduTestAndSync,
  updateStudentGoal,
  addBookmark,
  listBookmarks,
  removeBookmark,
  saveDoubtThread,
  listDoubtThreads,
  toggleSavedScholarship,
  getStudentDashboardPayload,
};
