const express = require('express');
const router = express.Router();
const {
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
} = require('../services/testoCbtService');
const { resolveAdminGeminiKey } = require('../services/tutoHourlyPlanService');
const { sendOneDayBeforeTestoAlerts } = require('../services/tutoAdminReminderService');
const { listFamilyLearners } = require('../services/academicCalendarService');

// 1. Course Catalog & 365x8 Hourly CBT Schedule for Students
router.get('/schedule', async (req, res) => {
  try {
    let trackInput = req.query.track || req.query.courseId || '';
    let board = req.query.board || '';
    let dayNumber = parseInt(req.query.day || '0', 10) || 0;
    const phone = String(req.query.phone || '').trim();
    let familyState = null;

    const reqLearnerKey = String(req.query.learnerKey || req.query.learner_key || '').trim();
    if (phone) {
      familyState = await listFamilyLearners(phone).catch(() => null);
      const effectiveLearnerKey = reqLearnerKey || familyState?.active_learner_key || 'primary';
      const chosen = (familyState?.learners || []).find((l) => l.learner_key === effectiveLearnerKey)
        || familyState?.learners?.[0];
      if (chosen) {
        if (!trackInput) trackInput = chosen.track_key || 'class_10';
        if (!board) board = chosen.school_board || 'TNSB';
        if (!dayNumber) dayNumber = Number(chosen.unlocked_day || 1);
      }
    }

    trackInput = trackInput || 'class_10';
    board = board || 'ALL';
    dayNumber = Math.max(1, Math.min(365, dayNumber || 1));

    const schedule = await getTestoDaySchedule({
      trackInput,
      board,
      dayNumber,
      phone,
      learnerKey: reqLearnerKey || familyState?.active_learner_key || 'primary',
    });
    const { EXAM_TRACK_CATALOG } = require('../services/waExamCoachingService');

    return res.json({
      success: true,
      ...schedule,
      active_learner_key: familyState?.active_learner_key || 'primary',
      family_learners: familyState?.learners || [],
      catalog: (EXAM_TRACK_CATALOG || []).map((t) => ({
        key: t.key,
        label: t.label,
        short: t.short,
        course_id: t.course_id,
        category: t.category,
        marks_right: t.marks_right,
        marks_wrong: t.marks_wrong,
      })),
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 2. Start Secure Banking/NTA-Grade CBT Session (strips correct answers & explanations!)
router.post('/cbt/start', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await startSecureCbtSession({
      phone: b.phone || b.user_phone || '',
      learnerKey: b.learnerKey || b.learner_key || 'primary',
      userName: b.userName || b.user_name || 'AISOLOGY Scholar',
      trackInput: b.track || b.trackInput || b.courseId || 'class_10',
      courseId: b.courseId || b.course_id || '',
      board: b.board || b.school_board || 'ALL',
      dayNumber: b.dayNumber || b.day || 1,
      hourNumber: b.hourNumber || b.hour || 1,
      subject: b.subject || '',
      count: b.count,
    });
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// 3. Auto-save Per-Question Progress Heartbeat
router.post('/cbt/heartbeat', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await saveCbtProgressHeartbeat({
      sessionToken: b.session_token || b.sessionToken,
      responses: b.responses || {},
    });
    return res.status(out.ok ? 200 : 400).json(out);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 4. Proctoring Violation Logger & Auto-Submit Threshold Enforcement
router.post('/cbt/violation', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await reportCbtProctorViolation({
      sessionToken: b.session_token || b.sessionToken,
      violationType: b.violation_type || b.violationType || 'tab_switch',
      detail: b.detail || '',
    });
    return res.status(out.ok ? 200 : 400).json(out);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 5. Server-Authoritative Grading & Post-Submission Solution / Video Reveal
router.post('/cbt/submit', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await submitSecureCbtSession({
      sessionToken: b.session_token || b.sessionToken,
      responses: b.responses || {},
      reason: b.reason || 'user_submit',
    });
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// 5b. Retrieve Verified Post-Submission CBT Scorecard & Review
router.get('/cbt/review/:sessionToken', async (req, res) => {
  try {
    const out = await getSubmittedCbtReview(req.params.sessionToken);
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

// 6. Student Verified CBT Attempt History (course & profile filtered when provided)
router.get('/history', async (req, res) => {
  try {
    const history = await listStudentCbtHistory({
      phone: req.query.phone || '',
      trackInput: req.query.track || req.query.track_key || '',
      learnerKey: req.query.learnerKey || req.query.learner_key || '',
      limit: req.query.limit || 20,
    });
    return res.json({ success: true, history, summary: summarizeCbtHistory(history) });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ── Admin TestO 365x8 CBT Exam Studio & Gemini AI Question Builder ──

router.get('/admin/day-plan', async (req, res) => {
  try {
    const trackInput = req.query.track || 'class_10';
    const board = req.query.board || 'ALL';
    const dayNumber = Math.max(1, Math.min(365, parseInt(req.query.day || '1', 10) || 1));
    const schedule = await getTestoDaySchedule({ trackInput, board, dayNumber });
    const gemInfo = await resolveAdminGeminiKey({ phone: req.query.phone || '' });
    return res.json({
      success: true,
      ...schedule,
      has_admin_gemini_key: Boolean(gemInfo.key),
      gemini_key_source: gemInfo.source,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/admin/day-plan/save', async (req, res) => {
  try {
    const b = req.body || {};
    const trackInput = b.track || b.trackInput || 'class_10';
    const board = b.board || b.school_board || 'ALL';
    const dayNumber = b.dayNumber || b.day || 1;
    const hourNumber = b.hourNumber || b.hour || 1;

    // Preserve existing custom questions if Admin is updating only YouTube URL or metadata
    let questionsToSave = b.questions;
    if (questionsToSave === undefined) {
      const existingSched = await getTestoDaySchedule({ trackInput, board, dayNumber });
      const slot = (existingSched.slots || []).find((s) => Number(s.hour_number) === Number(hourNumber));
      questionsToSave = Array.isArray(slot?.questions) ? slot.questions : [];
    }

    const row = await saveAdminTestoHourExam({
      trackInput,
      board,
      dayNumber,
      hourNumber,
      examTitle: b.examTitle || b.exam_title,
      examTitleTa: b.examTitleTa || b.exam_title_ta,
      subject: b.subject || 'General',
      syllabusScope: b.syllabusScope || b.syllabus_scope || '',
      examPattern: b.examPattern || b.exam_pattern || '',
      durationMinutes: b.durationMinutes ?? b.duration_minutes,
      positiveMark: b.positiveMark ?? b.positive_mark,
      negativeMark: b.negativeMark ?? b.negative_mark,
      passingPct: b.passingPct ?? b.passing_pct,
      strictCbt: b.strictCbt ?? b.strict_cbt,
      enforceFullscreen: b.enforceFullscreen ?? b.enforce_fullscreen,
      blockCopyPaste: b.blockCopyPaste ?? b.block_copy_paste,
      trackTabSwitches: b.trackTabSwitches ?? b.track_tab_switches,
      maxViolations: b.maxViolations ?? b.max_violations,
      shuffleQuestions: b.shuffleQuestions ?? b.shuffle_questions,
      shuffleOptions: b.shuffleOptions ?? b.shuffle_options,
      allowCalculator: b.allowCalculator ?? b.allow_calculator,
      youtubeUrl: b.youtubeUrl ?? b.youtube_url ?? '',
      notesUrl: b.notesUrl ?? b.notes_url ?? '',
      questions: questionsToSave,
      aiGenerated: Boolean(b.aiGenerated ?? b.ai_generated),
      updatedBy: b.updatedBy || 'admin',
    });

    return res.json({
      success: true,
      message: `Published Hour ${hourNumber} CBT Exam for Day ${dayNumber} across all logged-in students!`,
      row,
    });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/admin/day-plan/ai-generate', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await generateAdminAiCbtExam({
      trackInput: b.track || 'class_10',
      board: b.board || 'ALL',
      dayNumber: b.dayNumber || 1,
      hourNumber: b.hourNumber || 1,
      topicTitle: b.topicTitle || '',
      subject: b.subject || 'General',
      questionCount: b.questionCount || b.count || 10,
      difficulty: b.difficulty || 'Balanced',
      phone: b.phone || '',
      explicitGeminiKey: b.geminiApiKey || b.gemini_api_key || '',
      youtubeUrl: b.youtubeUrl || b.youtube_url || '',
      strictCbt: b.strictCbt ?? b.strict_cbt,
      enforceFullscreen: b.enforceFullscreen ?? b.enforce_fullscreen,
      blockCopyPaste: b.blockCopyPaste ?? b.block_copy_paste,
      trackTabSwitches: b.trackTabSwitches ?? b.track_tab_switches,
      maxViolations: b.maxViolations ?? b.max_violations,
      shuffleQuestions: b.shuffleQuestions ?? b.shuffle_questions,
      shuffleOptions: b.shuffleOptions ?? b.shuffle_options,
      allowCalculator: b.allowCalculator ?? b.allow_calculator,
      durationMinutes: b.durationMinutes ?? b.duration_minutes,
      positiveMark: b.positiveMark ?? b.positive_mark,
      negativeMark: b.negativeMark ?? b.negative_mark,
      autoPublish: b.autoPublish !== false,
    });
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/admin/missing-exams', async (req, res) => {
  try {
    const courses = await findCoursesMissingNextDayTestoExams({ maxCourses: req.query.limit || 20 });
    return res.json({ success: true, count: courses.length, courses });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/admin/check-missing', async (req, res) => {
  try {
    const result = await sendOneDayBeforeTestoAlerts({
      dryRun: Boolean(req.body?.dryRun),
      force: req.body?.force !== undefined ? Boolean(req.body.force) : true,
      targetChatId: req.body?.targetChatId || null,
      respectActiveWindow: false,
    });
    return res.status(result.ok === false ? 400 : 200).json(result);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
