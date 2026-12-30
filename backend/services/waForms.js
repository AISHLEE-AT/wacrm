const { pool } = require('../db');
const { HUB_CONFIG, normalizeHub, addFamilyMember, addFamilyVaultDoc } = require('./familyService');
const { generateCitizenPetition, getKb } = require('./makkalSiaEngines');
const { recordLedgerEntry, createReminder } = require('./autoBotEngine');
const { sendInteractiveButtons, sendInteractiveList } = require('./whatsapp');

const TNEGA_SHORT_LABELS = {
  patta_chitta: '📜 Patta / Chitta (₹0/60)',
  encumbrance_certificate: '📑 Encumbrance Cert (EC)',
  smart_ration_card: '🪪 Smart Ration Card (₹0)',
  income_certificate: '💰 Income Cert (₹60)',
  community_certificate: '🏷️ Community Cert (₹60)',
  nativity_certificate: '🏠 Nativity Cert (₹60)',
  first_graduate_certificate: '🎓 First Graduate (₹60)',
  legal_heir_certificate: '⚖️ Legal Heir Cert (₹60)',
  birth_death_certificate: '🍼 Birth / Death (₹0)',
  higher_education_scholarships: '📚 Scholarship Portal',
};

const WHATSAPP_MENU_BLUEPRINT = {
  version: '2026-12-unified',
  official_number: '+91 63810 29380',
  user_input_methods: [
    { type: 'text_commands', examples: ['Hi / Menu', 'Help / Problems', 'SOS / 108', 'Quiz', 'Patta', 'Ration', 'Scholarship', 'Mandi', 'Tractor', 'Startup', 'Login / APK', '606703', 'NAME Karthik'] },
    { type: 'one_line_db_shortcuts', examples: ['ADD STUDENT Kavin 12th', 'PETITION Patta pending 30 days', 'SELL Onion 45', 'SAVE DOC Patta 142/3A', 'MY CLASS 12th NEET'] },
    { type: 'multimodal_media', examples: ['📸 Photo (Crop leaf, Math sum, EB bill, Sale deed, Invoice)', '📄 PDF (Govt notice, EC, Question paper)', '🎙️ Tamil/EN Voice Note (with MP3 Audio reply)'] },
    { type: 'location_pin', examples: ['📍 WhatsApp Live/Current Location Pin', '6-Digit TN Pincode (e.g. 606703)'] },
    { type: 'interactive_taps', examples: ['Master 10-Row List Menu', '4 Hub Action Menus', '10 TNeGA Checklists', 'Quiz A/B/C/D Buttons', 'CTA URL Buttons'] },
    { type: 'guided_forms', examples: ['Collector/MLA Petition Form (2 steps)', 'Add Family Member Form (2 steps)', 'DealO Sell Item Form (2 steps)', 'Family Vault Locker Form (2 steps)', '2-Step Expense & Reminder Forms'] },
    { type: 'session_pulse_12h', examples: ['PULSE', 'PAUSE PULSE', 'START PULSE', 'PULSE 12H', '1-Tap ✅ Daily Pulse / +5 Streak XP button'] },
    { type: 'hourly_family_events', examples: ['HOURLY', 'HOURLY ALL (6AM-10PM)', 'HOURLY 4X / SMART PLAN', 'HOURLY PAUSE', 'ADD EVENT 7am Milk Van'] },
    { type: 'wa_upi_shop_pay', examples: ['ORDER Rice', 'PAY SHOP 9876543210 250 Milk', 'SET UPI shop@okicici', 'MY ORDERS', '1-Tap Order -> Shop QR Image + UPI App Intent'] },
    { type: 'exam_coaching_kg_to_upsc', examples: ['COACH 12th CBSE', 'COACH NEET / NDA / UPSC / TNPSC', 'MOCK [exam/class]', 'TUTO / TODAY LESSON', 'EXAM REPORT'] },
    { type: 'registered_business_network', examples: ['BIZ REGISTER', 'REGISTER BIZ Kirana | Grocery | Rice, Oil | upi@okaxis', 'SHOPS / NEARBY SHOPS', 'ORDER FROM <Shop> <Item> <₹>', 'RATE <Shop> 5'] },
    { type: 'pincode_admin_ops', examples: ['ADMIN / OPS', 'APPOINT ADMIN 9876543210 606703', 'APPOINT MANAGER 9123456789 606703', 'PINCODE STAFF 606703', 'VERIFY BIZ <cell>', 'PINCODE BROADCAST 606703 <msg>'] },
    { type: 'daily_execution_engine', examples: ['DAILY PLAN / MY PLAN', '2X PLAN / LIGHT MODE', 'PAUSE PLAN / START PLAN', 'DAILY EXEC (Admin)', 'RUN DAILY [pincode|ALL]', 'WAKEUP [pincode|ALL]'] },
    { type: 'facebook_ad_onboarding', examples: ['CTWA Ad Referral -> 6-Digit Pincode -> Business / Farmer / Student / Family Express Reg', 'FB_BIZ / FB_FARMER / FB_STUDENT / FB_FAMILY', 'REGISTER', 'FB LEADS (Admin)'] },
  ],
  root_sections: [
    {
      title: '4 AISOLOGY Family Hubs',
      rows: [
        { id: 'hub_family', title: '🏠 Family & Civic Hub', description: 'Members, TNeGA, Collector/MLA, Vault & RideO' },
        { id: 'hub_student', title: '🎓 Student Arena (30k+)', description: 'Photo Tutor, Quiz, Scholarships & TestO' },
        { id: 'hub_agriculture', title: '🌾 Farmer Precision Hub', description: 'Leaf Vision AI, RentO Tractors & Mandi Rates' },
        { id: 'hub_entrepreneur', title: '🚀 Startup & Biz Hub', description: 'Udyam ₹0, MUDRA ₹20L, DealO Store & SHG' },
      ],
    },
    {
      title: 'Forms & Civic Shields',
      rows: [
        { id: 'form_petition', title: '✍️ Collector/MLA Form', description: '2-step Tamil+EN Grievance Petition saved to DB' },
        { id: 'act_tnega_list', title: '📜 10 TNeGA Fee Shields', description: 'Official ₹0/₹60 checklists & doc verification' },
        { id: 'act_my_mla', title: '🏛️ My MLA & Collector', description: 'Verified 2026 MLA, party, MP & Collectorate' },
        { id: 'form_vault', title: '🔐 Vault Locker Form', description: '2-step save Aadhaar, Ration, Patta & Udyam IDs' },
      ],
    },
    {
      title: 'Solvers & App Links',
      rows: [
        { id: 'act_tn_problems', title: '⚡ 14 TN Problem Solvers', description: 'All Tamil Nadu problems + Input-Output guide' },
        { id: 'act_send_app', title: '📲 APK & Web OS Login', description: 'Android APKs, PWA Web App & 1-Tap Login link' },
      ],
    },
  ],
  hub_menus: {
    family: [
      { id: 'act_360_digest', title: '🌅 360° Brief & Budget', description: 'Monthly Family spend, Reminders, Student XP & Biz' },
      { id: 'act_browse_shops', title: '🏪 Registered Biz Shops', description: 'Discover & order from local family businesses (QR/UPI)' },
      { id: 'form_expense', title: '💰 + Expense / Income', description: '2-step log family spend or monthly budget' },
      { id: 'form_reminder', title: '⏰ + Set Auto Reminder', description: 'Scheduled WhatsApp alert for bills/health/docs' },
      { id: 'form_member', title: '➕ Add Family Member', description: '2-step add student, farmer or founder to Family' },
      { id: 'form_petition', title: '✍️ File Petition Form', description: 'Draft & save Collector / MLA / EB petition' },
      { id: 'act_tnega_list', title: '📜 10 TNeGA Fee Shields', description: 'Patta ₹0/₹60, Ration, Income, Community, EC' },
      { id: 'form_vault', title: '🔐 Vault Locker Form', description: 'Save Patta Survey, Ration Card & Udyam ID' },
      { id: 'act_sos_help', title: '🚨 Emergency SOS & Ride', description: 'Police 100, Ambulance 108, EB 1912 & RideO Auto' },
      { id: 'act_open_hubs', title: '🏠 Switch 4 Hubs', description: 'Back to AISOLOGY 4-Hub Master Menu' },
    ],
    student: [
      { id: 'act_exam_setup', title: '🎯 Class KG-12 & Exam', description: 'Pick LKG–12th, CBSE/TNSB, NEET, JEE, NDA, TNPSC, UPSC' },
      { id: 'act_mock_start', title: '📝 5-Q Online Mock', description: 'Timed TestO exam with grading & Tamil+EN explanations' },
      { id: 'act_tuto_lesson', title: '📚 Tuto Daily Lesson', description: 'Today chapter capsule & +150 XP study coaching' },
      { id: 'act_stu_quiz', title: '⚡ 1-Tap Quick Quiz', description: 'Instant 1-question NEET/TNPSC/School practice (+15 XP)' },
      { id: 'act_exam_report', title: '📊 Scorecard & Cutoff', description: 'View TestO scores, XP & TNEA/NEET/TNPSC cutoff' },
      { id: 'act_stu_schol', title: '🎓 TN Scholarships (4)', description: 'Pudhumai Penn, Tamil Pudhalvan ₹1k, 7.5% quota' },
      { id: 'act_stu_tutor', title: '📸 Photo Math Solver', description: 'Send photo/PDF sum for step-by-step tutor' },
      { id: 'act_stu_testo', title: '🌐 TestO 30k+ Exams', description: 'Open full TestO & Tuto online exam web portal' },
      { id: 'form_member', title: '➕ Add Student Profile', description: 'Link student Class/Board to Family ID' },
      { id: 'act_open_hubs', title: '🏠 Switch 4 Hubs', description: 'Back to AISOLOGY 4-Hub Master Menu' },
    ],
    agriculture: [
      { id: 'act_agri_doc', title: '🌱 Photo Leaf Doctor', description: 'Send leaf/crop photo for TNAU spray cure' },
      { id: 'act_agri_rento', title: '🚜 Book RentO Tractor', description: 'Pincode tractors, harvesters & drones' },
      { id: 'act_agri_mandi', title: '📊 Today Mandi Prices', description: 'Paddy, turmeric, coconut, onion & tomato' },
      { id: 'act_agri_schemes', title: '💰 PM-KISAN & PMFBY', description: 'PM-KISAN ₹6k, Crop Insurance & Solar Pump' },
      { id: 'form_petition', title: '🌾 Crop Loss Petition', description: 'SDRF / PMFBY Collector relief petition' },
      { id: 'form_sell', title: '🛒 Sell Crop (0% Fee)', description: '2-step list harvest directly in DealO DB' },
      { id: 'act_pulse_checkin', title: '🔄 12h Farm Pulse', description: 'Keep 24h Agri advisory session active in 1 tap' },
      { id: 'act_open_hubs', title: '🏠 Switch 4 Hubs', description: 'Back to AISOLOGY 4-Hub Master Menu' },
    ],
    entrepreneur: [
      { id: 'act_biz_register', title: '🏢 Register My Business', description: 'Publish your Shop/Service to ALL AISOLOGY Families' },
      { id: 'act_browse_shops', title: '🏪 Local Family Shops', description: 'Browse & order from registered partner shops' },
      { id: 'act_360_digest', title: '📒 Shop Khata & Udhaar', description: 'View sales, expenses, profit & customer Udhaar' },
      { id: 'form_expense', title: '💰 + Biz Sale / Udhaar', description: '2-step record shop sale, stock spend or Udhaar' },
      { id: 'act_biz_bill', title: '🧾 GST Bill + UPI Link', description: 'Create instant GST invoice & NPCI UPI pay link' },
      { id: 'form_sell', title: '🛒 Sell Product Form', description: '2-step publish to local Pincode DealO store' },
      { id: 'act_ent_deals', title: '🛍️ Local Pincode Deals', description: 'Browse & contact sellers in your pincode' },
      { id: 'act_ent_schemes', title: '🚀 Udyam ₹0 & MSME Loans', description: 'Udyam ₹0 Shield, UYEGP 25%, PMEGP 35%, MUDRA' },
      { id: 'act_ent_groupo', title: '👥 Women SHG GroupO', description: 'Local Mahalir Thittam SHG savings groups' },
      { id: 'act_open_hubs', title: '🏠 Switch 4 Hubs', description: 'Back to AISOLOGY 4-Hub Master Menu' },
    ],
  },
  conversational_forms: [
    { id: 'form_petition', steps: ['Pick Tier (Collector / MLA / EB-RTI)', 'Enter Subject & Brief Details'], writes_table: 'citizen_petitions' },
    { id: 'form_member', steps: ['Pick Hub (Student / Farmer / Business)', 'Enter Name & Focus'], writes_table: 'family_members' },
    { id: 'form_sell', steps: ['Enter Product/Crop Name', 'Enter Price (INR)'], writes_table: 'market_listings' },
    { id: 'form_vault', steps: ['Pick Doc Type (Patta / Ration / Udyam)', 'Enter Survey / Ref Number'], writes_table: 'families.vault' },
    { id: 'form_expense', steps: ['Pick Family Expense / Income / Biz Sale', 'Enter Item & Amount'], writes_table: 'family_ledger' },
    { id: 'form_reminder', steps: ['Enter Reminder & Time (e.g. Pay EB tomorrow)'], writes_table: 'family_reminders' },
    { id: 'tnega_checklist', steps: ['Pick Certificate from 10 TNeGA Services'], reads: 'makkal_sia_kb.tnega_services' },
  ],
};

