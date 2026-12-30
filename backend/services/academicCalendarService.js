const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { getIstDateIso } = require('./educationSchemaV4');

let _v5Promise = null;

async function ensureEducationV5Tables() {
  if (_v5Promise) return _v5Promise;
  _v5Promise = (async () => {
    const sqlPath = path.join(__dirname, '..', 'schema_education_os_v5.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    await pool.query(sql);
  })().catch((err) => {
    _v5Promise = null;
    throw err;
  });
  return _v5Promise;
}

const FESTIVAL_DAY_MAP = {
  15: { name: 'Pongal Harvest & Culture Day', name_ta: 'பொங்கல் திருநாள் சிறப்புப் பாடம்', theme: 'Sangam Agrarian Science, Soil Wisdom & Gratitude Essay', xp: 75 },
  26: { name: 'Republic Day Heritage Special', name_ta: 'குடியரசு தின சிறப்புப் பாடம்', theme: 'Indian Constitution Preamble, Article 32 & Fundamental Duties', xp: 75 },
  45: { name: 'National Science & Innovation Day', name_ta: 'தேசிய அறிவியல் தினம்', theme: 'C.V. Raman Effect & Hands-On Conceptual Discovery', xp: 75 },
  75: { name: 'Social Justice & Women Leaders Day', name_ta: 'சமூக நீதி & மகளிர் சாதனையாளர் தினம்', theme: 'Rani Velu Nachiyar, Dr. Muthulakshmi Reddy & Civic Rights', xp: 75 },
  105: { name: 'Tamil New Year (Puthandu) Special', name_ta: 'தமிழ்ப் புத்தாண்டு சிறப்புப் பாடம்', theme: 'Thirukkural Ethics, Classical Tamil Poetics & Cultural Heritage', xp: 75 },
  135: { name: 'World Environment & Forest Day', name_ta: 'சுற்றுச்சூழல் & வனப் பாதுகாப்பு தினம்', theme: 'Western Ghats Ecology, Biodiversity & Climate Conservation', xp: 75 },
  165: { name: 'National Reading & Library Day', name_ta: 'வாசிப்பு & நூலகத் திருநாள்', theme: 'Speed Comprehension, Vocabulary Spark & Note Synthesis', xp: 75 },
  195: { name: 'Mid-Year Consolidation Holiday', name_ta: 'அரையாண்டு மீள்பார்வை ஓய்வு நாள்', theme: 'Clear Backlog + Mindful Stamina Reset for Term 2', xp: 75 },
  225: { name: 'Independence Day Freedom Special', name_ta: 'சுதந்திர தின சிறப்புப் பாடம்', theme: 'Indian National Movement, Vellore Revolt & Tamil Freedom Fighters', xp: 75 },
  245: { name: "Teachers' Day Mentoring Special", name_ta: 'ஆசிரியர் தின சிறப்புப் பாடம்', theme: 'Dr. Radhakrishnan Philosophy & Critical Doubt Clarification', xp: 75 },
  275: { name: 'Gandhi Jayanthi Ethics & Non-Violence', name_ta: 'காந்தி ஜெயந்தி அறநெறிப் பாடம்', theme: 'Satyagraha Principles, Civic Cleanliness & GS Ethics Case', xp: 75 },
  295: { name: 'Deepavali Light, Optics & Safety Day', name_ta: 'தீபாவளி ஒளியியல் & பாதுகாப்புப் பாடம்', theme: 'Physics of Light Waves, Joyful Family Celebration & Rest', xp: 75 },
  325: { name: 'Constitution Day (Samvidhan Divas)', name_ta: 'அரசியலமைப்பு தினம்', theme: 'Cooperative Federalism, Finance Commission & Parliamentary Polity', xp: 75 },
  345: { name: 'Christmas & Global Harmony Holiday', name_ta: 'கிறிஸ்துமஸ் நல்லிணக்கத் திருநாள்', theme: 'Empathy, Year-End Review & Light Flashcard Recap', xp: 75 },
  365: { name: '365-Day Graduation & Grand Mastery Day', name_ta: '365-நாள் முழு ஆண்டு சாதனைத் திருநாள்', theme: 'Full-Year Diagnostic Reflection & Next Level Promotion', xp: 200 },
};

function getDayCalendarMetadata(dayNumber = 1) {
  const day = Math.max(1, Math.min(365, Math.round(Number(dayNumber) || 1)));
  const weekNumber = Math.floor((day - 1) / 7) + 1;
  const fest = FESTIVAL_DAY_MAP[day] || null;
  const isWeeklyHoliday = !fest && day % 7 === 0;

  if (fest) {
    return {
      day_number: day,
      week_number: weekNumber,
      is_holiday: true,
      holiday_type: 'festival',
      festival_name: fest.name,
      festival_name_ta: fest.name_ta,
      light_theme: fest.theme,
      required_hours_for_unlock: 1,
      min_minutes_goal: 20,
      xp_bonus: fest.xp,
    };
  }
  if (isWeeklyHoliday) {
    return {
      day_number: day,
      week_number: weekNumber,
      is_holiday: true,
      holiday_type: 'weekly_review',
      festival_name: `Week ${weekNumber} Holiday · Review & Rest`,
      festival_name_ta: `வாரம் ${weekNumber} விடுமுறை · மீள்பார்வை & ஓய்வு`,
      light_theme: 'Light Mistake Replay, Catch-Up Pending Slots & Mindful Recovery',
      required_hours_for_unlock: 1,
      min_minutes_goal: 25,
      xp_bonus: 50,
    };
  }
  return {
    day_number: day,
    week_number: weekNumber,
    is_holiday: false,
    holiday_type: 'regular',
    festival_name: null,
    festival_name_ta: null,
    light_theme: null,
    required_hours_for_unlock: 6,
    min_minutes_goal: 120,
    xp_bonus: 150,
  };
}

function resolveStorageCourseId(courseId = 'school-std-10', learnerKey = 'primary') {
  const cleanCourse = String(courseId || 'school-std-10').trim();
  const cleanKey = String(learnerKey || 'primary').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!cleanKey || cleanKey === 'primary') return cleanCourse;
  return `${cleanKey}::${cleanCourse}`;
}

