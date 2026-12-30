const express = require('express');
const router = express.Router();
const {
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
} = require('../services/testoCbtService');
const { resolveAdminGeminiKey } = require('../services/tutoHourlyPlanService');
const { sendOneDayBeforeTestoAlerts } = require('../services/tutoAdminReminderService');
const { listFamilyLearners } = require('../services/academicCalendarService');
const { buildStudySheetPdfBuffer, buildBilingualPrintHtml } = require('../services/studyPdfGenerator');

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
    const { getAllKnownCatalogEntries } = require('../services/waExamCoachingService');

    return res.json({
      success: true,
      ...schedule,
      active_learner_key: familyState?.active_learner_key || 'primary',
      family_learners: familyState?.learners || [],
      catalog: (getAllKnownCatalogEntries(false) || []).map((t) => ({
        key: t.key,
        label: t.label,
        short: t.short,
        course_id: t.course_id,
        category: t.category,
        domain: t.domain,
        board_default: t.board_default,
        board_locked: Boolean(t.board_locked),
        is_adhoc: Boolean(t.is_adhoc),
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
      seriesItemId: b.seriesItemId || b.series_item_id || '',
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.status || 400).json({
      success: false,
      code: err.code || 'CBT_START_ERROR',
      unlocked_day: err.unlocked_day,
      error: err.message,
    });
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
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

// 5b. Retrieve Verified Post-Submission CBT Scorecard & Review
router.get('/cbt/review/:sessionToken', async (req, res) => {
  try {
    const out = await getSubmittedCbtReview(req.params.sessionToken);
    return res.json(out);
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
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

router.get('/leaderboard', async (req, res) => {
  try {
    const { getTrackCohortLeaderboard } = require('../services/testoCbtService');
    const data = await getTrackCohortLeaderboard({
      trackKey: req.query.track || req.query.track_key || '',
      phone: req.query.phone || '',
      limit: req.query.limit || 15,
    });
    return res.json({ success: true, ...data });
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
      googleFormUrl: b.googleFormUrl ?? b.google_form_url ?? '',
      socialLinks: b.socialLinks ?? b.social_links ?? [],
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
    return res.status(err.status || 400).json({ success: false, error: err.message });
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
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

// Sync TuTo 8 Hourly Topics -> TestO 8 Hourly CBTs in 1 tap
router.post('/admin/sync-from-tuto', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await syncAdminTutoTopicsToTesto({
      trackInput: b.track || b.trackInput || 'class_10',
      board: b.board || 'ALL',
      dayNumber: b.dayNumber || b.day || 1,
      updatedBy: b.updatedBy || 'admin_sync',
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

// ── Separate Test Series APIs (Student & Admin Builder) ──

router.get('/series', async (req, res) => {
  try {
    const series = await listSeparateTestSeries({
      trackInput: req.query.track || 'class_10',
      board: req.query.board || 'ALL',
      phone: req.query.phone || '',
      learnerKey: req.query.learnerKey || req.query.learner_key || 'primary',
      includeUnpublished: false,
      allTracks: req.query.allTracks === '1',
    });
    return res.json({ success: true, series });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/admin/series', async (req, res) => {
  try {
    const [series, gemInfo] = await Promise.all([
      listSeparateTestSeries({
        trackInput: req.query.track || 'class_10',
        board: req.query.board || 'ALL',
        includeUnpublished: true,
        allTracks: req.query.allTracks === '1' || req.query.track === 'ALL',
      }),
      resolveAdminGeminiKey({ phone: req.query.phone || '' }),
    ]);
    return res.json({
      success: true,
      series,
      has_admin_gemini_key: Boolean(gemInfo.key),
      gemini_key_source: gemInfo.source,
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/admin/series/save', async (req, res) => {
  try {
    const b = req.body || {};
    const series = await saveAdminTestSeries({
      seriesId: b.seriesId || b.series_id || b.id || '',
      seriesCode: b.seriesCode || b.series_code || '',
      trackInput: b.track || b.trackKey || b.track_key || 'class_10',
      board: b.board || b.school_board || 'ALL',
      seriesType: b.seriesType || b.series_type || 'custom_series',
      titleEn: b.titleEn || b.title_en || b.title || '',
      titleTa: b.titleTa || b.title_ta || '',
      description: b.description || '',
      scheduleStart: b.scheduleStart || b.schedule_start || '',
      isPublished: b.isPublished !== undefined ? Boolean(b.isPublished) : (b.is_published !== false),
      updatedBy: b.updatedBy || 'admin',
    });
    return res.json({ success: true, series });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.post('/admin/series/item/save', async (req, res) => {
  try {
    const b = req.body || {};
    const item = await saveAdminTestSeriesItem({
      itemId: b.itemId || b.item_id || b.id || '',
      seriesId: b.seriesId || b.series_id || '',
      testNumber: b.testNumber || b.test_number || 1,
      titleEn: b.titleEn || b.title_en || b.title || '',
      titleTa: b.titleTa || b.title_ta || '',
      syllabusScope: b.syllabusScope || b.syllabus_scope || '',
      subjectFilter: b.subjectFilter || b.subject_filter || b.subject || '',
      bookReferences: b.bookReferences || b.book_references || [],
      unlockDate: b.unlockDate || b.unlock_date || '',
      durationMinutes: b.durationMinutes ?? b.duration_minutes,
      questionCount: b.questionCount ?? b.question_count,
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
      googleFormUrl: b.googleFormUrl ?? b.google_form_url ?? '',
      questions: b.questions,
      aiGenerated: Boolean(b.aiGenerated ?? b.ai_generated),
      isPublished: b.isPublished !== undefined ? Boolean(b.isPublished) : (b.is_published !== false),
    });
    return res.json({ success: true, item });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.post('/admin/series/item/ai-generate', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await aiGenerateAdminSeriesItem({
      seriesId: b.seriesId || b.series_id || '',
      itemId: b.itemId || b.item_id || '',
      testNumber: b.testNumber || b.test_number || 1,
      titleEn: b.titleEn || b.title_en || '',
      subjectFilter: b.subjectFilter || b.subject_filter || b.subject || 'General',
      syllabusScope: b.syllabusScope || b.syllabus_scope || '',
      questionCount: b.questionCount || b.count || 10,
      difficulty: b.difficulty || 'Balanced',
      phone: b.phone || '',
      explicitGeminiKey: b.geminiApiKey || b.gemini_api_key || '',
      youtubeUrl: b.youtubeUrl || b.youtube_url || '',
      googleFormUrl: b.googleFormUrl || b.google_form_url || '',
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
      passingPct: b.passingPct ?? b.passing_pct,
      unlockDate: b.unlockDate || b.unlock_date || '',
      isPublished: b.isPublished !== false && b.is_published !== false,
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.delete('/admin/series/:seriesId', async (req, res) => {
  try {
    const out = await deleteAdminTestSeries(req.params.seriesId);
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.delete('/admin/series/item/:itemId', async (req, res) => {
  try {
    const out = await deleteAdminTestSeriesItem(req.params.itemId);
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

// ── Ad-Hoc Course Management (Create / Edit / Delete Courses Dynamically) ──

router.get('/courses', async (req, res) => {
  try {
    const includeUnpublished = req.query.includeUnpublished === '1';
    const courses = await listUnifiedCourses({ includeUnpublished });
    return res.json({ success: true, courses });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/admin/course/save', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await saveAdminAdhocCourse({
      trackKey: b.trackKey || b.track_key || b.key || '',
      courseId: b.courseId || b.course_id || '',
      label: b.label || b.title || '',
      shortLabel: b.shortLabel || b.short_label || b.short || '',
      boardDefault: b.boardDefault || b.board_default || b.board || 'ALL',
      boardLocked: Boolean(b.boardLocked ?? b.board_locked),
      domain: b.domain || 'career',
      category: b.category || 'custom',
      portalTag: b.portalTag || b.portal_tag || '',
      qbankCategory: b.qbankCategory || b.qbank_category || '10th',
      marksRight: b.marksRight ?? b.marks_right ?? 1,
      marksWrong: b.marksWrong ?? b.marks_wrong ?? 0,
      description: b.description || '',
      syllabusUnits: b.syllabusUnits || b.syllabus_units || [],
      isPublished: b.isPublished !== false && b.is_published !== false,
      updatedBy: b.updatedBy || 'admin',
    });
    return res.json({
      success: true,
      track_key: out.catalog_entry?.key || out.row?.track_key || '',
      ...out,
    });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.delete('/admin/course/:trackKey', async (req, res) => {
  try {
    const out = await deleteAdminAdhocCourse(req.params.trackKey);
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

// ── Shared Media Resources (YouTube, FB, IG, Google Form, Images) + AI Studio + PDF Sheet ──

router.get('/resources', async (req, res) => {
  try {
    const resources = await listCourseResources({
      trackInput: req.query.track || 'ALL',
      board: req.query.board || 'ALL',
      targetApp: req.query.targetApp || req.query.target_app || '',
      dayNumber: req.query.day ? Number(req.query.day) : null,
      includeUnpublished: req.query.includeUnpublished === '1',
      limit: req.query.limit || 25,
    });
    return res.json({ success: true, resources });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/resources/:id/pdf', async (req, res) => {
  try {
    const row = await getAdminResourceById(req.params.id);
    if (!row) return res.status(404).json({ success: false, error: 'Resource not found' });
    const sp = row.study_payload && typeof row.study_payload === 'object' ? row.study_payload : {};
    const buf = buildStudySheetPdfBuffer({
      title: row.title,
      courseLabel: `${String(row.track_key || '').toUpperCase()} (${row.school_board || 'ALL'}) · Day ${row.day_number || 1}`,
      subject: sp.subject || row.resource_kind || 'Study Sheet',
      sourceUrl: row.url || '',
      summaryEn: row.ai_summary_en || row.notes || '',
      oneLiners: Array.isArray(sp.one_liners) ? sp.one_liners : [],
      questions: Array.isArray(sp.questions) ? sp.questions : [],
    });
    const safeName = String(row.title || 'aisology_study_sheet').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
    return res.send(buf);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/resources/:id/print', async (req, res) => {
  try {
    const row = await getAdminResourceById(req.params.id);
    if (!row) return res.status(404).send('<h3>Study sheet not found</h3>');
    const sp = row.study_payload && typeof row.study_payload === 'object' ? row.study_payload : {};
    const html = buildBilingualPrintHtml({
      title: row.title,
      courseLabel: `${String(row.track_key || '').toUpperCase()} (${row.school_board || 'ALL'}) · Day ${row.day_number || 1}`,
      subject: sp.subject || row.resource_kind || 'Study Sheet',
      sourceUrl: row.url || '',
      summaryEn: row.ai_summary_en || row.notes || '',
      summaryTa: row.ai_summary_ta || '',
      oneLiners: Array.isArray(sp.one_liners) ? sp.one_liners : [],
      questions: Array.isArray(sp.questions) ? sp.questions : [],
      notesMarkdown: row.ai_notes_markdown || '',
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    return res.status(500).send(err.message);
  }
});

router.post('/admin/resource/save', async (req, res) => {
  try {
    const b = req.body || {};
    const resource = await saveAdminResource({
      id: b.id || '',
      trackInput: b.track || b.trackKey || b.track_key || 'class_10',
      board: b.board || b.school_board || 'ALL',
      dayNumber: b.dayNumber || b.day || null,
      hourNumber: b.hourNumber || b.hour || null,
      seriesItemId: b.seriesItemId || b.series_item_id || '',
      targetApp: b.targetApp || b.target_app || 'both',
      resourceKind: b.resourceKind || b.resource_kind || '',
      title: b.title || '',
      url: b.url || b.sourceUrl || '',
      imageDataUrl: b.imageDataUrl || b.image_data_url || '',
      notes: b.notes || '',
      aiSummaryEn: b.aiSummaryEn || b.ai_summary_en || '',
      aiSummaryTa: b.aiSummaryTa || b.ai_summary_ta || '',
      aiNotesMarkdown: b.aiNotesMarkdown || b.ai_notes_markdown || '',
      studyPayload: b.studyPayload || b.study_payload || {},
      isPublished: b.isPublished !== false && b.is_published !== false,
      updatedBy: b.updatedBy || 'admin',
    });
    return res.json({ success: true, resource });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.post('/admin/resource/ai-generate', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await generateAiContentFromAdminMedia({
      trackInput: b.track || b.trackKey || 'class_10',
      board: b.board || 'ALL',
      dayNumber: b.dayNumber || b.day || 1,
      hourNumber: b.hourNumber || b.hour || 1,
      seriesId: b.seriesId || b.series_id || '',
      seriesItemId: b.seriesItemId || b.series_item_id || '',
      testNumber: b.testNumber || b.test_number || 1,
      targetApp: b.targetApp || b.target_app || 'both',
      mode: b.mode || b.outputMode || '',
      title: b.title || '',
      promptText: [b.promptText || b.rawText || b.prompt || b.notes || '', (b.googleFormUrl && b.sourceUrl && b.googleFormUrl !== b.sourceUrl) ? `Google Form: ${b.googleFormUrl}` : ''].filter(Boolean).join('\n'),
      sourceUrl: b.sourceUrl || b.url || b.googleFormUrl || '',
      imageBase64: b.imageBase64 || b.image_base64 || b.imageDataUrl || '',
      imageMimeType: b.imageMimeType || b.image_mime_type || 'image/jpeg',
      questionCount: b.questionCount || b.count || 8,
      phone: b.phone || '',
      explicitGeminiKey: b.geminiApiKey || b.gemini_api_key || '',
      autoPublish: b.autoPublish !== false,
      updatedBy: b.updatedBy || 'admin_ai',
    });
    return res.json({ ...out, resource: out.saved_resource || null });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
  }
});

router.delete('/admin/resource/:id', async (req, res) => {
  try {
    const out = await deleteAdminResource(req.params.id);
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(err.status || 400).json({ success: false, error: err.message });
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

// 13. Admin Broadcast Notifications (Visible in Alert Area across TestO & all modules)
router.get('/alerts', async (req, res) => {
  try {
    const { listActiveAdminAlerts } = require('../services/adminAlertService');
    const data = await listActiveAdminAlerts({
      phone: req.query.phone || '',
      track: req.query.track || 'ALL',
      moduleName: req.query.module || 'testo',
      limit: req.query.limit || 20,
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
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
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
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
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/admin/alerts/:id', async (req, res) => {
  try {
    const { deactivateAdminAlert } = require('../services/adminAlertService');
    const out = await deactivateAdminAlert(req.params.id);
    return res.json({ success: true, ...out });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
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