async function sendTnegaInteractiveList(to, hubData) {
  const kb = getKb();
  const svcs = Object.values(kb.tnega_services || {}).slice(0, 10);
  const loc = hubData?.geo?.pincode ? `${hubData.geo.district} (${hubData.geo.pincode})` : 'Tamil Nadu';
  const rows = svcs.map((s) => ({
    id: `tnega_${s.service_id}`,
    title: TNEGA_SHORT_LABELS[s.service_id] || s.service_name_en || s.service_id,
    description: `${s.statutory_fee_lock || '₹60'} • ${s.turnaround_days || 'e-Sevai'}`,
  }));
  const body = `📜 *TNeGA ₹0/₹60 Anti-Bribe Fee Shield (${loc})*\nSelect any official certificate below to see exact fees, required documents & workflow:`;
  await sendInteractiveList(to, body, '10 Certificates', [{ title: 'TN e-Sevai Official Services', rows }], {
    headerText: 'TNeGA Official Fee Lock',
    footerText: 'Zero Middleman Bribe Protection',
  });
  return body;
}

function formatTnegaChecklistReply(serviceId, hubData) {
  const kb = getKb();
  const svc = (kb.tnega_services || {})[serviceId];
  if (!svc) return null;
  const loc = hubData?.geo?.pincode ? `${hubData.geo.district} (${hubData.geo.pincode})` : 'Tamil Nadu';
  const docs = (svc.mandatory_checklist || [])
    .slice(0, 5)
    .map((d, i) => `${i + 1}. ${d.doc_name_ta}${d.is_mandatory ? ' *(Mandatory)*' : ''}`)
    .join('\n');
  const steps = (svc.step_by_step_workflow || []).slice(0, 4).join('\n');
  return (
    `📜 *${svc.service_name_ta}*\n📍 ${loc}\n\n` +
    `💰 *அரசு கட்டணம்:* *${svc.statutory_fee_lock}*\n` +
    `🛡️ *தடுக்கப்படும் லஞ்சம்:* ${svc.middleman_extortion_blocked || 'Official Govt Fee Only'}\n` +
    `⏱️ *கால அவகாசம்:* ${svc.turnaround_days || '15 Days'}\n` +
    `🌐 *Portal:* ${svc.portal_name || 'tnesevai.tn.gov.in'}\n\n` +
    `📋 *தேவையான ஆவணங்கள்:*\n${docs}\n\n` +
    (steps ? `🪜 *வழிமுறை:*\n${steps}` : '')
  );
}