async function listFamilyLearners(rawPhone) {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return { active_learner_key: 'primary', learners: [] };

  let rows = (
    await pool
      .query(
        `SELECT learner_key, learner_name, track_key, school_board, course_id, exam_term,
                COALESCE(unlocked_day, 1)::int AS unlocked_day, is_active, updated_at
         FROM public.edu_family_learners
         WHERE family_phone = $1
         ORDER BY is_active DESC, id ASC`,
        [clean10]
      )
      .catch(() => ({ rows: [] }))
  ).rows;

  if (!rows || rows.length === 0) {
    const prof = (
      await pool
        .query(
          `SELECT COALESCE(full_name, 'Main Learner') AS full_name,
                  COALESCE(academic_class, 'class_10') AS academic_class,
                  COALESCE(school_board, 'TNSB') AS school_board,
                  COALESCE(active_course_id, 'tnsb-ta-10') AS active_course_id,
                  COALESCE(unlocked_day, 1)::int AS unlocked_day
           FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`,
          [clean10]
        )
        .catch(() => ({ rows: [] }))
    ).rows[0];
    const seedTrack = String(prof?.academic_class || 'class_10');
    const seedBoard = String(prof?.school_board || 'TNSB');
    const seedCourse = String(prof?.active_course_id || 'tnsb-ta-10');
    const seedName = String(prof?.full_name || 'Main Learner');
    const seedDay = Math.max(1, Number(prof?.unlocked_day || 1));

    await pool
      .query(
        `INSERT INTO public.edu_family_learners (
           family_phone, learner_key, learner_name, track_key, school_board, course_id, exam_term, unlocked_day, is_active
         ) VALUES ($1, 'primary', $2, $3, $4, $5, 'annual', $6, TRUE)
         ON CONFLICT (family_phone, learner_key) DO NOTHING`,
        [clean10, seedName, seedTrack, seedBoard, seedCourse, seedDay]
      )
      .catch(() => {});

    rows = [
      {
        learner_key: 'primary',
        learner_name: seedName,
        track_key: seedTrack,
        school_board: seedBoard,
        course_id: seedCourse,
        exam_term: 'annual',
        unlocked_day: seedDay,
        is_active: true,
      },
    ];
  }

  const active = rows.find((r) => r.is_active) || rows[0];
  return {
    active_learner_key: active?.learner_key || 'primary',
    learners: rows,
  };
}

