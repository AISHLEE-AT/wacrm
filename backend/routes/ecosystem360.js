const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const {
  ECOSYSTEM_360_BLUEPRINT,
  recordLedgerEntry,
  getLedgerSummary,
  createReminder,
  getReminders,
  completeReminder,
  generateGstInvoiceAndUpi,
  fetchTargetedQuizQuestion,
  awardStudentQuizXp,
  getStudentProgressAndCutoff,
  evaluateMarksCutoff,
  build360Overview,
  format360DigestWhatsApp,
  getPulseStatus,
  updatePulseConfig,
  send12HourCheckInForPhone,
  processScheduledRemindersTick,
  process12HourSessionPulsesTick,
} = require('../services/autoBotEngine');
const {
  HOURLY_FAMILY_BLUEPRINT,
  getFamilyHourlySchedule,
  updateHourlyMode,
  toggleHourlySlot,
  upsertCustomHourlyEvent,
  sendHourlyEventForPhone,
  processHourlyFamilyEventsTick,
} = require('../services/hourlyEventEngine');
const {
  EXAM_TRACK_CATALOG,
  ensureAdhocCoursesLoaded,
  getAllKnownCatalogEntries,
  getOrSyncStudentExamProfile,
  enrollStudentExamTrack,
  fetchMockQuestionsForTrack,
  getDailyTutoLesson,
  completeTutoDayLesson,
  getStudentExamReportCard,
} = require('../services/waExamCoachingService');
const {
  BUSINESS_CATEGORIES,
  registerOrUpdateBusiness,
  discoverNearbyBusinesses,
  getBusinessStorefront,
  submitBusinessReview,
} = require('../services/waBusinessDirectoryService');
const {
  getStaffAuthority,
  appointPincodeStaff,
  revokePincodeStaff,
  listPincodeStaff,
  getPublicPincodeOverviewStats,
  getClassifiedPincodeSnapshot,
  moderateBusinessByStaff,
  updatePetitionByStaff,
  sendPincodeBroadcast,
} = require('../services/pincodeAdminService');
const {
  getUserDailyExecutionPlan,
  updateUserDailyPlanConfig,
  executeDailyBatchForUserBase,
  getDailyExecutionReport,
} = require('../services/dailyExecutionEngine');
const {
  buildFacebookCampaignLinks,
  ingestDirectFbLead,
  getAdminFbLeadsFunnel,
} = require('../services/fbLeadCampaignEngine');

// 1. Complete 360 Blueprint
router.get('/blueprint', (req, res) => {
  res.json({ status: 'success', blueprint: ECOSYSTEM_360_BLUEPRINT });
});

