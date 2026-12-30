const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { ensureEducationV4Tables, getIstDateIso, mapTrackToScope } = require('./educationSchemaV4');
const { getStudentDashboardPayload, logStudyActivity } = require('./educationDashboardService');
const { getDailyKnowledgeFeed } = require('./currentAffairsService');
const { getTestSeriesCatalog, getDueRevisionItems } = require('./testSeriesEngineService');
const { getPromptForTrack } = require('./mainsEvaluatorService');

async function getOrGenerateDailyMission(rawPhone, overrides = {}) {
  await ensureEducationV4Tables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return null;

  const dash = await getStudentDashboardPayload(clean10);
  const student = dash?.student || {};
  const trackKey = overrides.trackKey || student.exam_goal || student.academic_class || 'class_10';
  const board = overrides.board || student.school_board || 'TNSB';
  const scope = mapTrackToScope(trackKey);
  const todayIso = getIstDateIso(0);

  const [existingPlanRes, caRes, seriesRes, revItems] = await Promise.all([
    pool.query(
      `SELECT * FROM public.edu_spoonfeed_daily_plans
       WHERE user_phone = $1 AND plan_date = $2::date AND track_key = $3 LIMIT 1`,
      [clean10, todayIso, trackKey]
    ).catch(() => ({ rows: [] })),
    getDailyKnowledgeFeed({ trackKey, date: todayIso, scope }).catch(() => ({ items: [] })),
    getTestSeriesCatalog({ trackKey, phone: clean10 }).catch(() => ({ series: [] })),
    getDueRevisionItems(clean10).catch(() => []),
  ]);

  const topFeed = caRes.items?.[0] || null;
  const lesson = dash?.next_lesson || {};
  const topSeries = seriesRes.series?.[0] || null;
  const topTestItem = topSeries?.items?.[0] || null;
  const writingPrompt = getPromptForTrack(trackKey);
  const weakest = dash?.weakest_subject?.subject_name || lesson.subject || 'General';

  const steps = [
    {
      step_number: 1,
      key: 'feed',
      title: scope === 'upsc' || scope === 'tnpsc' ? 'Morning Knowledge Feed (Prelim Bits & Mains)' : (scope === 'primary' ? 'Morning Phonics & Word Magic' : 'Morning High-Yield Concept Digest'),
      subtitle: topFeed ? topFeed.title_en : `Daily structured brief tailored for ${trackKey.toUpperCase()}`,
      cta_label: 'Read & Mark Done →',
      target_view: 'edu_feed',
      estimated_minutes: 10,
      xp_reward: 20,
      book_ref: topFeed?.book_ref || '',
    },
    {
      step_number: 2,
      key: 'lesson',
      title: `Today's Guided Lesson · Day ${lesson.day_number || 1}`,
      subtitle: `${lesson.chapter_title || lesson.subject || 'Core Track'} — ${lesson.topic_title || '300×8 Concept Session'}`,
      cta_label: 'Study Chapter →',
      target_view: 'edu_lessons',
      estimated_minutes: 25,
      xp_reward: 40,
      book_ref: `${board} · ${lesson.course_id || trackKey}`,
    },
    {
      step_number: 3,
      key: 'practice',
      title: topTestItem ? topTestItem.title_en : `Today's Scheduled Drill (${weakest})`,
      subtitle: topTestItem ? `${topTestItem.question_count} Qs · ${topTestItem.syllabus_scope}` : `10-question diagnostic & PYQ drill focused on ${weakest}`,
      cta_label: 'Start Practice Test →',
      target_view: 'edu_mock',
      estimated_minutes: topTestItem?.duration_minutes || 15,
      xp_reward: 50,
      book_ref: topTestItem?.book_references?.[0] || '',
    },
    {
      step_number: 4,
      key: 'writing',
      title: scope === 'upsc' || scope === 'tnpsc' ? 'Daily Mains Answer Writing Check' : (scope === 'primary' ? 'Guided Workbook & Sentence Check' : 'Board / Derivation Writing Lab'),
      subtitle: writingPrompt.prompt_en.slice(0, 120) + (writingPrompt.prompt_en.length > 120 ? '...' : ''),
      cta_label: 'Write or Upload Photo →',
      target_view: 'edu_mains',
      estimated_minutes: 15,
      xp_reward: 50,
      book_ref: `${writingPrompt.paper_code} (${writingPrompt.max_marks} Marks)`,
    },
    {
      step_number: 5,
      key: 'revision',
      title: 'Nightly Mistake Replay & SM-2 Vault',
      subtitle: revItems.length > 0 ? `${revItems.length} spaced-repetition cards due today for zero forgetting.` : 'Review wrong questions, saved formulas & daily flashcards.',
      cta_label: 'Replay Flashcards →',
      target_view: 'edu_vault',
      estimated_minutes: 8,
      xp_reward: 25,
      book_ref: `${revItems.length} cards queued`,
    },
  ];

  const existing = existingPlanRes.rows[0];
  const completedKeys = Array.isArray(existing?.completed_step_keys) ? existing.completed_step_keys : [];
  const completionPct = Number(((completedKeys.length / steps.length) * 100).toFixed(1));

  await pool.query(
    `INSERT INTO public.edu_spoonfeed_daily_plans (
       user_phone, plan_date, track_key, school_board, day_number, steps_json, completed_step_keys, completion_pct
     ) VALUES ($1, $2::date, $3, $4, $5, $6::jsonb, $7::text[], $8)
     ON CONFLICT (user_phone, plan_date, track_key) DO UPDATE SET
       steps_json = EXCLUDED.steps_json,
       completion_pct = EXCLUDED.completion_pct,
       updated_at = NOW()`,
    [clean10, todayIso, trackKey, board, Number(lesson.day_number || 1), JSON.stringify(steps), completedKeys, completionPct]
  );

  return {
    plan_date: todayIso,
    track_key: trackKey,
    school_board: board,
    scope,
    completion_pct: completionPct,
    completed_step_keys: completedKeys,
    steps: steps.map((st) => ({ ...st, completed: completedKeys.includes(st.key) })),
    today_feed_preview: topFeed,
    today_writing_prompt: writingPrompt,
    revision_due_count: revItems.length,
    student,
  };
}

