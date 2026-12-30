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
    });
    if (!out) return res.status(400).json({ status: 'error', error: 'Valid 10-digit student phone is required' });
    res.json({ status: 'success', ...out, course_id: courseId });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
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

module.exports = router;
