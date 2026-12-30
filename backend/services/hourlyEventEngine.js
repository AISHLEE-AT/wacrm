const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { getFamilyHub } = require('./familyService');
const { sendInteractiveButtons } = require('./whatsapp');

/**
 * Master 17-Hour Registered Family Event Blueprint (06:00 AM -> 10:00 PM IST).
 * Personalized per family based on registered roles in `family_members`
 * (Head, Student, Farmer, Entrepreneur/Shop) and household ledger/reminders.
 */
const HOURLY_FAMILY_BLUEPRINT = [
  {
    ist_hour: 6,
    time_label: '06:00 AM',
    event_code: 'h06_morning_wellness',
    hub_scope: 'family',
    title: 'Morning Health, Water & Temple/Day Start',
    title_ta: 'காலை நலம், தண்ணீர் & நாள் தொடக்கம்',
    prompt_hint: 'Good Morning! Hydrate, log morning medicine/walk, or review today’s family alerts.',
    buttons: [
      { id: 'act_water_ok', title: '💧 Water/Med OK' },
      { id: 'form_reminder', title: '⏰ + Reminder' },
      { id: 'act_360_digest', title: '🌅 360° Brief' },
    ],
  },
  {
    ist_hour: 7,
    time_label: '07:00 AM',
    event_code: 'h07_school_breakfast',
    hub_scope: 'student',
    title: 'Student School Prep & Morning Milk/Tiffin Spend',
    title_ta: 'மாணவர் பள்ளி தயாரிப்பு & காலை செலவு',
    prompt_hint: 'Morning Warmup: Solve 1 quick Samacheer/NEET question (+15 XP) or log morning milk/tiffin ₹!',
    buttons: [
      { id: 'act_stu_quiz', title: '🧠 Quick Quiz' },
      { id: 'form_expense', title: '💸 Log ₹ Spend' },
      { id: 'act_stu_progress', title: '📊 Student XP' },
    ],
  },
  {
    ist_hour: 8,
    time_label: '08:00 AM',
    event_code: 'h08_field_commute',
    hub_scope: 'agriculture',
    title: 'Farmer Mandi Opening, Tractor & Morning RideO',
    title_ta: 'விவசாய மண்டி விலை, டிராக்டர் & காலை பயணம்',
    prompt_hint: 'Morning Dispatch: Check today’s TN Mandi opening crop prices, book zero-surge RideO or RentO tractor.',
    buttons: [
      { id: 'act_agri_mandi', title: '📊 Mandi Rates' },
      { id: 'act_agri_rento', title: '🚜 Book Tractor' },
      { id: 'act_fam_ride', title: '🚗 RideO Auto' },
    ],
  },
  {
    ist_hour: 9,
    time_label: '09:00 AM',
    event_code: 'h09_shop_open_esevai',
    hub_scope: 'entrepreneur',
    title: 'Shop Opening Cashbook & TNeGA e-Sevai Counter',
    title_ta: 'கடை திறப்பு கணக்கு & e-சேவை கட்டணக் கவசம்',
    prompt_hint: 'Shop Open! Log opening stock/cash sales, check ₹0/₹60 official TNeGA certificate fees, or generate GST+UPI bills.',
    buttons: [
      { id: 'form_expense', title: '💰 + Sale/Khata' },
      { id: 'act_tnega_list', title: '📜 10 TNeGA Certs' },
      { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' },
    ],
  },
  {
    ist_hour: 10,
    time_label: '10:00 AM',
    event_code: 'h10_civic_patta_petition',
    hub_scope: 'family',
    title: 'Collectorate / MLA / Patta / Ration Office Window',
    title_ta: 'மாவட்ட ஆட்சியர், MLA, பட்டா & ரேஷன் மனு நேரம்',
    prompt_hint: 'Govt Office Hours Open! File a 1-tap Collector/MLA/EB petition or check your Vault docs (Patta/Ration).',
    buttons: [
      { id: 'form_petition', title: '✍️ File Petition' },
      { id: 'act_my_mla', title: '🏛️ My MLA/Coll' },
      { id: 'act_view_vault', title: '🔐 View Vault' },
    ],
  },
  {
    ist_hour: 11,
    time_label: '11:00 AM',
    event_code: 'h11_crop_dealo_midday',
    hub_scope: 'agriculture',
    title: 'Mid-Morning Crop Leaf Doctor & 0%-Fee DealO Post',
    title_ta: 'பயிர் இலை மருத்துவம் & 0% கமிஷன் விற்பனை',
    prompt_hint: 'Spot yellow leaves or pests? Send a photo now — or post farm produce directly to your pincode DealO store.',
    buttons: [
      { id: 'act_agri_doc', title: '🌱 Leaf Photo AI' },
      { id: 'form_sell', title: '🛒 Sell (0% Fee)' },
      { id: 'act_ent_deals', title: '🛍️ Local Deals' },
    ],
  },
  {
    ist_hour: 12,
    time_label: '12:00 PM',
    event_code: 'h12_noon_family_pulse',
    hub_scope: 'family',
    title: 'Noon Family Check-In & Lunch Spend Guard',
    title_ta: 'மதிய குடும்ப நிலவரம் & செலவுப் பதிவு',
    prompt_hint: 'Midday Check-In (keeps 24h alerts active): Log any morning spend or inspect your live 360° Family Brief.',
    buttons: [
      { id: 'form_expense', title: '💸 Log ₹ Spend' },
      { id: 'act_pulse_checkin', title: '✅ Noon Pulse' },
      { id: 'act_360_digest', title: '🌅 360° Brief' },
    ],
  },
  {
    ist_hour: 13,
    time_label: '01:00 PM',
    event_code: 'h13_student_doubt_scholarship',
    hub_scope: 'student',
    title: 'Afternoon Photo Math Tutor & TN ₹1,000 Scholarships',
    title_ta: 'கணக்கு சந்தேகம் & தமிழ்நாடு கல்வி உதவித்தொகை',
    prompt_hint: 'Afternoon Boost: Send any Maths/NEET photo/PDF problem or check ₹1,000/mo Pudhumai Penn / Tamil Pudhalvan aid.',
    buttons: [
      { id: 'act_stu_tutor', title: '📸 Photo Tutor' },
      { id: 'act_stu_schol', title: '🎓 Scholarships' },
      { id: 'act_stu_quiz', title: '🧠 +15 XP Quiz' },
    ],
  },
  {
    ist_hour: 14,
    time_label: '02:00 PM',
    event_code: 'h14_shg_msme_finance',
    hub_scope: 'entrepreneur',
    title: 'Women SHG GroupO & Udyam/MUDRA Subsidy Hour',
    title_ta: 'மகளிர் சுயஉதவிக்குழு & Udyam ₹0 / MUDRA கடன்',
    prompt_hint: 'Afternoon MSME Window: Check Village SHG GroupO ledgers, Udyam Free ₹0 shield, or MUDRA/UYEGP subsidies.',
    buttons: [
      { id: 'act_ent_groupo', title: '👥 Women SHG' },
      { id: 'act_ent_udyam', title: '💼 Udyam ₹0' },
      { id: 'act_ent_schemes', title: '🚀 MSME Loans' },
    ],
  },
  {
    ist_hour: 15,
    time_label: '03:00 PM',
    event_code: 'h15_irrigation_insurance',
    hub_scope: 'agriculture',
    title: 'Irrigation Planning, PM-KISAN & PMFBY Crop Care',
    title_ta: 'பாசனம், PM-KISAN & பயிர் காப்பீட்டு நேரம்',
    prompt_hint: 'Afternoon Farm Advisory: Check PMFBY insurance, 70% AED solar pump subsidies, or file crop relief if damaged.',
    buttons: [
      { id: 'act_agri_schemes', title: '💰 Farmer Schemes' },
      { id: 'form_petition', title: '🌾 Crop Relief' },
      { id: 'act_agri_mandi', title: '📊 Mandi Rates' },
    ],
  },
  {
    ist_hour: 16,
    time_label: '04:00 PM',
    event_code: 'h16_after_school_homework',
    hub_scope: 'student',
    title: 'After-School Homework Solver & Cutoff Guidance',
    title_ta: 'பள்ளி முடிந்த வீட்டுப்பாடம் & கட்-ஆஃப் வழிகாட்டி',
    prompt_hint: 'School Done! Upload homework photos, practice a 1-tap MCQ, or check your GameO XP & TNEA/NEET Cutoff!',
    buttons: [
      { id: 'act_stu_quiz', title: '🧠 Quick Quiz' },
      { id: 'act_stu_tutor', title: '📸 Solve Homework' },
      { id: 'act_stu_progress', title: '📊 My Progress' },
    ],
  },
  {
    ist_hour: 17,
    time_label: '05:00 PM',
    event_code: 'h17_evening_market_ride',
    hub_scope: 'family',
    title: 'Evening Bazaar Grocery Log & Safe Commute RideO',
    title_ta: 'மாலை சந்தை மளிகை கணக்கு & RideO பயணம்',
    prompt_hint: 'Evening Market Time! Log vegetable/grocery spend (`SPENT Veg 180`), book RideO Auto, or refresh Web login.',
    buttons: [
      { id: 'form_expense', title: '💸 Log ₹ Spend' },
      { id: 'act_fam_ride', title: '🚗 Book RideO' },
      { id: 'act_send_app', title: '📲 1-Tap Login' },
    ],
  },
  {
    ist_hour: 18,
    time_label: '06:00 PM',
    event_code: 'h18_shop_udhaar_gst',
    hub_scope: 'entrepreneur',
    title: 'Evening Shop Sales, Customer Udhaar & UPI Billing',
    title_ta: 'மாலை கடை விற்பனை, கடன் (உதார்) & UPI பில்',
    prompt_hint: 'Evening Shop Peak! Record afternoon sales, collect pending Udhaar (`PAID Name 500`), or send a UPI pay link.',
    buttons: [
      { id: 'form_expense', title: '💰 + Sale/Khata' },
      { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' },
      { id: 'act_360_digest', title: '📒 View Khata' },
    ],
  },
  {
    ist_hour: 19,
    time_label: '07:00 PM',
    event_code: 'h19_family_study_challenge',
    hub_scope: 'student',
    title: 'Evening Study Battle Hour (+15 XP) & TestO Streak',
    title_ta: 'மாலை படிப்பு சவால் (+15 XP) & TestO பயிற்சி',
    prompt_hint: '7 PM Family Study Time! Answer 1 bilingual question (+15 XP) or tap Keep Streak for +5 Daily XP.',
    buttons: [
      { id: 'act_stu_quiz', title: '🧠 Quiz (+15 XP)' },
      { id: 'act_stu_testo', title: '🌐 Open TestO' },
      { id: 'act_pulse_checkin', title: '✅ Keep Streak' },
    ],
  },
  {
    ist_hour: 20,
    time_label: '08:00 PM',
    event_code: 'h20_dinner_tally_reminders',
    hub_scope: 'family',
    title: 'Dinner Family Tally & Set Tomorrow Reminders',
    title_ta: 'இரவு குடும்ப வரவு-செலவு & நாளை நினைவூட்டல்',
    prompt_hint: '8 PM Family Wrap! Set tomorrow’s EB bill, school fee, or tablet alert (`REMIND Pay EB tomorrow`).',
    buttons: [
      { id: 'form_reminder', title: '⏰ + Reminder' },
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'form_expense', title: '💸 Log ₹ Spend' },
    ],
  },
  {
    ist_hour: 21,
    time_label: '09:00 PM',
    event_code: 'h21_night_closing_audit',
    hub_scope: 'family',
    title: 'Night Closing Audit: Family Net + Biz Profit 360°',
    title_ta: 'இரவு கணக்கு முடிவு: குடும்ப & தொழில் 360° பார்வை',
    prompt_hint: 'Day Closing Audit: Check today’s complete Family In/Out balance, Student XP & Shop Profit before bed.',
    buttons: [
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_pulse_checkin', title: '✅ Day Closed' },
      { id: 'act_hourly_plan', title: '🗓️ Hourly Plan' },
    ],
  },
  {
    ist_hour: 22,
    time_label: '10:00 PM',
    event_code: 'h22_goodnight_tomorrow_prep',
    hub_scope: 'family',
    title: 'Goodnight Pulse & Quiet Hours Start (10 PM–6 AM)',
    title_ta: 'இனிய இரவு & அமைதி நேரம் (10 PM–6 AM)',
    prompt_hint: 'Goodnight! Tomorrow’s alerts are queued safely. Tap Goodnight so tomorrow’s 6 AM alerts arrive smoothly.',
    buttons: [
      { id: 'act_goodnight', title: '✅ Goodnight' },
      { id: 'form_reminder', title: '⏰ + Reminder' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  },
];

const PEAK_SMART_HOURS = new Set([8, 12, 17, 20]);

function getIstNowParts(dateObj = new Date()) {
  const istMs = dateObj.getTime() + 5.5 * 3600000;
  const ist = new Date(istMs);
  return {
    istHour: ist.getUTCHours(),
    eventDateIst: ist.toISOString().slice(0, 10),
    timeStr: `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')} IST`,
  };
}

function getBlueprintByHour(istHour) {
  return HOURLY_FAMILY_BLUEPRINT.find((h) => h.ist_hour === Number(istHour)) || HOURLY_FAMILY_BLUEPRINT[6]; // fallback 12:00
}

function parseCustomEventInput(rawText = '') {
  const s = String(rawText || '').trim();
  const m = s.match(/^(?:add\s+event|event|schedule)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(.+)$/i);
  if (!m) return null;
  let hr = Number(m[1]);
  const ampm = (m[3] || '').toLowerCase();
  if (ampm === 'pm' && hr < 12) hr += 12;
  if (ampm === 'am' && hr === 12) hr = 0;
  if (!Number.isInteger(hr) || hr < 0 || hr > 23) return null;
  const title = m[4].trim().slice(0, 90);
  if (title.length < 2) return null;
  return { ist_hour: hr, title };
}

async function syncFamilyHourlyPlan(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;

  const [hubData, profRes] = await Promise.all([
    getFamilyHub(clean10).catch(() => null),
    pool.query(`SELECT wa_hourly_mode, family_id FROM profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
  ]);

  const mode = profRes.rows[0]?.wa_hourly_mode || 'smart_4slots';
  const familyId = profRes.rows[0]?.family_id || hubData?.family?.id || null;
  const members = hubData?.members || [];
  const activeHub = hubData?.active_hub || 'family';

  const hasStudent = activeHub === 'student' || members.some((m) => m.hub_category === 'student');
  const hasAgri = activeHub === 'agriculture' || members.some((m) => m.hub_category === 'agriculture');
  const hasBiz = activeHub === 'entrepreneur' || members.some((m) => m.hub_category === 'entrepreneur');

  for (const bp of HOURLY_FAMILY_BLUEPRINT) {
    let defaultEnabled = mode === 'hourly_all';
    if (mode === 'morning_evening') {
      defaultEnabled = [8, 20].includes(bp.ist_hour);
    } else if (mode === 'smart_4slots') {
      defaultEnabled =
        PEAK_SMART_HOURS.has(bp.ist_hour) ||
        (hasStudent && [16, 19].includes(bp.ist_hour)) ||
        (hasAgri && [11, 15].includes(bp.ist_hour)) ||
        (hasBiz && [9, 18].includes(bp.ist_hour));
    }
    await pool.query(
      `INSERT INTO family_hourly_events (phone, family_id, ist_hour, hub_scope, event_code, title, title_ta, prompt_text, enabled, is_custom)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE)
       ON CONFLICT (phone, ist_hour, event_code) DO NOTHING`,
      [clean10, familyId, bp.ist_hour, bp.hub_scope, bp.event_code, bp.title, bp.title_ta, bp.prompt_hint, defaultEnabled]
    ).catch(() => {});
  }
  return { mode, familyId, hasStudent, hasAgri, hasBiz };
}

async function getFamilyHourlySchedule(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;

  const existingCnt = await pool.query(`SELECT COUNT(*) AS cnt FROM family_hourly_events WHERE phone = $1`, [clean10]).catch(() => ({ rows: [{ cnt: 0 }] }));
  if (Number(existingCnt.rows[0]?.cnt || 0) === 0) {
    await syncFamilyHourlyPlan(clean10);
  }

  const { istHour, eventDateIst, timeStr } = getIstNowParts();
  const [profRes, eventsRes, logsRes] = await Promise.all([
    pool.query(`SELECT wa_hourly_mode FROM profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT id, ist_hour, hub_scope, event_code, title, title_ta, prompt_text, enabled, is_custom
       FROM family_hourly_events
       WHERE phone = $1
       ORDER BY ist_hour ASC, is_custom DESC, created_at ASC`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT id, ist_hour, hub_scope, title, acknowledged, response_action, sent_at, responded_at
       FROM wa_hourly_event_logs
       WHERE phone = $1 AND event_date_ist = $2::date
       ORDER BY ist_hour ASC`,
      [clean10, eventDateIst]
    ).catch(() => ({ rows: [] })),
  ]);

  const mode = profRes.rows[0]?.wa_hourly_mode || 'smart_4slots';
  const events = eventsRes.rows || [];
  const todayLogs = logsRes.rows || [];
  const sentToday = todayLogs.length;
  const ackToday = todayLogs.filter((l) => l.acknowledged).length;

  return {
    phone: clean10,
    mode,
    current_ist_hour: istHour,
    current_ist_time: timeStr,
    event_date_ist: eventDateIst,
    total_slots: events.length,
    enabled_slots: events.filter((e) => e.enabled).length,
    sent_today: sentToday,
    acknowledged_today: ackToday,
    engagement_rate_pct: sentToday > 0 ? Math.round((ackToday / sentToday) * 100) : 0,
    events,
    today_logs: todayLogs,
  };
}

async function updateHourlyMode(rawPhone, mode = 'smart_4slots') {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) throw new Error('Valid 10-digit phone required');
  const cleanMode = ['hourly_all', 'smart_4slots', 'morning_evening', 'smart_12h', 'paused'].includes(mode) ? mode : 'smart_4slots';

  await syncFamilyHourlyPlan(clean10);
  await pool.query(
    `UPDATE profiles SET wa_hourly_mode = $2, updated_at = NOW() WHERE phone = $1 OR whatsapp = $1`,
    [clean10, cleanMode]
  );

  if (cleanMode === 'hourly_all') {
    await pool.query(`UPDATE family_hourly_events SET enabled = TRUE, updated_at = NOW() WHERE phone = $1`, [clean10]);
  } else if (cleanMode === 'morning_evening') {
    await pool.query(
      `UPDATE family_hourly_events
       SET enabled = (ist_hour IN (8, 20) OR is_custom = TRUE), updated_at = NOW()
       WHERE phone = $1`,
      [clean10]
    );
  } else if (cleanMode === 'paused') {
    await pool.query(`UPDATE family_hourly_events SET enabled = FALSE, updated_at = NOW() WHERE phone = $1 AND is_custom = FALSE`, [clean10]);
  } else if (cleanMode === 'smart_4slots') {
    const hubData = await getFamilyHub(clean10).catch(() => null);
    const members = hubData?.members || [];
    const activeHub = hubData?.active_hub || 'family';
    const hasStudent = activeHub === 'student' || members.some((m) => m.hub_category === 'student');
    const hasAgri = activeHub === 'agriculture' || members.some((m) => m.hub_category === 'agriculture');
    const hasBiz = activeHub === 'entrepreneur' || members.some((m) => m.hub_category === 'entrepreneur');
    const activeSet = new Set([...PEAK_SMART_HOURS]);
    if (hasStudent) [16, 19].forEach((h) => activeSet.add(h));
    if (hasAgri) [11, 15].forEach((h) => activeSet.add(h));
    if (hasBiz) [9, 18].forEach((h) => activeSet.add(h));
    await pool.query(
      `UPDATE family_hourly_events
       SET enabled = (ist_hour = ANY($2::int[]) OR is_custom = TRUE), updated_at = NOW()
       WHERE phone = $1`,
      [clean10, Array.from(activeSet)]
    );
  }
  return getFamilyHourlySchedule(clean10);
}

async function toggleHourlySlot(rawPhone, istHour, enabled) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) throw new Error('Valid 10-digit phone required');
  await syncFamilyHourlyPlan(clean10);
  await pool.query(
    `UPDATE family_hourly_events SET enabled = $3, updated_at = NOW() WHERE phone = $1 AND ist_hour = $2`,
    [clean10, Number(istHour), Boolean(enabled)]
  );
  return getFamilyHourlySchedule(clean10);
}

