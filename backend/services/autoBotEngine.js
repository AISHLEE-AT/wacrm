const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { getFamilyHub, getFamilyVault } = require('./familyService');
const { resolveAuthorityAndReps } = require('./makkalSiaEngines');
const { sendInteractiveButtons } = require('./whatsapp');
const {
  getFamilyHourlySchedule,
  processHourlyFamilyEventsTick,
} = require('./hourlyEventEngine');
const { discoverNearbyBusinesses } = require('./waBusinessDirectoryService');
const { getStaffAuthority } = require('./pincodeAdminService');
const { executeDailyBatchForUserBase } = require('./dailyExecutionEngine');

const ECOSYSTEM_360_BLUEPRINT = {
  version: '2026-360-autobot-v1',
  pillars: [
    {
      hub: 'family',
      title: '👨‍👩‍👧 Family Management 360°',
      inputs: [
        'Expense/Income text: SPENT Groceries 850 | INCOME Salary 35000',
        'Reminder text or 2-step form: REMIND EB Bill tomorrow | REMIND Vaccine 8pm',
        'Patta/Ration/Adhaar Vault: SAVE DOC Patta 142/3A | form_vault',
        'Civic/TNeGA: PATTA | RATION | 10 TNeGA Certificates | PETITION Water shortage',
        'Daily Digest: SUMMARY / DIGEST / TODAY | RideO: AUTO | SOS: 108/112',
      ],
      outputs_and_automation: [
        'Monthly Family Budget + Net Savings Balance (family_ledger)',
        'Proactive WhatsApp Scheduled Reminder Alerts within 24h window (family_reminders)',
        'Encrypted Digital Vault Ref Locker + 10 Official Fee-Locked e-Sevai Checklists',
        'Auto-addressed Collector/Sitting MLA Tamil+English Petitions & 0%-surge Drivers',
      ],
    },
    {
      hub: 'student',
      title: '🎓 Student & Career 360°',
      inputs: [
        'Subject Quiz: QUIZ | QUIZ NEET | QUIZ TNPSC | QUIZ Maths',
        'Photo/PDF Homework: Upload Math equation, Science sum, or Question Paper PDF',
        'Marks/Rank Counselor: CUTOFF 188 BC | NEET 520 MBC | TNPSC 155',
        'Student Progress: MY PROGRESS | REPORT CARD | SCHOLARSHIP',
        'Class/Exam sync: MY CLASS 12th NEET',
      ],
      outputs_and_automation: [
        'Subject-filtered DB MCQs with bilingual explanations + automatic GameO XP rewards',
        'Step-by-step Vision/PDF Math & Science solutions + Tamil MP3 voiceover',
        'TNEA / NEET / TNPSC College & 7.5% Govt School Quota Eligibility Predictor',
        'Pudhumai Penn ₹1k/mo, Tamil Pudhalvan ₹1k/mo, First Graduate ₹60 alerts & XP streak',
      ],
    },
    {
      hub: 'entrepreneur',
      title: '💼 Business, Kirana & SHG 360°',
      inputs: [
        'Daily Khata / Cashbook: SALE Rice 1800 | BIZ EXPENSE Stock 4500',
        'Customer Credit / Udhaar: UDHAAR Ravi 500 | PAID Ravi 500',
        'Instant GST Bill & UPI Pay Link: BILL Ponni Rice 2 1400 | GST 5000 18',
        'Store & SHG: SELL Honey 450 | MY SHOP | SOLD Honey | SHG | UDYAM | MUDRA',
        'Invoice / Deed Audit: Upload Photo/PDF of Supplier Bill or Agreement',
      ],
      outputs_and_automation: [
        'Real-time Shop Cashbook Profit/Loss + Party-wise Pending Udhaar Ledger',
        'Instant Tax/CGST+SGST Invoice Breakdown + 1-Tap NPCI upi://pay Link',
        '0%-Commission Pincode DealO Catalog + Women SHG GroupO Ledger status',
        'Udyam ₹0 Anti-Tout Shield + UYEGP/PMEGP/MUDRA ₹20L/StartupTN Subsidy Match',
      ],
    },
    {
      hub: 'agriculture',
      title: '🌾 Farmer Precision 360°',
      inputs: [
        'Crop Leaf Vision Photo + Symptoms | Voice note in Tamil',
        'MANDI | TRACTOR / RENTO | SELL <Crop> <Price> | CROP LOSS PETITION',
      ],
      outputs_and_automation: [
        'TNAU Disease Diagnosis + Safe Organic/Chemical Spray Dosage',
        'Local Pincode Tractor/Harvester Operators + Today Mandi Rates + SDRF Crop Relief',
      ],
    },
  ],
  session_keepalive_engine: {
    cadence_hours: 12,
    safe_window_guard: 'Sends strictly between 12h and 23h40m after last inbound message so Meta 24h window stays free and continuous when user taps any 1-tap button.',
    commands: ['PULSE', 'PAUSE PULSE', 'START PULSE', 'PULSE 12H'],
  },
};

function parseReminderDue(text = '') {
  const lower = String(text || '').toLowerCase();
  const now = new Date();
  let repeat = 'once';
  if (/\bevery\s+day\b|\bdaily\b|தினமும்/i.test(lower)) repeat = 'daily';
  else if (/\bevery\s+month\b|\bmonthly\b|மாதா/i.test(lower)) repeat = 'monthly';

  const hrsMatch = lower.match(/\bin\s+(\d+)\s*(?:hr|hrs|hour|hours)\b/);
  if (hrsMatch) {
    return { dueAt: new Date(now.getTime() + Number(hrsMatch[1]) * 3600000), repeat };
  }
  const minsMatch = lower.match(/\bin\s+(\d+)\s*(?:min|mins|minute|minutes)\b/);
  if (minsMatch) {
    return { dueAt: new Date(now.getTime() + Number(minsMatch[1]) * 60000), repeat };
  }
  if (lower.includes('tomorrow') || lower.includes('நாளை')) {
    const d = new Date(now.getTime() + 24 * 3600000);
    return { dueAt: d, repeat };
  }
  if (lower.includes('evening') || lower.includes('tonight') || lower.includes('மாலை') || lower.includes('இரவு')) {
    return { dueAt: new Date(now.getTime() + 6 * 3600000), repeat };
  }
  // Default: 12 hours ahead so morning/same-day reminders trigger smoothly
  return { dueAt: new Date(now.getTime() + 12 * 3600000), repeat };
}