// 2. Unified 360 Overview (Family + Ledger + Reminders + Student XP + Biz Khata + Authority)
router.get('/overview', async (req, res) => {
  try {
    const { phone } = req.query;
    if (!phone) return res.status(400).json({ status: 'error', error: 'phone is required' });
    const overview = await build360Overview(phone);
    if (!overview) return res.status(400).json({ status: 'error', error: 'Invalid phone' });
    res.json({ status: 'success', ...overview });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 3. WhatsApp/App Digest Snapshot
router.get('/digest', async (req, res) => {
  try {
    const overview = await build360Overview(req.query.phone || '');
    res.json({
      status: 'success',
      digest_text: format360DigestWhatsApp(overview),
      overview,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 4. Family & Business Ledger (Expense, Income, Customer Udhaar, SHG Savings)
router.get('/ledger', async (req, res) => {
  try {
    const summary = await getLedgerSummary(req.query.phone || '');
    res.json({ status: 'success', ...(summary || {}) });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/ledger', async (req, res) => {
  try {
    const out = await recordLedgerEntry(req.body || {});
    res.status(201).json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 5. Reminders (Scheduled Auto-Bot Alerts)
router.get('/reminders', async (req, res) => {
  try {
    const data = await getReminders(req.query.phone || '');
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/reminders', async (req, res) => {
  try {
    const out = await createReminder(req.body || {});
    res.status(201).json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.patch('/reminders/:id', async (req, res) => {
  try {
    const row = await completeReminder(req.params.id);
    if (!row) return res.status(404).json({ status: 'error', error: 'Reminder not found' });
    res.json({ status: 'success', reminder: row });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 6. Business Instant GST Bill & UPI Pay Link Generator
router.post('/invoice', async (req, res) => {
  try {
    const invoice = await generateGstInvoiceAndUpi(req.body || {});
    res.json({ status: 'success', invoice });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 7. Student Targeted Quiz, XP Award, Progress & Marks Cutoff Counselor
router.get('/student-progress', async (req, res) => {
  try {
    const progress = await getStudentProgressAndCutoff(req.query.phone || '');
    res.json({ status: 'success', progress });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/quiz', async (req, res) => {
  const question = await fetchTargetedQuizQuestion(req.query.topic || req.query.exam || '');
  res.json({ status: 'success', question });
});

router.post('/quiz/xp', async (req, res) => {
  const bal = await awardStudentQuizXp(req.body?.phone || '', req.body?.xp || 15);
  res.json({ status: 'success', balance: bal });
});

router.post('/cutoff', (req, res) => {
  const out = evaluateMarksCutoff(req.body || {});
  res.json({ status: 'success', evaluation: out });
});

// 8. 12-Hour Interactive WhatsApp Session-Active Pulse Status, Config & Dispatch
router.get('/pulse', async (req, res) => {
  try {
    const pulse = await getPulseStatus(req.query.phone || '');
    if (!pulse) return res.status(400).json({ status: 'error', error: 'Valid phone required' });
    res.json({ status: 'success', pulse });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/pulse/config', async (req, res) => {
  try {
    const pulse = await updatePulseConfig(req.body || {});
    res.json({ status: 'success', pulse });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/pulse/trigger', async (req, res) => {
  try {
    const out = await send12HourCheckInForPhone(req.body?.phone || '');
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 9. Hourly Family Event Schedule (06:00 - 22:00 IST)
router.get('/hourly/blueprint', (req, res) => {
  res.json({ status: 'success', hours: HOURLY_FAMILY_BLUEPRINT });
});

router.get('/hourly', async (req, res) => {
  try {
    const schedule = await getFamilyHourlySchedule(req.query.phone || '');
    if (!schedule) return res.status(400).json({ status: 'error', error: 'Valid phone required' });
    res.json({ status: 'success', schedule });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/hourly/mode', async (req, res) => {
  try {
    const schedule = await updateHourlyMode(req.body?.phone || '', req.body?.mode || 'smart_4slots');
    res.json({ status: 'success', schedule });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/hourly/toggle', async (req, res) => {
  try {
    const schedule = await toggleHourlySlot(req.body?.phone || '', req.body?.ist_hour, req.body?.enabled);
    res.json({ status: 'success', schedule });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/hourly/event', async (req, res) => {
  try {
    const schedule = await upsertCustomHourlyEvent(req.body || {});
    res.json({ status: 'success', schedule });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/hourly/trigger', async (req, res) => {
  try {
    const out = await sendHourlyEventForPhone(req.body?.phone || '', {
      istHour: req.body?.ist_hour,
      bypassDup: true,
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 10. Online Exam (TestO) & Tuto Coaching API (KG-12th CBSE/TNSB + NEET/JEE/NDA/TNPSC/UPSC)
router.get('/exam/catalog', async (req, res) => {
  try {
    await ensureAdhocCoursesLoaded();
    res.json({ status: 'success', tracks: getAllKnownCatalogEntries(false), boards: ['TNSB', 'CBSE'] });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/exam/profile', async (req, res) => {
  try {
    const profile = await getOrSyncStudentExamProfile(req.query.phone || '');
    if (!profile) return res.status(400).json({ status: 'error', error: 'Valid phone required' });
    res.json({ status: 'success', profile });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/exam/enroll', async (req, res) => {
  try {
    const profile = await enrollStudentExamTrack({
      phone: req.body?.phone,
      trackInput: req.body?.track || req.body?.academic_class,
      board: req.body?.board || req.body?.school_board,
      full_name: req.body?.full_name,
    });
    res.json({ status: 'success', profile });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/exam/lesson', async (req, res) => {
  try {
    const lesson = await getDailyTutoLesson({
      phone: req.query.phone || '',
      trackInput: req.query.track || '',
      board: req.query.board || '',
      dayNumber: req.query.day || undefined,
    });
    res.json({ status: 'success', lesson });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/exam/lesson/complete', async (req, res) => {
  try {
    const out = await completeTutoDayLesson({
      phone: req.body?.phone,
      courseId: req.body?.course_id,
      dayNumber: req.body?.day_number,
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/exam/mock/generate', async (req, res) => {
  try {
    const data = await fetchMockQuestionsForTrack({
      trackKey: req.body?.track || 'class_10',
      board: req.body?.board || 'TNSB',
      subject: req.body?.subject || '',
      count: req.body?.count || 5,
    });
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/exam/report', async (req, res) => {
  try {
    const report = await getStudentExamReportCard(req.query.phone || '');
    if (!report) return res.status(400).json({ status: 'error', error: 'Valid phone required' });
    res.json({ status: 'success', ...report });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 11. Registered Family Business & Cross-Family Discovery Network
router.get('/business/categories', (req, res) => {
  res.json({ status: 'success', categories: BUSINESS_CATEGORIES });
});

router.post('/business/register', async (req, res) => {
  try {
    const business = await registerOrUpdateBusiness(req.body || {});
    res.status(201).json({ status: 'success', business });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/business/discover', async (req, res) => {
  try {
    const businesses = await discoverNearbyBusinesses({
      pincode: req.query.pincode || '',
      district: req.query.district || '',
      query: req.query.query || '',
      category: req.query.category || '',
      viewerPhone: req.query.phone || '',
      limit: req.query.limit || 12,
    });
    res.json({ status: 'success', businesses });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/business/store/:idOrPhone', async (req, res) => {
  try {
    const store = await getBusinessStorefront(req.params.idOrPhone);
    if (!store) return res.status(404).json({ status: 'error', error: 'Business not found' });
    res.json({ status: 'success', ...store });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/business/review', async (req, res) => {
  try {
    const review = await submitBusinessReview(req.body || {});
    res.status(201).json({ status: 'success', review });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 12. Pincode Classification Overview & Protected Admin/Manager Operations (Cell + Pincode)
router.get('/pincode/stats', async (req, res) => {
  try {
    const stats = await getPublicPincodeOverviewStats(req.query.pincode || '');
    if (!stats) return res.status(400).json({ status: 'error', error: 'Valid 6-digit pincode required' });
    res.json({ status: 'success', stats });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/admin/authority', authenticateToken, async (req, res) => {
  const authority = await getStaffAuthority(req.user?.phone || '');
  res.json({ status: 'success', authority });
});

router.get('/admin/classified', authenticateToken, async (req, res) => {
  try {
    const data = await getClassifiedPincodeSnapshot({
      actorPhone: req.user?.phone || '',
      pincode: req.query.pincode || '',
    });
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.get('/admin/staff', authenticateToken, async (req, res) => {
  try {
    const staff = await listPincodeStaff({
      actorPhone: req.user?.phone || '',
      pincode: req.query.pincode || '',
    });
    res.json({ status: 'success', staff });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/staff/appoint', authenticateToken, async (req, res) => {
  try {
    const assigned = await appointPincodeStaff({
      actorPhone: req.user?.phone || '',
      targetPhone: req.body?.phone,
      role: req.body?.role || 'pincode_manager',
      pincode: req.body?.pincode || 'ALL',
      sector: req.body?.sector || 'all',
      displayName: req.body?.display_name || '',
      notifyWhatsApp: req.body?.notify_whatsapp !== false,
    });
    res.status(201).json({ status: 'success', staff: assigned });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/staff/revoke', authenticateToken, async (req, res) => {
  try {
    const out = await revokePincodeStaff({
      actorPhone: req.user?.phone || '',
      targetPhone: req.body?.phone,
      pincode: req.body?.pincode || 'ALL',
      role: req.body?.role || '',
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/business/moderate', authenticateToken, async (req, res) => {
  try {
    const business = await moderateBusinessByStaff({
      actorPhone: req.user?.phone || '',
      businessPhone: req.body?.business_phone,
      verify: req.body?.verify,
      active: req.body?.active,
    });
    res.json({ status: 'success', business });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/petition/status', authenticateToken, async (req, res) => {
  try {
    const petition = await updatePetitionByStaff({
      actorPhone: req.user?.phone || '',
      petitionId: req.body?.petition_id,
      status: req.body?.status,
      note: req.body?.note || '',
    });
    res.json({ status: 'success', petition });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/broadcast', authenticateToken, async (req, res) => {
  try {
    const result = await sendPincodeBroadcast({
      actorPhone: req.user?.phone || '',
      pincode: req.body?.pincode,
      message: req.body?.message,
    });
    res.json({ status: 'success', ...result });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

// 12B. Unified User-Base Daily Execution Plan (Per-User Plan + Admin Batch Monitoring & Execution)
router.get('/daily-plan/my', async (req, res) => {
  try {
    const plan = await getUserDailyExecutionPlan(req.query.phone || '');
    if (!plan) return res.status(400).json({ status: 'error', error: 'Valid phone required' });
    res.json({ status: 'success', plan });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/daily-plan/mode', async (req, res) => {
  try {
    const plan = await updateUserDailyPlanConfig({
      phone: req.body?.phone,
      mode: req.body?.mode,
      quiet_start: req.body?.quiet_start,
      quiet_end: req.body?.quiet_end,
      preferred_lang: req.body?.preferred_lang,
      template_wakeup_enabled: req.body?.template_wakeup_enabled,
    });
    res.json({ status: 'success', plan });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/daily-plan/trigger-me', async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
    if (phone.length < 10) return res.status(400).json({ status: 'error', error: 'Valid 10-digit phone required' });
    const out = await sendHourlyEventForPhone(phone, {
      istHour: req.body?.ist_hour !== undefined ? Number(req.body.ist_hour) : null,
      bypassDup: true,
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/admin/daily-executions', authenticateToken, async (req, res) => {
  try {
    const report = await getDailyExecutionReport({
      actorPhone: req.user?.phone || '',
      pincode: req.query.pincode || '',
      dateIst: req.query.date || '',
    });
    res.json({ status: 'success', ...report });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/daily-executions/run', authenticateToken, async (req, res) => {
  try {
    const actorPhone = req.user?.phone || '';
    const authority = await getStaffAuthority(actorPhone);
    if (!authority.is_staff) {
      return res.status(403).json({ status: 'error', error: 'Staff or Admin login required' });
    }
    const reqPin = req.body?.pincode ? String(req.body.pincode).trim().toUpperCase() : (authority.is_app_admin ? 'ALL' : authority.managed_pincodes[0]);
    if (reqPin !== 'ALL' && !authority.is_app_admin && !authority.managed_pincodes.includes(reqPin)) {
      return res.status(403).json({ status: 'error', error: `Not authorized for pincode ${reqPin}` });
    }
    if (reqPin === 'ALL' && !authority.is_app_admin) {
      return res.status(403).json({ status: 'error', error: 'Only App Super Admin (9486335870) can run ALL-pincode batch' });
    }
    const result = await executeDailyBatchForUserBase({
      triggerSource: 'manual_admin',
      actorPhone,
      pincodeScope: reqPin,
      istHour: req.body?.ist_hour !== undefined ? Number(req.body.ist_hour) : null,
      includeTemplateWakeup: Boolean(req.body?.include_template_wakeup),
      includeAdminDigest: req.body?.include_admin_digest !== false,
      forceResend: Boolean(req.body?.force_resend),
      dryRun: Boolean(req.body?.dry_run),
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// 12C. Facebook Ads -> WhatsApp Lead Capture, Pincode Classification & Funnel Analytics
router.get('/leads/fb-campaigns', (req, res) => {
  const pin = req.query.pincode || '606703';
  res.json({ status: 'success', ...buildFacebookCampaignLinks(pin) });
});

router.post('/leads/fb-ingest', async (req, res) => {
  try {
    const out = await ingestDirectFbLead(req.body || {});
    res.status(201).json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/admin/fb-leads', authenticateToken, async (req, res) => {
  try {
    const funnel = await getAdminFbLeadsFunnel({
      actorPhone: req.user?.phone || '',
      pincode: req.query.pincode || '',
    });
    res.json({ status: 'success', ...funnel });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

// 13. Manual / Cron Trigger for Auto-Bot Reminder, 12h Session Pulse & Daily User-Base Execution Engine
router.post('/automation/tick', async (req, res) => {
  const [reminders, pulses, daily] = await Promise.all([
    processScheduledRemindersTick(),
    process12HourSessionPulsesTick(),
    executeDailyBatchForUserBase({ triggerSource: 'api_tick', maxPerRun: 120, includeAdminDigest: true }),
  ]);
  res.json({ status: 'success', reminders, pulses, daily });
});

// ─── 14. SUPRO V2 MERGED ENDPOINTS (Diet, 300x8, Missed Queue + Call, Pin 1:100 PAM Slots, WA Inbound Sim) ───
router.get('/diet', async (req, res) => {
  try {
    const data = await require('../services/familyDietService').getFamilyDietSummary(req.query.phone || '');
    if (!data) return res.status(400).json({ status: 'error', error: 'Valid phone required' });
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/diet/log', async (req, res) => {
  try {
    const out = await require('../services/familyDietService').logFamilyDietMeal(req.body || {});
    res.status(201).json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/education/300x8', async (req, res) => {
  try {
    const plan = await require('../services/waExamCoachingService').get300x8DaySchedule({
      phone: req.query.phone || '',
      trackInput: req.query.track || '',
      board: req.query.board || '',
      dayNumber: Number(req.query.day || 1),
      learnerKey: req.query.learner_key || 'primary',
    });
    res.json({ status: 'success', ...plan });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/education/300x8/complete', async (req, res) => {
  try {
    const out = await require('../services/waExamCoachingService').complete300x8Session(req.body || {});
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/wa/missed-queue', async (req, res) => {
  try {
    const data = await require('../services/waMissedQueueService').listMissedQueueForPhone(req.query.phone || '');
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/wa/queue-or-send', async (req, res) => {
  try {
    const out = await require('../services/waMissedQueueService').enqueueOrSendWhatsApp(req.body || {});
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/wa/wakeup-flush', async (req, res) => {
  try {
    const out = await require('../services/waMissedQueueService').flushMissedQueueInOrder(req.body?.phone || '', null, {
      dispatchWhatsApp: req.body?.dispatch_whatsapp !== false,
    });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/wa/call-fallback', async (req, res) => {
  try {
    const out = await require('../services/waMissedQueueService').triggerCallWakeupFallback(req.body?.phone || '');
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/admin/pin-slots', authenticateToken, async (req, res) => {
  try {
    const auth = await getStaffAuthority(req.user?.phone || '');
    if (!auth.is_staff) return res.status(403).json({ status: 'error', error: 'Staff or Admin login required' });
    const data = await require('../services/pincodeAdminService').listPinServiceSlots({
      actorPhone: auth.phone,
      pincode: req.query.pincode || '',
    });
    res.json({ status: 'success', ...data });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/admin/pin-slots/appoint', authenticateToken, async (req, res) => {
  try {
    const updated = await require('../services/pincodeAdminService').appointPinRoleSlot({
      actorPhone: req.user?.phone || '',
      slotIdOrCode: req.body?.slot_id || req.body?.service_person_code || '',
      personName: req.body?.person_name || '',
      targetPhone: req.body?.phone || '',
      notes: req.body?.notes || '',
    });
    res.json({ status: 'success', slot: updated });
  } catch (err) {
    res.status(403).json({ status: 'error', error: err.message });
  }
});

router.post('/wa/simulate-inbound', async (req, res) => {
  try {
    const rawPhone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
    const text = String(req.body?.text || '').trim();
    if (!rawPhone || !text) return res.status(400).json({ status: 'error', error: 'phone and text are required' });
    const hubData = await require('../services/familyService').getFamilyHub(rawPhone).catch(() => null);
    const flushed = !/^(?:wakeup|wake\s+up)$/i.test(text)
      ? await require('../services/waMissedQueueService').flushMissedQueueInOrder(rawPhone, `91${rawPhone}`, { dispatchWhatsApp: false })
      : { delivered_count: 0, items: [] };
    const hit = await require('../services/waDbProcessor').processWhatsAppDbQuery({
      text,
      clean10: rawPhone,
      contactName: hubData?.profile?.full_name || 'WhatsApp User',
      hubData,
    });
    res.json({ status: 'success', flushed_missed: flushed, response: hit });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

module.exports = router;