async function upsertFamilyLearner({
  phone,
  learnerKey = '',
  learnerName = 'Family Learner',
  trackKey = 'class_10',
  schoolBoard = 'TNSB',
  examTerm = 'annual',
  setActive = true,
} = {}) {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit family phone required');

  const { resolveExamTrack } = require('./waExamCoachingService');
  const resolved = resolveExamTrack(trackKey, schoolBoard);
  const safeName = String(learnerName || resolved.label || 'Learner').trim().slice(0, 80);
  const rawSlug = String(learnerKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  const slugName = safeName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 12) || 'learner';
  const finalKey = rawSlug || `child_${slugName}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const cleanTerm = String(examTerm || 'annual').trim().slice(0, 32);

  // Ensure primary exists first
  await listFamilyLearners(clean10);

  if (setActive) {
    await pool
      .query(`UPDATE public.edu_family_learners SET is_active = FALSE WHERE family_phone = $1`, [clean10])
      .catch(() => {});
  }

  await pool.query(
    `INSERT INTO public.edu_family_learners (
       family_phone, learner_key, learner_name, track_key, school_board, course_id, exam_term, unlocked_day, is_active, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, NOW())
     ON CONFLICT (family_phone, learner_key) DO UPDATE SET
       learner_name = EXCLUDED.learner_name,
       track_key = EXCLUDED.track_key,
       school_board = EXCLUDED.school_board,
       course_id = EXCLUDED.course_id,
       exam_term = EXCLUDED.exam_term,
       is_active = EXCLUDED.is_active,
       updated_at = NOW()`,
    [clean10, finalKey, safeName, resolved.key, resolved.school_board, resolved.resolved_course_id, cleanTerm, Boolean(setActive)]
  );

  if (setActive) {
    await pool
      .query(
        `INSERT INTO public.tuto_student_profiles (user_phone, full_name, academic_class, school_board, active_course_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_phone) DO UPDATE SET
           academic_class = EXCLUDED.academic_class,
           school_board = EXCLUDED.school_board,
           active_course_id = EXCLUDED.active_course_id,
           updated_at = NOW()`,
        [clean10, safeName, resolved.key, resolved.school_board, resolved.resolved_course_id]
      )
      .catch(() => {});
  }

  return listFamilyLearners(clean10);
}

async function switchActiveFamilyLearner(rawPhone, learnerKey = 'primary') {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) throw new Error('Valid 10-digit family phone required');
  const safeKey = String(learnerKey || 'primary').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'primary';

  const fam = await listFamilyLearners(clean10);
  const found = (fam.learners || []).find((l) => l.learner_key === safeKey) || fam.learners[0];
  if (!found) return fam;

  await pool.query(`UPDATE public.edu_family_learners SET is_active = (learner_key = $2), updated_at = NOW() WHERE family_phone = $1`, [clean10, found.learner_key]);
  await pool
    .query(
      `UPDATE public.tuto_student_profiles
       SET academic_class = $2, school_board = $3, active_course_id = $4,
           unlocked_day = $5, updated_at = NOW()
       WHERE user_phone = $1`,
      [clean10, found.track_key, found.school_board, found.course_id, Number(found.unlocked_day || 1)]
    )
    .catch(() => {});

  return listFamilyLearners(clean10);
}

async function deleteFamilyLearner(rawPhone, learnerKey) {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) throw new Error('Valid 10-digit family phone required');
  const safeKey = String(learnerKey || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!safeKey || safeKey === 'primary') {
    throw new Error('Primary learner profile cannot be deleted');
  }
  await pool.query(`DELETE FROM public.edu_family_learners WHERE family_phone = $1 AND learner_key = $2`, [clean10, safeKey]);
  return switchActiveFamilyLearner(clean10, 'primary');
}

async function getUnlockedDayAndProgress(rawPhone, courseId = 'school-std-10', learnerKey = 'primary', trackKey = '') {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) {
    return {
      unlocked_day: 1,
      completed_days: [],
      hours_by_day: {},
    };
  }
  const storageCourseId = resolveStorageCourseId(courseId, learnerKey);

  const [profRes, daysRes, sessRes, famRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(unlocked_day, 1)::int AS unlocked_day, COALESCE(active_course_id, '') AS active_course_id, COALESCE(academic_class, '') AS academic_class FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT day_number FROM public.tuto_student_day_progress
       WHERE (user_phone = $1 OR user_id = $1) AND course_id = $2 AND is_day_completed = TRUE
       ORDER BY day_number ASC`,
      [clean10, storageCourseId]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT day_number, COUNT(*)::int AS cnt
       FROM public.tuto_session_progress
       WHERE user_phone = $1 AND course_id = $2
       GROUP BY day_number`,
      [clean10, storageCourseId]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT COALESCE(unlocked_day, 1)::int AS unlocked_day, course_id, COALESCE(track_key, '') AS track_key
       FROM public.edu_family_learners
       WHERE family_phone = $1 AND learner_key = $2 LIMIT 1`,
      [clean10, String(learnerKey || 'primary').toLowerCase()]
    ).catch(() => ({ rows: [] })),
  ]);

  const completedSet = new Set((daysRes.rows || []).map((r) => Number(r.day_number)));
  const hoursByDay = {};
  (sessRes.rows || []).forEach((r) => {
    hoursByDay[Number(r.day_number)] = Number(r.cnt || 0);
  });

  // Compute sequential contiguous unlock strictly per learner/course
  let seqUnlock = 1;
  while (completedSet.has(seqUnlock) && seqUnlock < 365) {
    seqUnlock += 1;
  }
  const cleanTk = String(trackKey || '').trim().toLowerCase();
  const famRow = famRes.rows[0];
  const famMatchesCourse = famRow && (
    !famRow.course_id ||
    famRow.course_id === courseId ||
    (cleanTk && String(famRow.track_key || '').toLowerCase() === cleanTk)
  );
  const famUnlocked = famMatchesCourse
    ? Number(famRow.unlocked_day || 1)
    : 1;
  const pRow = profRes.rows[0];
  const profMatchesCourse = pRow && (
    !pRow.active_course_id ||
    pRow.active_course_id === courseId ||
    (cleanTk && String(pRow.academic_class || '').toLowerCase() === cleanTk)
  );
  const profUnlocked = profMatchesCourse && (!learnerKey || learnerKey === 'primary')
    ? Number(pRow.unlocked_day || 1)
    : 1;
  const unlockedDay = Math.max(1, Math.min(365, Math.max(seqUnlock, famUnlocked, profUnlocked)));

  return {
    unlocked_day: unlockedDay,
    completed_days: Array.from(completedSet).sort((a, b) => a - b),
    hours_by_day: hoursByDay,
    storage_course_id: storageCourseId,
  };
}