async function resolveFamilyId(clean10) {
  if (!clean10) return null;
  const r = await pool.query(`SELECT id FROM families WHERE head_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] }));
  return r.rows[0]?.id || null;
}

async function recordLedgerEntry({
  phone,
  hub_scope = 'family',
  entry_type = 'expense',
  category = 'general',
  party_name = null,
  amount = 0,
  note = '',
}) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10) throw new Error('Valid 10-digit phone is required');
  const numAmt = Number(amount);
  if (!Number.isFinite(numAmt) || numAmt < 0) throw new Error('Valid positive amount is required');

  const familyId = await resolveFamilyId(clean10);
  const cleanHub = ['family', 'student', 'agriculture', 'entrepreneur'].includes(hub_scope) ? hub_scope : 'family';
  const cleanType = ['expense', 'income', 'udhaar_give', 'udhaar_paid', 'shg_saving'].includes(entry_type) ? entry_type : 'expense';

  const ins = await pool.query(
    `INSERT INTO family_ledger (phone, family_id, hub_scope, entry_type, category, party_name, amount, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [clean10, familyId, cleanHub, cleanType, String(category || 'general').slice(0, 60), party_name ? String(party_name).slice(0, 80) : null, numAmt, String(note || '').slice(0, 240)]
  );
  const summary = await getLedgerSummary(clean10);
  return { entry: ins.rows[0], summary };
}

async function getLedgerSummary(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;

  const [aggRes, udhaarRes, recentRes] = await Promise.all([
    pool.query(
      `SELECT hub_scope, entry_type, COALESCE(SUM(amount), 0) AS total
       FROM family_ledger
       WHERE phone = $1 AND created_at >= DATE_TRUNC('month', NOW())
       GROUP BY hub_scope, entry_type`,
      [clean10]
    ),
    pool.query(
      `SELECT COALESCE(party_name, 'Customer') AS party_name,
              COALESCE(SUM(CASE WHEN entry_type = 'udhaar_give' THEN amount WHEN entry_type = 'udhaar_paid' THEN -amount ELSE 0 END), 0) AS balance
       FROM family_ledger
       WHERE phone = $1 AND entry_type IN ('udhaar_give', 'udhaar_paid')
       GROUP BY COALESCE(party_name, 'Customer')
       HAVING COALESCE(SUM(CASE WHEN entry_type = 'udhaar_give' THEN amount WHEN entry_type = 'udhaar_paid' THEN -amount ELSE 0 END), 0) > 0
       ORDER BY balance DESC LIMIT 10`,
      [clean10]
    ),
    pool.query(
      `SELECT id, hub_scope, entry_type, category, party_name, amount, note, created_at
       FROM family_ledger
       WHERE phone = $1
       ORDER BY created_at DESC LIMIT 15`,
      [clean10]
    ),
  ]);

  let famExpense = 0;
  let famIncome = 0;
  let bizSales = 0;
  let bizExpense = 0;
  let shgSaved = 0;

  for (const r of aggRes.rows) {
    const val = Number(r.total || 0);
    if (r.hub_scope === 'entrepreneur') {
      if (r.entry_type === 'income') bizSales += val;
      else if (r.entry_type === 'expense') bizExpense += val;
      else if (r.entry_type === 'shg_saving') shgSaved += val;
    } else {
      if (r.entry_type === 'income') famIncome += val;
      else if (r.entry_type === 'expense') famExpense += val;
      else if (r.entry_type === 'shg_saving') shgSaved += val;
    }
  }

  const udhaarParties = udhaarRes.rows.map((u) => ({ party_name: u.party_name, balance: Number(u.balance) }));
  const pendingUdhaar = udhaarParties.reduce((s, u) => s + u.balance, 0);

  return {
    family_month_income: famIncome,
    family_month_expense: famExpense,
    family_net: famIncome - famExpense,
    biz_month_sales: bizSales,
    biz_month_expense: bizExpense,
    biz_net_profit: bizSales - bizExpense,
    shg_month_savings: shgSaved,
    pending_udhaar_total: pendingUdhaar,
    udhaar_parties: udhaarParties,
    recent_entries: recentRes.rows,
  };
}

async function createReminder({ phone, hub_scope = 'family', title, due_at = null, repeat_rule = 'once' }) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10 || !title || !String(title).trim()) {
    throw new Error('phone and reminder title are required');
  }
  const familyId = await resolveFamilyId(clean10);
  const parsed = parseReminderDue(title);
  const effDue = due_at ? new Date(due_at) : parsed.dueAt;
  const effRepeat = ['once', 'daily', 'monthly'].includes(repeat_rule) ? repeat_rule : parsed.repeat;

  const ins = await pool.query(
    `INSERT INTO family_reminders (phone, family_id, hub_scope, title, due_at, repeat_rule)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [clean10, familyId, hub_scope || 'family', String(title).trim().slice(0, 180), effDue.toISOString(), effRepeat]
  );
  const all = await getReminders(clean10);
  return { reminder: ins.rows[0], ...all };
}

async function getReminders(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return { reminders: [], pending_count: 0 };
  const r = await pool.query(
    `SELECT * FROM family_reminders WHERE phone = $1 ORDER BY completed ASC, due_at ASC LIMIT 25`,
    [clean10]
  );
  return {
    reminders: r.rows,
    pending_count: r.rows.filter((x) => !x.completed).length,
  };
}

async function completeReminder(id) {
  const r = await pool.query(
    `UPDATE family_reminders SET completed = TRUE, sent = TRUE WHERE id = $1 RETURNING *`,
    [id]
  );
  return r.rows[0] || null;
}

async function generateGstInvoiceAndUpi({
  phone = '',
  seller_name = 'AISOLOGY Merchant',
  item_title = 'Goods / Service',
  qty = 1,
  unit_price = 0,
  gst_pct = 0,
  upi_id = '',
  customer_name = 'Walk-in Customer',
  record_sale = false,
}) {
  const { clean10 } = normalizePhone(phone);
  const cleanQty = Math.max(1, Number(qty) || 1);
  const cleanPrice = Math.max(0, Number(unit_price) || 0);
  const cleanGst = Math.max(0, Math.min(28, Number(gst_pct) || 0));

  const subtotal = Math.round(cleanQty * cleanPrice * 100) / 100;
  const gstAmount = Math.round(subtotal * (cleanGst / 100) * 100) / 100;
  const grandTotal = Math.round((subtotal + gstAmount) * 100) / 100;

  let effUpi = upi_id;
  let effSeller = seller_name;
  if ((!effUpi || effSeller === 'AISOLOGY Merchant') && clean10) {
    const pRes = await pool.query(
      `SELECT full_name, upi_id FROM profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`,
      [clean10]
    ).catch(() => ({ rows: [] }));
    if (pRes.rows[0]?.upi_id && !effUpi) effUpi = pRes.rows[0].upi_id;
    if (pRes.rows[0]?.full_name && effSeller === 'AISOLOGY Merchant') effSeller = pRes.rows[0].full_name;
  }
  if (!effUpi && clean10) effUpi = `${clean10}@upi`;
  const invoiceNo = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`;
  const upiLink = effUpi
    ? `upi://pay?pa=${encodeURIComponent(effUpi)}&pn=${encodeURIComponent(effSeller)}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoiceNo)}`
    : null;

  if (record_sale && clean10 && grandTotal > 0) {
    await recordLedgerEntry({
      phone: clean10,
      hub_scope: 'entrepreneur',
      entry_type: 'income',
      category: 'invoice_sale',
      party_name: customer_name,
      amount: grandTotal,
      note: `${invoiceNo}: ${cleanQty}x ${item_title}`,
    }).catch(() => {});
  }

  return {
    invoice_no: invoiceNo,
    seller_name: effSeller,
    customer_name,
    item_title,
    qty: cleanQty,
    unit_price: cleanPrice,
    subtotal,
    gst_pct: cleanGst,
    cgst: Math.round((gstAmount / 2) * 100) / 100,
    sgst: Math.round((gstAmount / 2) * 100) / 100,
    gst_total: gstAmount,
    grand_total: grandTotal,
    upi_id: effUpi || null,
    upi_link: upiLink,
  };
}