/**
 * Handles Interactive Form Triggers, TNeGA Checklist Selection, and Multi-Step Conversational Forms.
 * Returns { reply, buttons?, action? } if handled, or null otherwise.
 */
async function handleWhatsAppFormFlow({ actionId, rawText, clean10, from_number, contactName, hubData, session, setWaSession }) {
  const lower = String(rawText || '').trim().toLowerCase();
  const recipient = from_number || clean10;
  const loc = hubData?.geo?.pincode ? `${hubData.geo.district} (${hubData.geo.pincode})` : 'Tamil Nadu';

  // Global form cancel
  if (actionId === 'form_cancel' || /^(?:cancel|exit\s+form|stop\s+form|ரத்து)$/i.test(lower)) {
    if (session?.step?.startsWith('form_')) {
      await setWaSession(clean10, 'ready', hubData?.active_hub || 'family', {});
      return {
        action: 'form_cancelled',
        reply: '❌ Form cancelled. Tap below or send *MENU* anytime.',
        buttons: [
          { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
          { id: 'act_tn_problems', title: '⚡ 14 Solvers' },
        ],
      };
    }
    return null;
  }

  if (actionId && !actionId.startsWith('form_') && !actionId.startsWith('ftier_') && !actionId.startsWith('fmhub_') && !actionId.startsWith('fvtype_') && !actionId.startsWith('fexp_')) {
    if (session?.step?.startsWith('form_')) {
      await setWaSession(clean10, 'ready', hubData?.active_hub || 'family', {});
    }
  } else if (['menu', 'hi', 'hello', 'hubs', 'start', 'help', 'sos'].includes(lower) && session?.step?.startsWith('form_')) {
    await setWaSession(clean10, 'ready', hubData?.active_hub || 'family', {});
    return null;
  }

  // ── 1. TNeGA List & Individual Checklist Tap ──
  if (actionId === 'act_tnega_list' || /^(?:tnega|esevai|e-sevai|certificates|சான்றிதழ்)$/i.test(lower)) {
    const sent = await sendTnegaInteractiveList(recipient, hubData);
    return { alreadySent: true, action: 'wa_tnega_list', reply: sent };
  }

  if (actionId.startsWith('tnega_')) {
    const svcId = actionId.replace('tnega_', '');
    const textReply = formatTnegaChecklistReply(svcId, hubData);
    if (textReply) {
      return {
        action: 'wa_tnega_detail',
        reply: textReply,
        buttons: [
          { id: 'form_petition', title: '✍️ Petition Form' },
          { id: 'act_tnega_list', title: '📜 All 10 Certs' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ],
      };
    }
  }

  // ── 2. Citizen Petition Form Wizard (Step 1: Tier -> Step 2: Details -> DB Insert) ──
  if (actionId === 'form_petition' || /^(?:petition\s+form|file\s+petition|new\s+petition|மனு\s+படிவம்)$/i.test(lower)) {
    await setWaSession(clean10, 'form_petition_tier', 'family', {});
    return {
      action: 'form_petition_start',
      reply:
        `✍️ *2-Step Citizen Petition Form (${loc})*\n\n` +
        `1️⃣ *Step 1/2:* Whom would you like to address this official Tamil+English petition to?`,
      buttons: [
        { id: 'ftier_collector', title: '🏛️ Collector / EB' },
        { id: 'ftier_mla', title: '🗣️ My Local MLA' },
        { id: 'ftier_rti', title: '📄 ₹10 RTI Appeal' },
      ],
    };
  }

  if (actionId.startsWith('ftier_') || (session?.step === 'form_petition_tier' && !actionId)) {
    const picked = actionId.replace('ftier_', '') || (lower.includes('mla') ? 'mla' : lower.includes('rti') ? 'rti' : 'collector');
    await setWaSession(clean10, 'form_petition_details', 'family', { tier: picked });
    return {
      action: 'form_petition_tier_saved',
      reply:
        `✍️ *Step 2/2 — Issue Details (${picked.toUpperCase()})*\n\n` +
        `Type (or send Voice Note) your issue subject & survey/ward details.\n` +
        `📌 _Example:_ \`Patta transfer pending 45 days Survey 142/3\` or \`Drinking water leakage in North Street\``,
      buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
    };
  }

  if (session?.step === 'form_petition_details' && rawText && !actionId) {
    const tierChoice = session.context?.tier || 'collector';
    const isRti = tierChoice === 'rti';
    const pet = await generateCitizenPetition({
      phone: clean10,
      full_name: hubData?.profile?.full_name || contactName || `Citizen ${clean10.slice(-4)}`,
      pincode: hubData?.geo?.pincode || '',
      district: hubData?.geo?.district || '',
      tier_id: isRti ? 'collector' : tierChoice,
      subject: isRti ? `RTI Act 2005 Sec 6(1): ${rawText.slice(0, 90)}` : rawText.slice(0, 120),
      details: `${rawText} (Filed via AISOLOGY WhatsApp Form)`,
      petition_type: isRti ? 'rti' : 'general',
    });
    await setWaSession(clean10, 'ready', 'family', {});
    const mlaLine = pet.authority?.mla ? `\n🗣️ MLA: *${pet.authority.mla.mla_name_en}* (${pet.authority.mla.email || ''})` : '';
    return {
      action: 'form_petition_submitted',
      reply:
        `✅ *Petition Drafted & Saved to DB!*\n` +
        `🏛️ To: *${pet.authority?.title || loc}* (${pet.authority?.email || 'Collectorate'})${mlaLine}\n` +
        `📌 *Subject:* ${pet.subject}\n\n` +
        `${String(pet.body || '').slice(0, 520)}\n\n` +
        `🌐 Full PDF/Print in Web OS: https://crm.aisology.win/`,
      buttons: [
        { id: 'act_my_mla', title: '🏛️ Collector & MLA' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // ── 3. Family Member Form Wizard (Step 1: Role -> Step 2: Name & Focus -> DB Insert) ──
  if (actionId === 'form_member' || /^(?:add\s+member\s+form|new\s+member)$/i.test(lower)) {
    await setWaSession(clean10, 'form_member_hub', 'family', {});
    return {
      action: 'form_member_start',
      reply:
        `👨‍👩‍👧 *2-Step Add Family Member (${loc})*\n\n` +
        `1️⃣ *Step 1/2:* Select this member's primary role in your Family ID:`,
      buttons: [
        { id: 'fmhub_student', title: '🎓 Student / Exam' },
        { id: 'fmhub_agriculture', title: '🌾 Farmer / Crop' },
        { id: 'fmhub_entrepreneur', title: '🚀 Startup / Biz' },
      ],
    };
  }

  if (actionId.startsWith('fmhub_')) {
    const hub = normalizeHub(actionId.replace('fmhub_', ''));
    await setWaSession(clean10, 'form_member_name', hub, { hub });
    const eg = hub === 'student' ? 'Kavya - 12th NEET' : hub === 'agriculture' ? 'Velu - Paddy 3 Acres' : 'Meena - SHG Millet Unit';
    return {
      action: 'form_member_hub_saved',
      reply:
        `👤 *Step 2/2 — Member Name & Focus*\n\n` +
        `Reply with the person's name (and optional class/crop/trade):\n📌 _Example:_ \`${eg}\``,
      buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
    };
  }

  if (session?.step === 'form_member_name' && rawText && !actionId) {
    const hub = session.context?.hub || 'family';
    const parts = rawText.split(/\s*[-–,:]\s*/);
    const memberName = (parts[0] || rawText).trim();
    const extra = parts.slice(1).join(' - ').trim() || undefined;
    const saved = await addFamilyMember({
      head_phone: clean10,
      member_name: memberName,
      hub_category: hub,
      relation: hub === 'student' ? 'child' : 'member',
      academic_class: hub === 'student' ? extra : undefined,
      crop_or_trade: hub !== 'student' ? extra : undefined,
    });
    await setWaSession(clean10, 'ready', hub, {});
    return {
      action: 'form_member_saved',
      reply:
        `✅ *Member Saved Under Shared Family ID!*\n` +
        `👤 *${saved.member.member_name}* (${HUB_CONFIG[hub]?.icon || '👤'} ${hub})${extra ? ` • ${extra}` : ''}\n` +
        `👥 Total Family Profiles: *${saved.members.length}* (Synced across Web & APKs)`,
      buttons: [
        { id: 'act_fam_view', title: '👥 View Family' },
        { id: `hub_${hub}`, title: '✨ Open Hub' },
      ],
    };
  }

  // ── 4. DealO Local Store Zero-Fee Sell Form Wizard (Step 1: Item -> Step 2: Price -> DB Insert) ──
  if (actionId === 'form_sell' || /^(?:sell\s+form|sell\s+item|post\s+deal|list\s+product)$/i.test(lower)) {
    await setWaSession(clean10, 'form_sell_title', 'entrepreneur', {});
    return {
      action: 'form_sell_start',
      reply:
        `🛒 *2-Step DealO Zero-Fee Listing (${loc})*\n\n` +
        `1️⃣ *Step 1/2:* Send your *Product / Crop / Service name* (e.g., \`Organic Ponni Rice 25kg\` or \`Plumber Visit\`).`,
      buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
    };
  }

  if (session?.step === 'form_sell_title' && rawText && !actionId) {
    await setWaSession(clean10, 'form_sell_price', 'entrepreneur', { title: rawText.slice(0, 80) });
    return {
      action: 'form_sell_title_saved',
      reply: `💰 *Step 2/2 — Price in ₹*\n\nItem: *${rawText.slice(0, 80)}*\nReply with numeric price in Rupees (e.g., \`1450\`).`,
      buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
    };
  }

  if (session?.step === 'form_sell_price' && !actionId) {
    const numMatch = rawText.match(/(\d+(?:\.\d+)?)/);
    if (!numMatch) {
      return {
        action: 'form_sell_price_retry',
        reply: '🔢 Please enter a valid numeric price in ₹ (e.g., `450` or `1450`).',
        buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
      };
    }
    const price = Number(numMatch[1]);
    const title = session.context?.title || 'Local Farm/Shop Product';
    await pool.query(
      `INSERT INTO market_listings (seller_name, seller_phone, seller_whatsapp, title, category, price, pincode, district, location_name, status)
       VALUES ($1, $2, $2, $3, 'local_business', $4, $5, $6, $7, 'active')`,
      [
        hubData?.profile?.full_name || contactName || 'Local Seller',
        clean10,
        title,
        price,
        hubData?.geo?.pincode || '600001',
        hubData?.geo?.district || 'Tamil Nadu',
        hubData?.geo?.village || hubData?.geo?.district || 'Tamil Nadu',
      ]
    );
    await setWaSession(clean10, 'ready', 'entrepreneur', {});
    return {
      action: 'form_sell_published',
      reply:
        `✅ *Live on Pincode DealO Store (0% Commission)!*\n` +
        `🛍️ *${title}* — *₹${price}*\n` +
        `📍 Location: ${loc}\n📞 Buyer Direct Contact: *${clean10}*`,
      buttons: [
        { id: 'act_ent_deals', title: '🛒 Local Deals' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // ── 5. Family Digital Vault Form Wizard (Step 1: Doc Type -> Step 2: Ref Number -> DB Save) ──
  if (actionId === 'form_vault' || /^(?:vault\s+form|save\s+doc\s+form|locker\s+form)$/i.test(lower)) {
    await setWaSession(clean10, 'form_vault_type', 'family', {});
    return {
      action: 'form_vault_start',
      reply:
        `🔐 *2-Step Digital Family Vault Form (${loc})*\n\n` +
        `1️⃣ *Step 1/2:* Which document reference do you want to save safely?`,
      buttons: [
        { id: 'fvtype_Patta_Chitta', title: '📜 Patta / Chitta' },
        { id: 'fvtype_Smart_Ration', title: '🪪 Ration / ID' },
        { id: 'fvtype_Udyam_MSME', title: '💼 Udyam / Bank' },
      ],
    };
  }

  if (actionId.startsWith('fvtype_')) {
    const docType = actionId.replace('fvtype_', '').replace(/_/g, ' ');
    await setWaSession(clean10, 'form_vault_num', 'family', { docType });
    return {
      action: 'form_vault_type_saved',
      reply: `🔢 *Step 2/2 — Enter ${docType} Number*\n\nReply with Survey No, Ration Card No, or Udyam Ref (e.g., \`Survey 142/3A\`).`,
      buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
    };
  }

  if (session?.step === 'form_vault_num' && rawText && !actionId) {
    const docType = session.context?.docType || 'Family Document';
    const saved = await addFamilyVaultDoc({
      phone: clean10,
      doc_type: docType,
      doc_number: rawText.slice(0, 80),
      notes: `Added via WhatsApp Form (${loc})`,
    });
    await setWaSession(clean10, 'ready', 'family', {});
    return {
      action: 'form_vault_saved',
      reply:
        `🔐 *Saved to Encrypted Family Vault!*\n` +
        `📄 *${saved.item.doc_type}:* \`${saved.item.doc_number}\`\n` +
        `📁 Total Docs in Vault: *${saved.vault.length}*`,
      buttons: [
        { id: 'act_view_vault', title: '📁 View Vault' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // ── 6. Family / Business Ledger Expense & Income Form Wizard ──
  if (actionId === 'form_expense' || /^(?:expense\s+form|ledger\s+form|budget\s+form|khata\s+form)$/i.test(lower)) {
    await setWaSession(clean10, 'form_expense_kind', hubData?.active_hub || 'family', {});
    return {
      action: 'form_expense_start',
      reply: `💰 *2-Step Budget & Khata Entry (${loc})*\n\n1️⃣ *Step 1/2:* Pick the type of entry:`,
      buttons: [
        { id: 'fexp_fam_out', title: '💸 Family Spend' },
        { id: 'fexp_fam_in', title: '💵 Family Income' },
        { id: 'fexp_biz_in', title: '💼 Biz Sale / Pay' },
      ],
    };
  }

  if (actionId.startsWith('fexp_')) {
    const kind = actionId.replace('fexp_', '');
    await setWaSession(clean10, 'form_expense_val', kind === 'biz_in' ? 'entrepreneur' : 'family', { kind });
    const hint = kind === 'biz_in' ? 'Rice Bag 1400' : kind === 'fam_in' ? 'Salary 32000' : 'Groceries 850';
    return {
      action: 'form_expense_kind_saved',
      reply: `✍️ *Step 2/2 — Item & Amount in ₹*\n\nReply with Item/Category + Amount:\n📌 _Example:_ \`${hint}\``,
      buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
    };
  }

  if (session?.step === 'form_expense_val' && rawText && !actionId) {
    const m = rawText.match(/^(.+?)\s+(\d+(?:\.\d+)?)$/);
    if (!m) {
      return {
        action: 'form_expense_retry',
        reply: '🔢 Send Item + numeric ₹ amount (Example: `Groceries 850`).',
        buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
      };
    }
    const kind = session.context?.kind || 'fam_out';
    const isBiz = kind === 'biz_in';
    const isIncome = kind === 'fam_in' || kind === 'biz_in';
    const out = await recordLedgerEntry({
      phone: clean10,
      hub_scope: isBiz ? 'entrepreneur' : 'family',
      entry_type: isIncome ? 'income' : 'expense',
      category: m[1].trim(),
      amount: Number(m[2]),
      note: 'WhatsApp 2-Step Form',
    });
    await setWaSession(clean10, 'ready', isBiz ? 'entrepreneur' : 'family', {});
    return {
      action: 'form_expense_saved',
      reply:
        `✅ *Saved to 360° Ledger!*\n` +
        `🧾 *${m[1].trim()}:* ${isIncome ? '+' : '-'}₹${Number(m[2])}\n` +
        `📊 *Family Net:* ₹${out.summary.family_net} | *Biz Profit:* ₹${out.summary.biz_net_profit}`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'form_expense', title: '💰 + Add Another' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // ── 7. Automated Reminder Form Wizard ──
  if (actionId === 'form_reminder' || /^(?:reminder\s+form|set\s+reminder)$/i.test(lower)) {
    await setWaSession(clean10, 'form_reminder_title', hubData?.active_hub || 'family', {});
    return {
      action: 'form_reminder_start',
      reply:
        `⏰ *Auto-Bot Scheduled Reminder (${loc})*\n\n` +
        `Send what to remind & when:\n📌 _Example:_ \`Pay EB Bill tomorrow\` or \`Take BP Tablet in 2 hours\``,
      buttons: [{ id: 'form_cancel', title: '❌ Cancel Form' }],
    };
  }

  if (session?.step === 'form_reminder_title' && rawText && !actionId) {
    const out = await createReminder({ phone: clean10, hub_scope: hubData?.active_hub || 'family', title: rawText });
    await setWaSession(clean10, 'ready', hubData?.active_hub || 'family', {});
    return {
      action: 'form_reminder_saved',
      reply:
        `✅ *Automated Reminder Active!*\n📌 *${out.reminder.title}*\n` +
        `🤖 AISOLOGY Auto-Bot will alert you on WhatsApp automatically when due.`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  return null;
}

module.exports = {
  WHATSAPP_MENU_BLUEPRINT,
  sendTnegaInteractiveList,
  formatTnegaChecklistReply,
  handleWhatsAppFormFlow,
};