async function completeDayAndUnlockNext({ phone, courseId = 'school-std-10', dayNumber = 1, completedHoursCount = 0, learnerKey = 'primary', fullDayPass = false } = {}) {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) return null;

  const storageCourseId = resolveStorageCourseId(courseId, learnerKey);
  const day = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const meta = getDayCalendarMetadata(day);
  const required = meta.required_hours_for_unlock;

  // Check completed hours if caller didn't pass explicit count
  let hrsCount = Number(completedHoursCount || 0);
  if (hrsCount <= 0) {
    const cntRes = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM public.tuto_session_progress WHERE user_phone = $1 AND course_id = $2 AND day_number = $3`,
      [clean10, storageCourseId, day]
    ).catch(() => ({ rows: [{ cnt: 0 }] }));
    hrsCount = Number(cntRes.rows[0]?.cnt || 0);
  }

  // Passing Full-Day TestO Grand Assessment (Hour 8) or explicit completion unlocks next day immediately (capacity-based: zero 1-day calendar limit!)
  const shouldCompleteDay = Boolean(fullDayPass) || hrsCount >= required;
  if (!shouldCompleteDay) {
    return {
      day_number: day,
      day_completed: false,
      unlocked_next: false,
      completed_hours: hrsCount,
      required_hours: required,
    };
  }
  const effectiveHours = Math.max(hrsCount, fullDayPass ? required : hrsCount);

  const nextUnlocked = Math.min(365, day + 1);
  await Promise.all([
    pool.query(
      `INSERT INTO public.tuto_student_day_progress (
         user_id, user_phone, course_id, day_number, completed_steps,
         test_score, is_day_completed, earned_xp, status, completed_at, updated_at
       ) VALUES ($1, $1, $2, $3, '{"hours_completed":true}'::jsonb, 100, TRUE, $4, 'completed', NOW(), NOW())
       ON CONFLICT (user_id, course_id, day_number) DO UPDATE SET
         is_day_completed = TRUE,
         earned_xp = GREATEST(tuto_student_day_progress.earned_xp, $4),
         status = 'completed',
         completed_at = COALESCE(tuto_student_day_progress.completed_at, NOW()),
         updated_at = NOW()`,
      [clean10, storageCourseId, day, meta.xp_bonus]
    ).catch(() => {}),
    pool.query(
      `UPDATE public.edu_family_learners
       SET unlocked_day = CASE WHEN course_id = $3 THEN GREATEST(COALESCE(unlocked_day, 1), $4) ELSE GREATEST(1, $4) END,
           course_id = $3,
           updated_at = NOW()
       WHERE family_phone = $1 AND learner_key = $2`,
      [clean10, String(learnerKey || 'primary').toLowerCase(), courseId, nextUnlocked]
    ).catch(() => {}),
    ...(!learnerKey || learnerKey === 'primary'
      ? [
          pool.query(
            `UPDATE public.tuto_student_profiles
             SET unlocked_day = GREATEST(COALESCE(unlocked_day, 1), $2),
                 updated_at = NOW()
             WHERE user_phone = $1`,
            [clean10, nextUnlocked]
          ).catch(() => {}),
        ]
      : []),
  ]);

  return {
    day_number: day,
    day_completed: true,
    unlocked_next: day < 365,
    unlocked_day: nextUnlocked,
    completed_hours: effectiveHours,
    required_hours: required,
    same_day_capacity_unlock: true,
    holiday_type: meta.holiday_type,
    festival_name: meta.festival_name,
  };
}

async function get365YearCalendarOverview({ phone = '', courseId = 'school-std-10', startDay = 1, count = 60, learnerKey = 'primary' } = {}) {
  const cleanStart = Math.max(1, Math.min(365, Number(startDay) || 1));
  const cleanCount = Math.max(7, Math.min(365, Number(count) || 60));
  const endDay = Math.min(365, cleanStart + cleanCount - 1);

  const prog = await getUnlockedDayAndProgress(phone, courseId, learnerKey);
  const completedSet = new Set(prog.completed_days || []);
  const days = [];
  for (let d = cleanStart; d <= endDay; d++) {
    const meta = getDayCalendarMetadata(d);
    days.push({
      ...meta,
      hours_done: prog.hours_by_day[d] || 0,
      completed: completedSet.has(d),
      locked: d > prog.unlocked_day && !completedSet.has(d),
      is_active: d === prog.unlocked_day,
    });
  }

  return {
    course_id: courseId,
    total_days: 365,
    unlocked_day: prog.unlocked_day,
    completed_days_count: prog.completed_days.length,
    completed_days: prog.completed_days,
    festivals: Object.entries(FESTIVAL_DAY_MAP).map(([d, f]) => ({ day_number: Number(d), ...f })),
    days,
  };
}

async function updateTelegramAlertSettings({
  phone,
  tg_alerts_enabled,
  tg_hourly_alerts,
  tg_daily_alerts,
  tg_alert_start_hour,
  tg_alert_end_hour,
  pause_today = false,
} = {}) {
  await ensureEducationV5Tables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit student phone required');

  const todayIso = getIstDateIso(0);
  await pool.query(
    `UPDATE public.tuto_student_profiles
     SET tg_alerts_enabled = COALESCE($2, tg_alerts_enabled),
         tg_hourly_alerts = COALESCE($3, tg_hourly_alerts),
         tg_daily_alerts = COALESCE($4, tg_daily_alerts),
         tg_alert_start_hour = COALESCE($5, tg_alert_start_hour),
         tg_alert_end_hour = COALESCE($6, tg_alert_end_hour),
         tg_paused_date = CASE WHEN $7::boolean THEN $8::date ELSE NULL END,
         updated_at = NOW()
     WHERE user_phone = $1`,
    [
      clean10,
      typeof tg_alerts_enabled === 'boolean' ? tg_alerts_enabled : null,
      typeof tg_hourly_alerts === 'boolean' ? tg_hourly_alerts : null,
      typeof tg_daily_alerts === 'boolean' ? tg_daily_alerts : null,
      Number.isInteger(Number(tg_alert_start_hour)) ? Number(tg_alert_start_hour) : null,
      Number.isInteger(Number(tg_alert_end_hour)) ? Number(tg_alert_end_hour) : null,
      Boolean(pause_today),
      todayIso,
    ]
  );

  const r = await pool.query(
    `SELECT p.telegram_chat_id, p.telegram_username, sp.tg_alerts_enabled, sp.tg_hourly_alerts,
            sp.tg_daily_alerts, sp.tg_alert_start_hour, sp.tg_alert_end_hour, sp.tg_paused_date
     FROM public.tuto_student_profiles sp
     LEFT JOIN profiles p ON REGEXP_REPLACE(COALESCE(p.phone,''), '\\D', '', 'g') LIKE '%' || sp.user_phone
     WHERE sp.user_phone = $1 LIMIT 1`,
    [clean10]
  ).catch(() => ({ rows: [] }));

  return r.rows[0] || { user_phone: clean10 };
}

module.exports = {
  FESTIVAL_DAY_MAP,
  ensureEducationV5Tables,
  resolveStorageCourseId,
  listFamilyLearners,
  upsertFamilyLearner,
  switchActiveFamilyLearner,
  deleteFamilyLearner,
  getDayCalendarMetadata,
  getUnlockedDayAndProgress,
  completeDayAndUnlockNext,
  get365YearCalendarOverview,
  updateTelegramAlertSettings,
};