async function upsertCustomHourlyEvent({ phone, ist_hour, hub_scope = 'family', title }) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10) throw new Error('Valid 10-digit phone required');
  const hr = Math.max(0, Math.min(23, Number(ist_hour)));
  const cleanTitle = String(title || '').trim().slice(0, 100);
  if (!cleanTitle) throw new Error('Event title is required');
  const cleanHub = ['family', 'student', 'agriculture', 'entrepreneur'].includes(hub_scope) ? hub_scope : 'family';
  const code = `custom_${hr}_${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;

  await pool.query(
    `INSERT INTO family_hourly_events (phone, ist_hour, hub_scope, event_code, title, prompt_text, enabled, is_custom)
     VALUES ($1, $2, $3, $4, $5, $6, TRUE, TRUE)
     ON CONFLICT (phone, ist_hour, event_code) DO UPDATE SET
       title = EXCLUDED.title,
       hub_scope = EXCLUDED.hub_scope,
       prompt_text = EXCLUDED.prompt_text,
       enabled = TRUE,
       updated_at = NOW()`,
    [clean10, hr, cleanHub, code, cleanTitle, `Custom Family Event (${String(hr).padStart(2, '0')}:00 IST): ${cleanTitle}`]
  );
  return getFamilyHourlySchedule(clean10);
}

function buildHourlyInteractiveCard(overview, eventRow = null, targetHour = null) {
  const { istHour } = getIstNowParts();
  const hr = targetHour !== null && targetHour !== undefined ? Number(targetHour) : istHour;
  const bp = getBlueprintByHour(hr);
  const title = eventRow?.title || bp.title;
  const titleTa = eventRow?.title_ta || bp.title_ta || '';
  const hint = eventRow?.prompt_text || bp.prompt_hint;
  const loc = overview?.geo?.village || overview?.geo?.district || 'Tamil Nadu';
  const l = overview?.ledger || {};
  const sp = overview?.student_progress || {};
  const timeTag = `${String(hr).padStart(2, '0')}:00 IST`;

  const memberNames = (overview?.members || []).map((m) => m.member_name).filter(Boolean).slice(0, 3).join(', ');
  const msg =
    `🕐 *AISOLOGY Family Hour • ${timeTag} (${loc})*\n` +
    `📌 *${title}*` +
    (titleTa ? `\n_${titleTa}_` : '') +
    `\n\n${hint}\n\n` +
    (memberNames ? `👨‍👩‍👧 *Members:* ${memberNames}\n` : '') +
    `💰 Month In ₹${l.family_month_income || 0} / Out ₹${l.family_month_expense || 0} • 🏆 XP: ${sp.total_xp || 100}\n` +
    `_💡 Send HOURLY ALL for every-hour mode, ADD EVENT 7pm Pooja, or HOURLY PAUSE._`;

  return {
    ist_hour: hr,
    hub_scope: eventRow?.hub_scope || bp.hub_scope,
    title,
    message: msg,
    buttons: bp.buttons,
  };
}

async function acknowledgeHourlyEvent(rawPhone, actionTag = 'tap') {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return false;
  try {
    const r = await pool.query(
      `WITH latest AS (
         SELECT id FROM wa_hourly_event_logs
         WHERE phone = $1 AND acknowledged = FALSE
         ORDER BY sent_at DESC LIMIT 1
       )
       UPDATE wa_hourly_event_logs l
       SET acknowledged = TRUE, response_action = $2, responded_at = NOW()
       FROM latest WHERE l.id = latest.id
       RETURNING l.id`,
      [clean10, String(actionTag || 'tap').slice(0, 60)]
    );
    return r.rowCount > 0;
  } catch (_) {
    return false;
  }
}

async function sendHourlyEventForPhone(rawPhone, { toWhatsapp = null, istHour = null, bypassDup = false } = {}) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) throw new Error('Valid 10-digit phone required');
  const { istHour: nowHr, eventDateIst } = getIstNowParts();
  const hr = istHour !== null && istHour !== undefined ? Number(istHour) : nowHr;

  // Enforce same-hour dedupe unless manually triggered with bypassDup
  if (!bypassDup) {
    const dup = await pool.query(
      `SELECT id FROM wa_hourly_event_logs WHERE phone = $1 AND event_date_ist = $2::date AND ist_hour = $3 LIMIT 1`,
      [clean10, eventDateIst, hr]
    ).catch(() => ({ rows: [] }));
    if (dup.rows.length > 0) return { phone: clean10, skipped: true, reason: 'already_sent_this_hour' };
  }

  await syncFamilyHourlyPlan(clean10);
  const [evRes, profRes, ovRes] = await Promise.all([
    pool.query(
      `SELECT ist_hour, hub_scope, title, title_ta, prompt_text
       FROM family_hourly_events
       WHERE phone = $1 AND ist_hour = $2
       ORDER BY is_custom DESC LIMIT 1`,
      [clean10, hr]
    ).catch(() => ({ rows: [] })),
    pool.query(`SELECT whatsapp, phone FROM profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(`SELECT 1`, []), // overview loaded cleanly without circular require by lightweight query below
  ]);
  void ovRes;

  // Build lightweight live family overview directly from DB (avoids circular dependency with autoBotEngine)
  const [hub, ledRes, xpRes] = await Promise.all([
    getFamilyHub(clean10).catch(() => null),
    pool.query(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE hub_scope <> 'entrepreneur' AND entry_type = 'income' AND created_at >= date_trunc('month', NOW())), 0) AS fam_in,
              COALESCE(SUM(amount) FILTER (WHERE hub_scope <> 'entrepreneur' AND entry_type = 'expense' AND created_at >= date_trunc('month', NOW())), 0) AS fam_out
       FROM family_ledger WHERE phone = $1`,
      [clean10]
    ).catch(() => ({ rows: [{}] })),
    pool.query(`SELECT testo_points FROM public.gameo_balances WHERE user_id = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
  ]);

  const card = buildHourlyInteractiveCard(
    {
      geo: hub?.geo,
      members: hub?.members || [],
      ledger: {
        family_month_income: Number(ledRes.rows[0]?.fam_in || 0),
        family_month_expense: Number(ledRes.rows[0]?.fam_out || 0),
      },
      student_progress: { total_xp: Number(xpRes.rows[0]?.testo_points || 100) },
    },
    evRes.rows[0] || null,
    hr
  );

  const waTarget = toWhatsapp || profRes.rows[0]?.whatsapp || `91${clean10}`;
  const waOut = await sendInteractiveButtons(waTarget, card.message, card.buttons).catch((e) => ({ success: false, error: e?.message || 'send_failed' }));

  await pool.query(
    `INSERT INTO wa_hourly_event_logs (phone, event_date_ist, ist_hour, hub_scope, title)
     VALUES ($1, $2::date, $3, $4, $5)
     ON CONFLICT (phone, event_date_ist, ist_hour) DO UPDATE SET
       title = EXCLUDED.title,
       sent_at = NOW()`,
    [clean10, eventDateIst, hr, card.hub_scope, card.title]
  ).catch(() => {});

  return {
    phone: clean10,
    event_date_ist: eventDateIst,
    ist_hour: hr,
    hub_scope: card.hub_scope,
    title: card.title,
    sent: Boolean(waOut?.success),
    messageId: waOut?.messageId || null,
    error: waOut?.error || null,
    buttons: card.buttons,
    preview: card.message,
  };
}