async function completeSpoonfeedStep({ phone, trackKey = '', stepKey } = {}) {
  await ensureEducationV4Tables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10 || !stepKey) throw new Error('phone and step_key are required');
  const mission = await getOrGenerateDailyMission(clean10, { trackKey });
  const targetTrack = mission.track_key;
  const todayIso = mission.plan_date;

  const nextKeys = Array.from(new Set([...(mission.completed_step_keys || []), String(stepKey).trim()]));
  const totalSteps = Math.max(1, (mission.steps || []).length);
  const completionPct = Number(((nextKeys.length / totalSteps) * 100).toFixed(1));

  await pool.query(
    `UPDATE public.edu_spoonfeed_daily_plans
     SET completed_step_keys = $4::text[], completion_pct = $5, updated_at = NOW()
     WHERE user_phone = $1 AND plan_date = $2::date AND track_key = $3`,
    [clean10, todayIso, targetTrack, nextKeys, completionPct]
  );

  const stepObj = (mission.steps || []).find((s) => s.key === stepKey);
  await logStudyActivity({
    phone: clean10,
    minutes: Number(stepObj?.estimated_minutes || 10),
    lessons: stepKey === 'lesson' ? 1 : 0,
    xp: Number(stepObj?.xp_reward || 20),
  }).catch(() => {});

  return getOrGenerateDailyMission(clean10, { trackKey: targetTrack });
}

module.exports = {
  getOrGenerateDailyMission,
  completeSpoonfeedStep,
};