async function fetchTargetedQuizQuestion(topicOrExam = '') {
  const raw = String(topicOrExam || '').trim().toLowerCase();
  try {
    let sql = `SELECT id, subject, exam_category, question_text, question_text_ta, options, correct_option, explanation, explanation_ta FROM public.edu_question_bank`;
    const params = [];
    if (raw) {
      params.push(`%${raw}%`);
      sql += ` WHERE LOWER(COALESCE(subject,'')) LIKE $1 OR LOWER(COALESCE(exam_category,'')) LIKE $1 OR LOWER(COALESCE(topic,'')) LIKE $1`;
    }
    sql += ` OFFSET floor(random() * GREATEST(1, (SELECT LEAST(count(*), 250) FROM public.edu_question_bank`;
    if (raw) {
      sql += ` WHERE LOWER(COALESCE(subject,'')) LIKE $1 OR LOWER(COALESCE(exam_category,'')) LIKE $1 OR LOWER(COALESCE(topic,'')) LIKE $1`;
    }
    sql += `))) LIMIT 1`;

    let r = await pool.query(sql, params);
    if (r.rows.length === 0 && raw) {
      r = await pool.query(
        `SELECT id, subject, exam_category, question_text, question_text_ta, options, correct_option, explanation, explanation_ta
         FROM public.edu_question_bank OFFSET floor(random() * 100) LIMIT 1`
      );
    }
    if (r.rows[0]) return r.rows[0];
  } catch (_) {}

  return {
    id: 'fallback_q1',
    subject: 'Tamil Nadu & Science',
    exam_category: topicOrExam ? topicOrExam.toUpperCase() : 'TNPSC / NEET',
    question_text: 'Which Article / Order locks Tamil Nadu non-subdivision Patta transfer fee at ₹0?',
    question_text_ta: 'தமிழ்நாட்டில் உட்பிரிவு இல்லாத பட்டா மாற்றத்திற்கு ₹0 அரசு கட்டணம் நிர்ணயிக்கும் வருவாய் ஆணை எது?',
    options: { A: 'RSO 31', B: 'Article 370', C: 'Section 144', D: 'GST Act' },
    correct_option: 'A',
    explanation_ta: 'வருவாய் நிலை ஆணை (RSO 31) படி உட்பிரிவு இல்லாத பட்டா மாற்றம் ₹0 (உட்பிரிவு ₹60).',
  };
}

