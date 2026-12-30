const express = require('express');
const router = express.Router();
const {
  getStudentDashboardPayload,
  updateStudentGoal,
  logStudyActivity,
  submitEduTestAndSync,
  addBookmark,
  listBookmarks,
  removeBookmark,
  saveDoubtThread,
  listDoubtThreads,
  toggleSavedScholarship,
} = require('../services/educationDashboardService');
const { getOrGenerateDailyMission, completeSpoonfeedStep } = require('../services/spoonfeedService');
const { getDailyKnowledgeFeed } = require('../services/currentAffairsService');
const {
  getTestSeriesCatalog,
  getPyqQuestions,
  submitDetailedCbtTest,
  getPsychometricAnalytics,
  getDueRevisionItems,
  submitRevisionReview,
} = require('../services/testSeriesEngineService');
const { evaluateDescriptiveSubmission, listDescriptiveSubmissions } = require('../services/mainsEvaluatorService');

router.get('/dashboard', async (req, res) => {
  try {
    const data = await getStudentDashboardPayload(req.query.phone || '');
    if (!data) return res.status(400).json({ status: 'error', error: 'Valid 10-digit student phone required' });
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/goal', async (req, res) => {
  try {
    const b = req.body || {};
    const data = await updateStudentGoal({
      phone: b.phone,
      examGoal: b.exam_goal || b.track || b.academic_class,
      schoolBoard: b.school_board || b.board,
      dailyTargetMinutes: b.daily_target_minutes,
    });
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/activity', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await logStudyActivity({
      phone: b.phone,
      minutes: b.minutes ?? 10,
      lessons: b.lessons ?? 0,
      tests: b.tests ?? 0,
      doubts: b.doubts ?? 0,
      xp: b.xp ?? 20,
    });
    if (!out) return res.status(400).json({ status: 'error', error: 'Valid 10-digit phone required' });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/test/submit', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await submitEduTestAndSync({
      phone: b.phone || b.user_phone,
      userName: b.user_name,
      testTitle: b.test_title || 'TestO CBT Practice',
      trackKey: b.track || b.track_key || b.exam_goal,
      subject: b.subject || 'General',
      totalQuestions: b.total_questions,
      correctCount: b.correct_count,
      wrongCount: b.wrong_count,
      skippedCount: b.skipped_count,
      score: b.score,
      accuracyPercentage: b.accuracy_percentage,
      timeSpentSeconds: b.time_spent_seconds,
      answersSummary: b.answers_summary,
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/bookmarks', async (req, res) => {
  try {
    const bookmarks = await listBookmarks(req.query.phone || '', req.query.item_type || '');
    res.json({ status: 'success', bookmarks });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/bookmarks', async (req, res) => {
  try {
    const b = req.body || {};
    const bookmark = await addBookmark({
      phone: b.phone,
      itemType: b.item_type || 'question',
      itemRefId: b.item_ref_id,
      subject: b.subject || 'General',
      title: b.title,
      contentJson: b.content_json || b.content || {},
    });
    res.status(201).json({ status: 'success', bookmark });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.delete('/bookmarks/:id', async (req, res) => {
  try {
    const phone = req.query.phone || req.body?.phone || '';
    const out = await removeBookmark(phone, req.params.id);
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/doubts', async (req, res) => {
  try {
    const doubts = await listDoubtThreads(req.query.phone || '');
    res.json({ status: 'success', doubts });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/doubts', async (req, res) => {
  try {
    const b = req.body || {};
    const doubt = await saveDoubtThread({
      phone: b.phone,
      trackKey: b.track_key || 'class_10',
      subject: b.subject || 'General',
      questionText: b.question_text,
      hasImage: b.has_image,
      aiAnswer: b.ai_answer,
      provider: b.provider || 'ai',
    });
    if (!doubt) return res.status(400).json({ status: 'error', error: 'phone, question_text and ai_answer required' });
    res.status(201).json({ status: 'success', doubt });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/scholarships/toggle', async (req, res) => {
  try {
    const b = req.body || {};
    const item = await toggleSavedScholarship({
      phone: b.phone,
      scholarshipCode: b.scholarship_code,
      status: b.status || 'saved',
    });
    res.json({ status: 'success', item });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// ── Education OS v4: Daily Spoon-Feed, Current Affairs, Calendar Series, Psychometrics, Mains & SM-2 ──

router.get('/spoonfeed/today', async (req, res) => {
  try {
    const mission = await getOrGenerateDailyMission(req.query.phone || '', {
      trackKey: req.query.track || undefined,
      board: req.query.board || undefined,
    });
    if (!mission) return res.status(400).json({ status: 'error', error: 'Valid 10-digit learner phone required' });
    res.json({ status: 'success', mission });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/spoonfeed/complete', async (req, res) => {
  try {
    const b = req.body || {};
    const mission = await completeSpoonfeedStep({
      phone: b.phone,
      trackKey: b.track || b.track_key || '',
      stepKey: b.step_key,
    });
    res.json({ status: 'success', mission });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/current-affairs', async (req, res) => {
  try {
    const feed = await getDailyKnowledgeFeed({
      trackKey: req.query.track || 'class_10',
      date: req.query.date || '',
      scope: req.query.scope || '',
    });
    res.json({ status: 'success', ...feed });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/test-series', async (req, res) => {
  try {
    const out = await getTestSeriesCatalog({
      trackKey: req.query.track || '',
      phone: req.query.phone || '',
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/pyq', async (req, res) => {
  try {
    const out = await getPyqQuestions({
      exam: req.query.exam || '',
      year: req.query.year || '',
      subject: req.query.subject || '',
      trackKey: req.query.track || 'class_10',
      board: req.query.board || 'TNSB',
      count: req.query.count || 10,
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/test/submit-detailed', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await submitDetailedCbtTest({
      phone: b.phone || b.user_phone,
      userName: b.user_name,
      testTitle: b.test_title || 'AISOLOGY Structured CBT',
      trackKey: b.track || b.track_key || 'class_10',
      subject: b.subject || 'General',
      positiveMark: b.positive_mark,
      negativeMark: b.negative_mark,
      answers: b.answers || [],
    });
    if (b.complete_step && (b.phone || b.user_phone)) {
      await completeSpoonfeedStep({
        phone: b.phone || b.user_phone,
        trackKey: b.track || b.track_key || '',
        stepKey: 'practice',
      }).catch(() => {});
    }
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/analytics/psychometric', async (req, res) => {
  try {
    const stats = await getPsychometricAnalytics(req.query.phone || '');
    if (!stats) return res.status(400).json({ status: 'error', error: 'Valid 10-digit phone required' });
    res.json({ status: 'success', ...stats });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/mains/evaluate', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await evaluateDescriptiveSubmission({
      phone: b.phone,
      trackKey: b.track || b.track_key || 'class_10',
      paperCode: b.paper_code || '',
      questionText: b.question_text || '',
      maxMarks: b.max_marks,
      answerText: b.answer_text || '',
      imageBase64: b.image_base64 || '',
      imageMimeType: b.image_mime_type || 'image/jpeg',
      userGeminiKey: b.gemini_api_key || '',
      evaluationMode: b.evaluation_mode || 'descriptive',
      answerKey: b.answer_key || '',
    });
    if (b.phone) {
      await completeSpoonfeedStep({
        phone: b.phone,
        trackKey: b.track || b.track_key || '',
        stepKey: 'writing',
      }).catch(() => {});
    }
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/mains/history', async (req, res) => {
  try {
    const submissions = await listDescriptiveSubmissions(req.query.phone || '');
    res.json({ status: 'success', submissions });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/revision/due', async (req, res) => {
  try {
    const items = await getDueRevisionItems(req.query.phone || '');
    res.json({ status: 'success', items });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/revision/review', async (req, res) => {
  try {
    const b = req.body || {};
    const item = await submitRevisionReview({
      phone: b.phone,
      revisionId: b.revision_id || b.id,
      quality: b.quality || 'good',
    });
    res.json({ status: 'success', item });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// ── Education OS v5: 365-Day Academic Calendar, Sequential Day Unlock & Class-Wise Telegram Alerts ──

router.get('/year-calendar', async (req, res) => {
  try {
    const {
      FESTIVAL_DAY_MAP,
      get365YearCalendarOverview,
    } = require('../services/academicCalendarService');
    const { resolveExamTrack } = require('../services/waExamCoachingService');
    const track = resolveExamTrack(req.query.track || 'class_10', req.query.board || 'TNSB');
    const courseId = String(req.query.course_id || track.resolved_course_id || 'school-std-10').trim();
    const overview = await get365YearCalendarOverview({
      phone: req.query.phone || '',
      courseId,
      startDay: req.query.start || 1,
      count: req.query.count || 60,
      learnerKey: req.query.learner_key || 'primary',
    });
    res.json({
      status: 'success',
      track,
      festival_days: Object.entries(FESTIVAL_DAY_MAP).map(([day, info]) => ({
        day_number: Number(day),
        ...info,
      })),
      ...overview,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/day/unlock-next', async (req, res) => {
  try {
    const b = req.body || {};
    const { completeDayAndUnlockNext } = require('../services/academicCalendarService');
    const { resolveExamTrack } = require('../services/waExamCoachingService');
    const track = resolveExamTrack(b.track || b.track_key || 'class_10', b.board || 'TNSB');
    const courseId = String(b.course_id || track.resolved_course_id || 'school-std-10').trim();
    const dayNum = Math.max(1, Math.min(365, Number(b.day_number || 1)));
    const forcedCount = b.force_instructor_skip ? 8 : Number(b.completed_hours_count || 0);
    const out = await completeDayAndUnlockNext({
      phone: b.phone || b.user_phone,
      courseId,
      dayNumber: dayNum,
      completedHoursCount: forcedCount,
      learnerKey: b.learner_key || 'primary',
    });
    if (!out) return res.status(400).json({ status: 'error', error: 'Valid 10-digit student phone is required' });
    res.json({ status: 'success', ...out, course_id: courseId });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// ── Education OS v6: Adaptive TutO Syllabus Template & Multi-Learner Family Profiles ──

router.get('/family-learners', async (req, res) => {
  try {
    const { listFamilyLearners } = require('../services/academicCalendarService');
    const data = await listFamilyLearners(req.query.phone || '');
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/family-learners', async (req, res) => {
  try {
    const b = req.body || {};
    const { upsertFamilyLearner } = require('../services/academicCalendarService');
    const data = await upsertFamilyLearner({
      phone: b.phone || b.user_phone,
      learnerKey: b.learner_key || '',
      learnerName: b.learner_name || b.name || 'Learner',
      trackKey: b.track_key || b.track || 'class_10',
      schoolBoard: b.school_board || b.board || 'TNSB',
      examTerm: b.exam_term || b.term || 'annual',
      setActive: b.set_active !== false,
    });
    res.status(201).json({ status: 'success', ...data });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/family-learners/switch', async (req, res) => {
  try {
    const b = req.body || {};
    const { switchActiveFamilyLearner } = require('../services/academicCalendarService');
    const data = await switchActiveFamilyLearner(b.phone || b.user_phone, b.learner_key || 'primary');
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.delete('/family-learners/:learnerKey', async (req, res) => {
  try {
    const { deleteFamilyLearner } = require('../services/academicCalendarService');
    const data = await deleteFamilyLearner(req.query.phone || req.body?.phone || '', req.params.learnerKey);
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/tuto/template', async (req, res) => {
  try {
    const { buildAdaptiveTutOTemplate, getAllTracksGroupedForPicker } = require('../services/tutoTemplateService');
    const { listFamilyLearners, get365YearCalendarOverview } = require('../services/academicCalendarService');
    const { get300x8DaySchedule, ensureAdhocCoursesLoaded } = require('../services/waExamCoachingService');
    const { listCourseResources } = require('../services/testoCbtService');

    await ensureAdhocCoursesLoaded().catch(() => {});

    const phone = String(req.query.phone || '').trim();
    const fam = phone ? await listFamilyLearners(phone).catch(() => ({ active_learner_key: 'primary', learners: [] })) : { active_learner_key: 'primary', learners: [] };
    const requestedLearnerKey = String(req.query.learner_key || fam.active_learner_key || 'primary').trim();
    const activeLearner = (fam.learners || []).find((l) => l.learner_key === requestedLearnerKey) || fam.learners[0] || null;

    const effTrack = String(req.query.track || activeLearner?.track_key || 'class_10');
    const effBoard = String(req.query.board || activeLearner?.school_board || 'TNSB');
    const effTerm = String(req.query.term || activeLearner?.exam_term || '');
    const effDay = Math.max(1, Math.min(365, Number(req.query.day || 1)));

    const template = buildAdaptiveTutOTemplate({
      trackInput: effTrack,
      board: effBoard,
      term: effTerm,
      dayNumber: effDay,
    });
    const startWindow = Math.max(1, Math.min(336, Number(req.query.cal_start || (Math.floor((effDay - 1) / 30) * 30 + 1))));
    const [schedule, yearOverview, courseResources] = await Promise.all([
      get300x8DaySchedule({
        phone,
        trackInput: template.track_key,
        board: template.school_board,
        dayNumber: effDay,
        learnerKey: requestedLearnerKey,
      }),
      get365YearCalendarOverview({
        phone,
        courseId: template.course_id,
        startDay: startWindow,
        count: 30,
        learnerKey: requestedLearnerKey,
      }),
      listCourseResources({
        trackInput: template.track_key,
        board: template.school_board,
        targetApp: 'tuto',
        includeUnpublished: false,
        limit: 20,
      }).catch(() => []),
    ]);

    res.json({
      status: 'success',
      template,
      catalog_groups: getAllTracksGroupedForPicker(),
      family_learners: fam.learners || [],
      active_learner_key: requestedLearnerKey,
      schedule,
      year_overview: yearOverview,
      course_resources: courseResources,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/telegram-alerts', async (req, res) => {
  try {
    const { pool } = require('../db');
    const { normalizePhone } = require('../services/geo');
    const { ensureEducationV5Tables } = require('../services/academicCalendarService');
    await ensureEducationV5Tables();
    const { clean10 } = normalizePhone(req.query.phone || '');
    if (!clean10) return res.status(400).json({ status: 'error', error: 'Valid 10-digit student phone required' });

    const variants = [clean10, `91${clean10}`, `+91${clean10}`];
    const [profRes, studRes, logRes] = await Promise.all([
      pool.query(
        `SELECT telegram_chat_id, telegram_username FROM public.profiles
         WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])
         ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
        [variants]
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT academic_class, school_board, COALESCE(unlocked_day, 1)::int AS unlocked_day,
                COALESCE(tg_alerts_enabled, TRUE) AS tg_alerts_enabled,
                COALESCE(tg_hourly_alerts, TRUE) AS tg_hourly_alerts,
                COALESCE(tg_daily_alerts, TRUE) AS tg_daily_alerts,
                COALESCE(tg_alert_start_hour, 7)::int AS tg_alert_start_hour,
                COALESCE(tg_alert_end_hour, 21)::int AS tg_alert_end_hour,
                tg_paused_date::text AS tg_paused_date
         FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`,
        [clean10]
      ).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT alert_date::text, alert_kind, track_key, day_number, hour_slot, delivery_status, created_at
         FROM public.edu_telegram_alert_logs
         WHERE user_phone = $1 ORDER BY created_at DESC LIMIT 10`,
        [clean10]
      ).catch(() => ({ rows: [] })),
    ]);

    const pRow = profRes.rows[0] || {};
    const sRow = studRes.rows[0] || {};
    res.json({
      status: 'success',
      phone: clean10,
      telegram_linked: Boolean(pRow.telegram_chat_id),
      telegram_username: pRow.telegram_username || null,
      connect_url: `https://t.me/Aishleetech_bot?start=link_${clean10}`,
      settings: {
        tg_alerts_enabled: sRow.tg_alerts_enabled !== false,
        tg_hourly_alerts: sRow.tg_hourly_alerts !== false,
        tg_daily_alerts: sRow.tg_daily_alerts !== false,
        tg_alert_start_hour: Number(sRow.tg_alert_start_hour || 7),
        tg_alert_end_hour: Number(sRow.tg_alert_end_hour || 21),
        tg_paused_date: sRow.tg_paused_date || null,
        unlocked_day: Number(sRow.unlocked_day || 1),
        academic_class: sRow.academic_class || 'class_10',
      },
      recent_logs: logRes.rows,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/telegram-alerts', async (req, res) => {
  try {
    const b = req.body || {};
    const { updateTelegramAlertSettings } = require('../services/academicCalendarService');
    const {
      runClassWiseTelegramStudyAlertsTick,
      sendTestTelegramStudyAlert,
    } = require('../services/telegramStudyAlertEngine');

    if (b.run_tick === true) {
      const tickOut = await runClassWiseTelegramStudyAlertsTick({
        forceHour: b.force_hour !== undefined ? Number(b.force_hour) : null,
        forceDailySummary: Boolean(b.force_daily_summary),
        dryRun: b.dry_run !== false,
        targetPhone: b.phone || '',
      });
      return res.json({ status: 'success', tick: tickOut });
    }

    if (b.test === true) {
      const testOut = await sendTestTelegramStudyAlert(b.phone || b.user_phone);
      return res.json({ status: 'success', test: testOut });
    }

    const updated = await updateTelegramAlertSettings({
      phone: b.phone || b.user_phone,
      tg_alerts_enabled: b.tg_alerts_enabled,
      tg_hourly_alerts: b.tg_hourly_alerts,
      tg_daily_alerts: b.tg_daily_alerts,
      tg_alert_start_hour: b.tg_alert_start_hour,
      tg_alert_end_hour: b.tg_alert_end_hour,
      pause_today: Boolean(b.pause_today),
    });
    res.json({ status: 'success', settings: updated });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/tuto/hour-content', async (req, res) => {
  try {
    const track = String(req.query.track || 'class_10');
    const board = String(req.query.board || 'TNSB');
    const day = Math.max(1, Math.min(365, Number(req.query.day || 1)));
    const hour = Math.max(1, Math.min(8, Number(req.query.hour || 1)));
    const { buildMergedHourlySlots } = require('../services/tutoHourlyPlanService');
    const merged = await buildMergedHourlySlots({ trackInput: track, board, dayNumber: day });
    const slot = merged.slots[hour - 1] || null;
    if (!slot) return res.status(404).json({ status: 'error', error: 'Hour slot not found' });
    res.json({
      status: 'success',
      track_key: merged.track?.key,
      track_label: merged.track?.label,
      board: merged.board,
      day_number: merged.day_number,
      hour_number: hour,
      is_custom: merged.is_custom,
      slot,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/alerts', async (req, res) => {
  try {
    const { listActiveAdminAlerts } = require('../services/adminAlertService');
    const data = await listActiveAdminAlerts({
      phone: req.query.phone || '',
      track: req.query.track || 'ALL',
      moduleName: req.query.module || 'all',
      limit: req.query.limit || 20,
    });
    res.json({ status: 'success', success: true, ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/alerts/read', async (req, res) => {
  try {
    const { markAdminAlertsRead } = require('../services/adminAlertService');
    const b = req.body || {};
    const out = await markAdminAlertsRead({
      phone: b.phone || '',
      alertId: b.alertId || b.alert_id || null,
      markAll: Boolean(b.markAll ?? b.mark_all),
    });
    res.json({ status: 'success', success: true, ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/alerts/send', async (req, res) => {
  try {
    const { sendAdminBroadcastAlert } = require('../services/adminAlertService');
    const b = req.body || {};
    const out = await sendAdminBroadcastAlert({
      title: b.title || '',
      message: b.message || b.text || '',
      priority: b.priority || 'important',
      targetTrack: b.targetTrack || b.target_track || 'ALL',
      targetModule: b.targetModule || b.target_module || 'all',
      actionUrl: b.actionUrl || b.action_url || '',
      sendTelegram: b.sendTelegram !== false && b.send_telegram !== false,
      sentBy: b.sentBy || b.updatedBy || 'admin',
      expiresHours: b.expiresHours || b.expires_hours || 168,
    });
    res.json({ status: 'success', success: true, ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.delete('/admin/alerts/:id', async (req, res) => {
  try {
    const { deactivateAdminAlert } = require('../services/adminAlertService');
    const out = await deactivateAdminAlert(req.params.id);
    res.json({ status: 'success', success: true, ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/parent-report', async (req, res) => {
  try {
    const { buildWeeklyParentReport } = require('../services/parentReportService');
    const report = await buildWeeklyParentReport(req.query.phone || '');
    if (!report) return res.status(400).json({ status: 'error', error: 'Valid 10-digit student phone required' });
    return res.json({ status: 'success', report });
  } catch (err) {
    return res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/parent-report/send-telegram', async (req, res) => {
  try {
    const { sendWeeklyParentTelegramReport } = require('../services/parentReportService');
    const out = await sendWeeklyParentTelegramReport(req.body?.phone || req.query.phone || '', {
      force: req.body?.force !== false,
    });
    return res.status(out.ok ? 200 : 400).json({ status: out.ok ? 'success' : 'error', ...out });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

// ─── Admin CRM User & Role Management Endpoints ───
router.get('/admin/users', async (req, res) => {
  try {
    const { resolveAdminCaller, getAdminCrmDirectory } = require('../services/adminUserCrmService');
    const caller = await resolveAdminCaller(req);
    if (!caller.ok) return res.status(403).json({ status: 'error', error: caller.error });
    const data = await getAdminCrmDirectory({
      adminPhone: caller.phone,
      search: req.query.search || req.query.q || '',
      roleFilter: req.query.role || 'all',
      trackFilter: req.query.track || '',
      limit: req.query.limit || 80,
      offset: req.query.offset || 0,
    });
    return res.json({ status: 'success', ...data });
  } catch (err) {
    return res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/users/role', async (req, res) => {
  try {
    const { resolveAdminCaller, updateAdminCrmUserRole } = require('../services/adminUserCrmService');
    const caller = await resolveAdminCaller(req);
    if (!caller.ok) return res.status(403).json({ status: 'error', error: caller.error });
    const b = req.body || {};
    const out = await updateAdminCrmUserRole({
      adminPhone: caller.phone,
      targetPhone: b.target_phone || b.phone || b.targetPhone,
      appRole: b.app_role || b.role || '',
      staffRole: b.staff_role || '',
      pincode: b.pincode || 'ALL',
      staffSector: b.staff_sector || 'all',
      displayName: b.display_name || '',
    });
    return res.json({ status: 'success', ...out });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/users/course', async (req, res) => {
  try {
    const { resolveAdminCaller, updateAdminCrmUserCourse } = require('../services/adminUserCrmService');
    const caller = await resolveAdminCaller(req);
    if (!caller.ok) return res.status(403).json({ status: 'error', error: caller.error });
    const b = req.body || {};
    const out = await updateAdminCrmUserCourse({
      adminPhone: caller.phone,
      targetPhone: b.target_phone || b.phone || b.targetPhone,
      trackKey: b.track_key || b.track || 'class_10',
      board: b.board || b.school_board || 'TNSB',
      unlockedDay: b.unlocked_day ?? b.day ?? null,
    });
    return res.json({ status: 'success', ...out });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

// ── ADMITO: SCHOOL, UG, PG & ABROAD ADMISSION + SWOT GUIDANCE CENTER ──────────
router.get('/admito/hub', async (req, res) => {
  try {
    const { getAdmitoHub } = require('../services/admitoService');
    const data = await getAdmitoHub(req.query.phone || '', req.query.stage || '', req.query.category || '');
    return res.json({ status: 'success', ...data });
  } catch (err) {
    return res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/admito/profile', async (req, res) => {
  try {
    const { saveAdmitoProfile } = require('../services/admitoService');
    const out = await saveAdmitoProfile(req.body || {});
    return res.json({ status: 'success', ...out });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/admito/swot', async (req, res) => {
  try {
    const { runAdmitoSwotAnalysis } = require('../services/admitoService');
    const b = req.body || {};
    const out = await runAdmitoSwotAnalysis({
      phone: b.phone || b.user_phone || '',
      targetCourseId: b.target_course_id || '',
      targetCollegeId: b.target_college_id || '',
      profile: b.profile || {},
      useAi: Boolean(b.use_ai),
    });
    return res.json({ status: 'success', ...out });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/admito/cutoff', async (req, res) => {
  try {
    const { evaluateAdmitoCutoff } = require('../services/admitoService');
    const b = req.body || {};
    const evaluation = await evaluateAdmitoCutoff({
      stream: b.stream || 'tnea',
      score: Number(b.score || 0),
      community: b.community || 'BC',
    });
    return res.json({ status: 'success', evaluation });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/admito/admin/video', async (req, res) => {
  try {
    const { resolveAdminCaller } = require('../services/adminUserCrmService');
    const { attachAdmitoVideoLink } = require('../services/admitoService');
    const caller = await resolveAdminCaller(req);
    if (!caller.ok) return res.status(403).json({ status: 'error', error: caller.error });
    const b = req.body || {};
    const out = await attachAdmitoVideoLink({
      actorPhone: caller.phone,
      targetPhone: b.target_phone || 'ALL',
      stage: b.stage || 'all',
      title: b.title || 'Personal Admission Counseling Video',
      tamilTitle: b.tamil_title || '',
      youtubeUrl: b.youtube_url || '',
      counselorNotes: b.counselor_notes || '',
    });
    return res.json({ status: 'success', ...out });
  } catch (err) {
    return res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/admito/admin/students', async (req, res) => {
  try {
    const { resolveAdminCaller } = require('../services/adminUserCrmService');
    const { listAdmitoStudentDossiers } = require('../services/admitoService');
    const caller = await resolveAdminCaller(req);
    if (!caller.ok) return res.status(403).json({ status: 'error', error: caller.error });
    const out = await listAdmitoStudentDossiers({
      search: req.query.search || '',
      stage: req.query.stage || 'all',
      limit: req.query.limit || 50,
    });
    return res.json({ status: 'success', ...out });
  } catch (err) {
    return res.status(500).json({ status: 'error', error: err.message });
  }
});

module.exports = router;