let _hourlyBusy = false;

async function processHourlyFamilyEventsTick() {
  if (_hourlyBusy) return { checked: 0, sent: 0, ist_hour: null };
  _hourlyBusy = true;
  let sentCount = 0;
  try {
    const { istHour, eventDateIst } = getIstNowParts();
    // Respect quiet hours unless custom event exists at night hour
    const eligibleRes = await pool.query(
      `SELECT DISTINCT p.phone,
              COALESCE(NULLIF(p.whatsapp, ''), p.phone) AS target_wa
       FROM profiles p
       LEFT JOIN family_hourly_events e
         ON e.phone = p.phone AND e.ist_hour = $1 AND e.enabled = TRUE
       WHERE COALESCE(p.wa_hourly_mode, 'smart_4slots') <> 'paused'
         AND p.last_whatsapp_inbound_at >= NOW() - INTERVAL '23 hours 40 minutes'
         AND LENGTH(REGEXP_REPLACE(COALESCE(p.whatsapp, p.phone, ''), '\\D', '', 'g')) >= 10
         AND (
           e.id IS NOT NULL
           OR (COALESCE(p.wa_hourly_mode, 'smart_4slots') = 'hourly_all' AND $1 BETWEEN 6 AND 22)
           OR (COALESCE(p.wa_hourly_mode, 'smart_4slots') = 'smart_4slots' AND $1 IN (8, 12, 17, 20))
         )
         AND NOT EXISTS (
           SELECT 1 FROM wa_hourly_event_logs l
           WHERE l.phone = p.phone AND l.event_date_ist = $2::date AND l.ist_hour = $1
         )
       LIMIT 20`,
      [istHour, eventDateIst]
    );

    for (const row of eligibleRes.rows) {
      const r = await sendHourlyEventForPhone(row.phone, { toWhatsapp: row.target_wa, istHour }).catch(() => ({ sent: false }));
      if (r?.sent) sentCount += 1;
    }
    return { checked: eligibleRes.rows.length, sent: sentCount, ist_hour: istHour, event_date_ist: eventDateIst };
  } catch (err) {
    console.warn('[HOURLY FAMILY EVENT TICK WARN]', err.message);
    return { checked: 0, sent: sentCount };
  } finally {
    _hourlyBusy = false;
  }
}

module.exports = {
  HOURLY_FAMILY_BLUEPRINT,
  getIstNowParts,
  parseCustomEventInput,
  syncFamilyHourlyPlan,
  getFamilyHourlySchedule,
  updateHourlyMode,
  toggleHourlySlot,
  upsertCustomHourlyEvent,
  buildHourlyInteractiveCard,
  acknowledgeHourlyEvent,
  sendHourlyEventForPhone,
  processHourlyFamilyEventsTick,
};