async function awardStudentQuizXp(rawPhone, xpGain = 15) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;
  try {
    const res = await pool.query(
      `INSERT INTO public.gameo_balances (user_id, testo_points, farm_points, nitro_balance)
       VALUES ($1, $2, 100, 0)
       ON CONFLICT (user_id) DO UPDATE SET
         testo_points = public.gameo_balances.testo_points + EXCLUDED.testo_points,
         updated_at = NOW()
       RETURNING testo_points, farm_points`,
      [clean10, Number(xpGain) || 15]
    );
    return res.rows[0];
  } catch (_) {
    return null;
  }
}

async function getStudentProgressAndCutoff(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;

  const [balRes, lmsRes, qRes] = await Promise.all([
    pool.query(`SELECT testo_points, farm_points FROM public.gameo_balances WHERE user_id = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE is_day_completed) AS days_done, COALESCE(SUM(earned_xp), 0) AS lms_xp, COALESCE(AVG(test_score), 0) AS avg_score
       FROM public.tuto_student_day_progress WHERE user_phone LIKE $1 OR user_id = $2`,
      [`%${clean10}%`, clean10]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT COUNT(*) AS ai_doubts FROM sia_query_logs WHERE phone = $1 AND active_hub = 'student'`,
      [clean10]
    ).catch(() => ({ rows: [] })),
  ]);

  const testoPoints = Number(balRes.rows[0]?.testo_points ?? 100);
  const daysDone = Number(lmsRes.rows[0]?.days_done ?? 0);
  const lmsXp = Number(lmsRes.rows[0]?.lms_xp ?? 0);
  const aiDoubts = Number(qRes.rows[0]?.ai_doubts ?? 0);

  return {
    testo_points: testoPoints,
    lms_days_completed: daysDone,
    lms_xp: lmsXp,
    total_xp: testoPoints + lmsXp,
    ai_doubts_solved: aiDoubts,
    avg_test_score: Math.round(Number(lmsRes.rows[0]?.avg_score ?? 0)),
  };
}

function evaluateMarksCutoff({ score = 0, stream = 'tnea', community = 'BC' } = {}) {
  const val = Number(score) || 0;
  const st = String(stream || 'tnea').toLowerCase();
  const comm = String(community || 'BC').toUpperCase();

  if (st.includes('neet') || val > 200 && val <= 720) {
    let tier = 'Govt Allied Health / Veterinary / Agri / B.Sc Nursing (TNAU/TANUVAS)';
    if (val >= 585) tier = 'Tamil Nadu Govt Medical College MBBS (Top Tier + CMC/Madras/Stanley zone)';
    else if (val >= 460 && ['SC', 'SCA', 'ST'].includes(comm)) tier = 'TN Govt MBBS / Dental (SC/ST Category Zone)';
    else if (val >= 370) tier = 'TN Govt MBBS via 7.5% Govt School Quota OR Private Self-Financing MBBS / Govt BDS';
    return {
      exam: 'NEET UG (/720)',
      score: val,
      community: comm,
      band_recommendation: tier,
      scholarships_hint: 'Check 7.5% Govt School Reservation (100% Tuition + Hostel Free) + Post-Matric SC/ST/BC Waiver.',
      portal: 'https://tnmedicalselection.net',
    };
  }

  if (st.includes('tnpsc')) {
    const band = val >= 165
      ? 'Strong Zone for Typist / VAO / Junior Assistant (TNPSC Group IV)'
      : val >= 145
        ? 'Borderline — Focus on General Tamil (Part A 100 Qs) + Unit 8/9 in AISOLOGY TestO!'
        : 'Foundation Stage — Target Daily 25 TestO MCQs + Samacheer 6th–10th Revision.';
    return {
      exam: 'TNPSC Group II / IV (out of 200 Qs)',
      score: val,
      community: comm,
      band_recommendation: band,
      scholarships_hint: 'Free Naan Mudhalvan / district library TNPSC coaching centers available in every TN district.',
      portal: 'https://www.tnpsc.gov.in',
    };
  }

  // Default: TNEA Engineering Cutoff (/200)
  const clamped = Math.min(200, Math.max(0, val));
  let tier = 'Polytechnic Lateral / Govt Arts & Science (tngasa.in) / Skill Training';
  if (clamped >= 191) tier = 'Top Autonomous Tier: CEG Anna Univ, MIT, PSG Tech, SSN, CIT, GCE Salem/Coimbatore';
  else if (clamped >= 170) tier = 'Strong Govt & Aided Engg: Anna Univ Regional / Alagappa / TCE / Kumaraguru / Sri Krishna';
  else if (clamped >= 140) tier = 'Good Private Engg (CSE/ECE/IT) + Eligible for 7.5% Govt School / First Graduate Waiver';

  return {
    exam: 'TN TNEA Engineering Cutoff (/200)',
    score: clamped,
    community: comm,
    band_recommendation: tier,
    scholarships_hint: 'Apply First Graduate Certificate (₹60 e-Sevai), Pudhumai Penn / Tamil Pudhalvan (₹1,000/mo), & 7.5% Govt School Quota.',
    portal: 'https://www.tneaonline.org',
  };
}

async function getPulseStatus(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;
  const [profRes, pulseRes] = await Promise.all([
    pool.query(
      `SELECT wa_pulse_enabled, wa_pulse_interval_hours, last_whatsapp_inbound_at, last_wa_checkin_sent_at, wa_checkin_count, active_hub
       FROM profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT id, active_hub, slot_label, responded, response_action, sent_at, responded_at
       FROM wa_session_pulses WHERE phone = $1 ORDER BY sent_at DESC LIMIT 5`,
      [clean10]
    ).catch(() => ({ rows: [] })),
  ]);

  const prof = profRes.rows[0] || {};
  const enabled = prof.wa_pulse_enabled !== false;
  const intervalHours = Math.max(6, Math.min(22, Number(prof.wa_pulse_interval_hours) || 12));
  const lastIn = prof.last_whatsapp_inbound_at ? new Date(prof.last_whatsapp_inbound_at) : null;
  const lastSent = prof.last_wa_checkin_sent_at ? new Date(prof.last_wa_checkin_sent_at) : null;
  const nowMs = Date.now();
  const windowExpiresAt = lastIn ? new Date(lastIn.getTime() + 24 * 3600000) : null;
  const secsLeft = windowExpiresAt ? Math.max(0, Math.floor((windowExpiresAt.getTime() - nowMs) / 1000)) : 0;
  const alreadyPrompted = Boolean(lastIn && lastSent && lastSent.getTime() >= lastIn.getTime());
  const nextDueAt = lastIn && enabled && secsLeft > 0 && !alreadyPrompted
    ? new Date(lastIn.getTime() + intervalHours * 3600000)
    : null;

  return {
    enabled,
    interval_hours: intervalHours,
    window_open: secsLeft > 0,
    seconds_remaining_in_24h: secsLeft,
    last_whatsapp_inbound_at: lastIn ? lastIn.toISOString() : null,
    last_wa_checkin_sent_at: lastSent ? lastSent.toISOString() : null,
    prompt_sent_in_current_cycle: alreadyPrompted,
    next_checkin_due_at: nextDueAt ? nextDueAt.toISOString() : null,
    checkin_count: Number(prof.wa_checkin_count || 0),
    responded_count: (pulseRes.rows || []).filter((x) => x.responded).length,
    recent_pulses: pulseRes.rows || [],
  };
}

async function updatePulseConfig({ phone, enabled, interval_hours } = {}) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10) throw new Error('Valid 10-digit phone required');
  const cleanInterval = interval_hours !== undefined ? Math.max(6, Math.min(22, Number(interval_hours) || 12)) : null;
  await pool.query(
    `UPDATE profiles
     SET wa_pulse_enabled = COALESCE($2, wa_pulse_enabled),
         wa_pulse_interval_hours = COALESCE($3, wa_pulse_interval_hours),
         updated_at = NOW()
     WHERE phone = $1 OR whatsapp = $1`,
    [clean10, typeof enabled === 'boolean' ? enabled : null, cleanInterval]
  );
  return getPulseStatus(clean10);
}

async function markPulseResponded(rawPhone, actionTag = 'message') {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return false;
  try {
    const r = await pool.query(
      `WITH latest AS (
         SELECT id FROM wa_session_pulses
         WHERE phone = $1 AND responded = FALSE
         ORDER BY sent_at DESC LIMIT 1
       )
       UPDATE wa_session_pulses p
       SET responded = TRUE, response_action = $2, responded_at = NOW()
       FROM latest WHERE p.id = latest.id
       RETURNING p.id`,
      [clean10, String(actionTag || 'reply').slice(0, 60)]
    );
    return r.rowCount > 0;
  } catch (_) {
    return false;
  }
}

function build12HourCheckInCard(overview, nowDate = new Date()) {
  const hub = overview?.active_hub || overview?.profile?.active_hub || 'family';
  const loc = overview?.geo?.village || overview?.geo?.district || 'Tamil Nadu';
  const pin = overview?.geo?.pincode || '';
  const l = overview?.ledger || {};
  const sp = overview?.student_progress || {};
  const pendingRems = Number(overview?.pending_reminders_count || 0);
  const istHour = (nowDate.getUTCHours() + 5.5) % 24;
  const isMorning = istHour >= 5 && istHour < 15;
  const slotLabel = isMorning ? 'morning_12h' : 'evening_12h';
  const slotTitle = isMorning ? '☀️ Morning' : '🌙 Evening';

  let message = '';
  let buttons = [];

  if (hub === 'student') {
    message =
      `${slotTitle} *Student Boost Check-In (${loc})*\n` +
      `🏆 Total XP: *${sp.total_xp || 100} pts* • Doubts Solved: *${sp.ai_doubts_solved || 0}*\n\n` +
      `⚡ Quick 10-second task: Answer 1 NEET/TNPSC/Samacheer Q (*+15 XP*), upload a homework photo, or tap *+5 Streak XP* to keep your AISOLOGY 24h tutor session active!\n\n` +
      `_💡 Reply PAUSE PULSE anytime to mute 12h check-ins._`;
    buttons = [
      { id: 'act_stu_quiz', title: '🧠 Quiz (+15 XP)' },
      { id: 'act_pulse_checkin', title: '✅ +5 Streak XP' },
      { id: 'act_stu_progress', title: '📊 My XP & Rank' },
    ];
  } else if (hub === 'entrepreneur') {
    message =
      `${slotTitle} *Shop Khata & Business Pulse (${loc})*\n` +
      `💼 Month Sales: *₹${l.biz_month_sales || 0}* • Profit: *₹${l.biz_net_profit || 0}* • Udhaar Due: *₹${l.pending_udhaar_total || 0}*\n\n` +
      `Quick 1-tap action: Record a cash sale / Udhaar collection, create a GST + UPI Pay bill, or tap *Shop Active* to keep instant alerts running!\n` +
      `_Shortcut: SALE <Item> <₹> or UDHAAR <Name> <₹>_\n\n` +
      `_💡 Reply PAUSE PULSE anytime to mute 12h check-ins._`;
    buttons = [
      { id: 'form_expense', title: '💰 + Sale/Khata' },
      { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' },
      { id: 'act_pulse_checkin', title: '✅ Shop Active' },
    ];
  } else if (hub === 'agriculture') {
    message =
      `${slotTitle} *Farmer 12h Field Pulse (${loc}${pin ? ' ' + pin : ''})*\n` +
      `🌾 Today TN Mandi Snapshot: Ponni ₹2,850 • Turmeric ₹14,200 • Coconut ₹18,500/1k\n\n` +
      `Check live crop rates, book a nearby zero-middleman RentO tractor, send a crop leaf photo for TNAU cure, or tap *Farm Active* below:\n\n` +
      `_💡 Reply PAUSE PULSE anytime to mute 12h check-ins._`;
    buttons = [
      { id: 'act_agri_mandi', title: '📊 Mandi Rates' },
      { id: 'act_agri_rento', title: '🚜 Book Tractor' },
      { id: 'act_pulse_checkin', title: '✅ Farm Active' },
    ];
  } else {
    message =
      `${slotTitle} *Family 360° Check-In (${loc})*\n` +
      `💰 Month In *₹${l.family_month_income || 0}* • Out *₹${l.family_month_expense || 0}*` +
      (pendingRems ? ` • ⏰ *${pendingRems}* pending reminder(s)` : '') +
      `\n\nTap *Log ₹ Spend* for any quick family/grocery spend, tap *Daily Pulse* for today's TNeGA & civic brief, or open your full *360° Brief* (keeps AISOLOGY instant alerts active 24h!):\n` +
      `_Shortcut: SPENT Groceries 250_\n\n` +
      `_💡 Reply PAUSE PULSE anytime to mute 12h check-ins._`;
    buttons = [
      { id: 'form_expense', title: '💸 Log ₹ Spend' },
      { id: 'act_pulse_checkin', title: '✅ Daily Pulse' },
      { id: 'act_360_digest', title: '🌅 360° Brief' },
    ];
  }

  return { active_hub: hub, slot_label: slotLabel, message, buttons };
}

async function send12HourCheckInForPhone(rawPhone, { toWhatsapp = null } = {}) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) throw new Error('Valid 10-digit phone required');
  const overview = await build360Overview(clean10);
  const card = build12HourCheckInCard(overview);
  const waTarget = toWhatsapp || overview?.profile?.whatsapp || `91${clean10}`;
  const lastTs = overview?.profile?.last_whatsapp_inbound_at
    ? new Date(overview.profile.last_whatsapp_inbound_at).getTime()
    : 0;
  const windowOpen = lastTs > 0 && Date.now() - lastTs <= (23 * 60 + 40) * 60 * 1000;

  let waOut = { success: false };
  let waitQueued = false;
  if (windowOpen) {
    waOut = await sendInteractiveButtons(waTarget, card.message, card.buttons).catch(() => ({ success: false }));
  } else {
    await require('./waMissedQueueService')
      .enqueueOrSendWhatsApp({
        phone: clean10,
        toWa: waTarget,
        category: 'WAKEUP_PULSE',
        title: `12h Session Check-In (${card.slot_label})`,
        body: card.message.slice(0, 500),
        forceQueue: true,
      })
      .then(() => {
        waitQueued = true;
      })
      .catch(() => {});
  }

  const pulseIns = await pool.query(
    `INSERT INTO wa_session_pulses (phone, active_hub, slot_label, question_text)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [clean10, card.active_hub, card.slot_label, card.message.slice(0, 600)]
  ).catch(() => ({ rows: [] }));

  await pool.query(
    `UPDATE profiles
     SET last_wa_checkin_sent_at = NOW(),
         wa_checkin_count = COALESCE(wa_checkin_count, 0) + 1,
         updated_at = NOW()
     WHERE phone = $1 OR whatsapp = $1`,
    [clean10]
  ).catch(() => {});

  return {
    phone: clean10,
    pulse_id: pulseIns.rows[0]?.id || null,
    active_hub: card.active_hub,
    slot_label: card.slot_label,
    sent: Boolean(waOut?.success),
    queued: waitQueued,
    buttons: card.buttons,
    preview: card.message,
  };
}

async function build360Overview(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;

  const [hub, ledger, remindersData, studentProgress, vault, petRes, pulseStatus, hourlySchedule, nearbyBusinesses, staffAuthority] = await Promise.all([
    getFamilyHub(clean10).catch(() => null),
    getLedgerSummary(clean10).catch(() => null),
    getReminders(clean10).catch(() => ({ reminders: [], pending_count: 0 })),
    getStudentProgressAndCutoff(clean10).catch(() => null),
    getFamilyVault(clean10).catch(() => []),
    pool.query(`SELECT id, subject, tier_id, authority_name, status, created_at FROM citizen_petitions WHERE phone = $1 ORDER BY created_at DESC LIMIT 5`, [clean10]).catch(() => ({ rows: [] })),
    getPulseStatus(clean10).catch(() => null),
    getFamilyHourlySchedule(clean10).catch(() => null),
    discoverNearbyBusinesses({ viewerPhone: clean10, limit: 8 }).catch(() => []),
    getStaffAuthority(clean10).catch(() => null),
  ]);

  let authority = null;
  if (hub?.geo?.pincode) {
    authority = await resolveAuthorityAndReps({
      pincode: hub.geo.pincode,
      district: hub.geo.district,
      query: hub.geo.taluk || hub.geo.village || '',
    }).catch(() => null);
  }

  return {
    phone: clean10,
    profile: hub?.profile || null,
    geo: hub?.geo || null,
    active_hub: hub?.active_hub || 'family',
    members: hub?.members || [],
    local_services: hub?.local_services || {},
    authority: authority
      ? {
          collector: authority.collector,
          mla: authority.mla,
          mp: authority.mp,
        }
      : null,
    ledger: ledger || {
      family_month_income: 0,
      family_month_expense: 0,
      family_net: 0,
      biz_month_sales: 0,
      biz_month_expense: 0,
      biz_net_profit: 0,
      pending_udhaar_total: 0,
      udhaar_parties: [],
      recent_entries: [],
    },
    reminders: remindersData?.reminders || [],
    pending_reminders_count: remindersData?.pending_count || 0,
    student_progress: studentProgress || { testo_points: 100, total_xp: 100, lms_days_completed: 0, ai_doubts_solved: 0 },
    vault_count: (vault || []).length,
    petitions_count: (petRes.rows || []).length,
    recent_petitions: petRes.rows || [],
    wa_session_pulse: pulseStatus,
    hourly_schedule_summary: hourlySchedule
      ? {
          mode: hourlySchedule.mode,
          current_ist_hour: hourlySchedule.current_ist_hour,
          current_ist_time: hourlySchedule.current_ist_time,
          enabled_slots: hourlySchedule.enabled_slots,
          sent_today: hourlySchedule.sent_today,
          acknowledged_today: hourlySchedule.acknowledged_today,
          engagement_rate_pct: hourlySchedule.engagement_rate_pct,
        }
      : null,
    nearby_businesses: nearbyBusinesses || [],
    staff_authority: staffAuthority || { is_staff: false, is_app_admin: false },
  };
}

function format360DigestWhatsApp(overview) {
  if (!overview) return 'Send your 6-digit pincode to activate your 360° AISOLOGY Family Dashboard!';
  const loc = overview.geo?.pincode ? `${overview.geo.village || overview.geo.district} (${overview.geo.pincode})` : 'Tamil Nadu';
  const l = overview.ledger || {};
  const sp = overview.student_progress || {};
  const remLines = (overview.reminders || [])
    .filter((r) => !r.completed)
    .slice(0, 3)
    .map((r, i) => `  ${i + 1}. ⏰ ${r.title}`)
    .join('\n');

  const mlaTxt = overview.authority?.mla
    ? `🏛️ MLA: *${overview.authority.mla.mla_name_en}* | Collector: ${overview.authority?.collector?.email || ''}`
    : '';

  return (
    `🌅 *AISOLOGY 360° Live Family & Biz Brief*\n` +
    `👤 *${overview.profile?.full_name || overview.phone}* • 📍 ${loc}\n\n` +
    `👨‍👩‍👧 *Family CRM:* ${overview.members.length || 1} Profiles • 🔐 Vault: ${overview.vault_count} • 📜 Petitions: ${overview.petitions_count}\n` +
    `💰 *Family Month:* In ₹${l.family_month_income || 0} | Out ₹${l.family_month_expense || 0}\n` +
    `🎓 *Student XP:* *${sp.total_xp || 100} pts* (${sp.ai_doubts_solved || 0} doubts solved)\n` +
    `💼 *Biz Khata:* Sales ₹${l.biz_month_sales || 0} | Profit ₹${l.biz_net_profit || 0} | Udhaar Due ₹${l.pending_udhaar_total || 0}\n` +
    (remLines ? `\n📌 *Pending Reminders (${overview.pending_reminders_count}):*\n${remLines}\n` : `\n📌 _Send *REMIND Pay EB tomorrow* anytime to set auto-alerts._\n`) +
    (mlaTxt ? `\n${mlaTxt}` : '')
  );
}

let _schedulerHandle = null;
let _tickBusy = false;
let _pulseTickBusy = false;

async function process12HourSessionPulsesTick() {
  if (_pulseTickBusy) return { checked: 0, sent: 0 };
  _pulseTickBusy = true;
  let sentCount = 0;
  try {
    const pulseLimit = Math.max(10, Math.min(500, parseInt(process.env.WA_PULSE_BATCH_LIMIT || '100', 10)));
    const skipIfTelegram = process.env.WA_SKIP_PULSE_IF_FREE_CHANNEL !== 'false';
    const dueRes = await pool.query(
      `SELECT p.phone,
              COALESCE(NULLIF(p.whatsapp, ''), p.phone) AS target_wa
       FROM profiles p
       WHERE COALESCE(p.wa_pulse_enabled, TRUE) = TRUE
         AND p.last_whatsapp_inbound_at IS NOT NULL
         AND p.last_whatsapp_inbound_at <= NOW() - (GREATEST(6, LEAST(22, COALESCE(p.wa_pulse_interval_hours, 12))) * INTERVAL '1 hour')
         AND p.last_whatsapp_inbound_at >= NOW() - INTERVAL '23 hours 40 minutes'
         AND (p.last_wa_checkin_sent_at IS NULL OR p.last_wa_checkin_sent_at < p.last_whatsapp_inbound_at)
         AND LENGTH(REGEXP_REPLACE(COALESCE(p.whatsapp, p.phone, ''), '\\D', '', 'g')) >= 10
         ${skipIfTelegram ? "AND COALESCE(p.telegram_chat_id, '') = ''" : ''}
       ORDER BY p.last_whatsapp_inbound_at ASC
       LIMIT $1`,
      [pulseLimit]
    );

    for (const row of dueRes.rows) {
      const res = await send12HourCheckInForPhone(row.phone, { toWhatsapp: row.target_wa }).catch(() => ({ sent: false }));
      if (res?.sent) sentCount += 1;
    }
    return { checked: dueRes.rows.length, sent: sentCount };
  } catch (err) {
    console.warn('[12H WA PULSE TICK WARN]', err.message);
    return { checked: 0, sent: sentCount };
  } finally {
    _pulseTickBusy = false;
  }
}

async function processScheduledRemindersTick() {
  if (_tickBusy) return { checked: 0, sent: 0 };
  _tickBusy = true;
  let sentCount = 0;
  try {
    const reminderLimit = Math.max(10, Math.min(500, parseInt(process.env.WA_REMINDER_BATCH_LIMIT || '100', 10)));
    const dueRes = await pool.query(
      `SELECT DISTINCT ON (r.id) r.id, r.phone, r.title, r.repeat_rule, r.due_at, p.last_whatsapp_inbound_at, p.telegram_chat_id
       FROM family_reminders r
       LEFT JOIN profiles p ON (p.phone = r.phone OR p.whatsapp = r.phone)
       WHERE r.sent = FALSE
         AND r.completed = FALSE
         AND r.due_at <= NOW()
       ORDER BY r.id, p.last_whatsapp_inbound_at DESC NULLS LAST
       LIMIT $1`,
      [reminderLimit]
    );

    const WINDOW_MS = (23 * 60 + 40) * 60 * 1000;
    for (const rem of dueRes.rows) {
      const lastTs = rem.last_whatsapp_inbound_at ? new Date(rem.last_whatsapp_inbound_at).getTime() : 0;
      const windowOpen = lastTs > 0 && Date.now() - lastTs <= WINDOW_MS;
      let waOut = { success: false };

      // Zero-Waste Priority 1: Deliver free via Telegram if user has linked Telegram
      if (rem.telegram_chat_id) {
        const tgOut = await require('./telegramBotService')
          .tryDeliverFreeTelegramAlert(rem.phone, `AISOLOGY Reminder`, `📌 *${rem.title}*\n🔁 Repeat: ${rem.repeat_rule || 'once'}`)
          .catch(() => ({ sent: false }));
        if (tgOut?.sent) {
          waOut = { success: true };
        }
      }

      if (!waOut.success && windowOpen) {
        const msg =
          `⏰ *AISOLOGY Automated Reminder Alert*\n\n` +
          `📌 *${rem.title}*\n` +
          `🔁 Repeat: ${rem.repeat_rule || 'once'}\n\n` +
          `_Tap below to mark complete or open your 360° Brief._`;
        waOut = await sendInteractiveButtons(rem.phone, msg, [
          { id: `rem_done_${rem.id}`, title: '✅ Mark Done' },
          { id: 'act_360_digest', title: '🌅 360° Brief' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ]).catch(() => ({ success: false }));
      } else {
        const qRes = await require('./waMissedQueueService')
          .enqueueOrSendWhatsApp({
            phone: rem.phone,
            category: 'REMINDER',
            title: rem.title,
            body: `Scheduled AISOLOGY reminder triggered while session paused. Send WAKEUP to deliver all updates in sequence order.`,
            forceQueue: true,
          })
          .catch(() => null);
        waOut = { success: Boolean(qRes?.queued) };
      }

      if (rem.repeat_rule === 'daily') {
        await pool.query(`UPDATE family_reminders SET due_at = due_at + INTERVAL '1 day', sent = FALSE WHERE id = $1`, [rem.id]);
      } else if (rem.repeat_rule === 'monthly') {
        await pool.query(`UPDATE family_reminders SET due_at = due_at + INTERVAL '1 month', sent = FALSE WHERE id = $1`, [rem.id]);
      } else {
        await pool.query(`UPDATE family_reminders SET sent = TRUE WHERE id = $1`, [rem.id]);
      }
      if (waOut?.success) sentCount += 1;
    }
    return { checked: dueRes.rows.length, sent: sentCount };
  } catch (err) {
    console.warn('[AUTOBOT REMINDER TICK WARN]', err.message);
    return { checked: 0, sent: sentCount };
  } finally {
    _tickBusy = false;
  }
}

let _lastEduCaRunDate = '';

async function maybeGenerateDailyEduFeedTick() {
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const istDate = istNow.toISOString().slice(0, 10);
  const istMins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  if (_lastEduCaRunDate === istDate || istMins < 330) return;
  _lastEduCaRunDate = istDate;
  try {
    await require('./currentAffairsService').generateDailyCurrentAffairsForToday();
  } catch (err) {
    console.warn('[EDU DAILY CA CRON WARN]', err.message);
  }
}

function startAutoBotScheduler(intervalMs = parseInt(process.env.WA_SCHEDULER_INTERVAL_MS || String(5 * 60 * 1000), 10)) {
  if (_schedulerHandle) return _schedulerHandle;
  const dailyMaxPerRun = Math.max(50, Math.min(2000, parseInt(process.env.WA_DAILY_MAX_PER_RUN || '400', 10)));
  _schedulerHandle = setInterval(() => {
    processScheduledRemindersTick().catch(() => {});
    process12HourSessionPulsesTick().catch(() => {});
    executeDailyBatchForUserBase({ triggerSource: 'cron_tick', maxPerRun: dailyMaxPerRun, includeAdminDigest: true }).catch(() => {});
    maybeGenerateDailyEduFeedTick().catch(() => {});
    require('./tutoAdminReminderService').sendOneDayBeforeMissingVideoAlerts({ respectActiveWindow: true }).catch(() => {});
    require('./tutoAdminReminderService').sendOneDayBeforeTestoAlerts({ respectActiveWindow: true }).catch(() => {});
    if (process.env.ENABLE_TG_HOURLY_STUDY_ALERTS === 'true') {
      require('./telegramStudyAlertEngine').runClassWiseTelegramStudyAlertsTick().catch(() => {});
    }
    require('./parentReportService').processWeeklyParentReportsTick().catch(() => {});
  }, intervalMs);
  if (typeof _schedulerHandle.unref === 'function') {
    _schedulerHandle.unref();
  }
  console.log(`🤖 AISOLOGY 360° Auto-Bot Reminder, 12h Pulse & User-Base Daily Execution Engine active (every ${Math.round(intervalMs / 1000)}s).`);
  return _schedulerHandle;
}

module.exports = {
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
  getPulseStatus,
  updatePulseConfig,
  markPulseResponded,
  build12HourCheckInCard,
  send12HourCheckInForPhone,
  build360Overview,
  format360DigestWhatsApp,
  processScheduledRemindersTick,
  process12HourSessionPulsesTick,
  startAutoBotScheduler,
};
