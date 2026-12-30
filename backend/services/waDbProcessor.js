const { pool } = require('../db');
const { HUB_CONFIG, addFamilyVaultDoc, getFamilyVault } = require('./familyService');
const {
  recordLedgerEntry,
  getLedgerSummary,
  createReminder,
  getReminders,
  generateGstInvoiceAndUpi,
  getStudentProgressAndCutoff,
  evaluateMarksCutoff,
  build360Overview,
  format360DigestWhatsApp,
  getPulseStatus,
  updatePulseConfig,
  build12HourCheckInCard,
} = require('./autoBotEngine');
const {
  parseCustomEventInput,
  getFamilyHourlySchedule,
  updateHourlyMode,
  upsertCustomHourlyEvent,
} = require('./hourlyEventEngine');
const {
  createShopOrderAndPayLinks,
  confirmOrderPayment,
  listOrdersForUser,
  findOrderableCatalogForUser,
} = require('./waUpiPayService');
const {
  enrollStudentExamTrack,
  getDailyTutoLesson,
  getStudentExamReportCard,
} = require('./waExamCoachingService');
const {
  getCategoryMeta,
  registerOrUpdateBusiness,
  discoverNearbyBusinesses,
  submitBusinessReview,
} = require('./waBusinessDirectoryService');
const {
  getStaffAuthority,
  appointPincodeStaff,
  revokePincodeStaff,
  listPincodeStaff,
  getClassifiedPincodeSnapshot,
  moderateBusinessByStaff,
  sendPincodeBroadcast,
} = require('./pincodeAdminService');
const { getAdminFbLeadsFunnel } = require('./fbLeadCampaignEngine');
const {
  getUserDailyExecutionPlan,
  updateUserDailyPlanConfig,
  executeDailyBatchForUserBase,
  getDailyExecutionReport,
  formatUserDailyPlanWhatsApp,
  formatAdminDailyExecReportWhatsApp,
} = require('./dailyExecutionEngine');
const { normalizePhone } = require('./geo');

/**
 * Processes natural-language database reads & writes directly from WhatsApp text or voice transcripts.
 * Returns { handled: true, reply, buttons?, action? } or null if message should go to general AI.
 */
async function processWhatsAppDbQuery({ text, clean10, contactName, hubData }) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const pincode = hubData?.geo?.pincode || 'Tamil Nadu';
  const district = hubData?.geo?.district || 'Tamil Nadu';

  // 1. SAVE DOC / SAVE VAULT <docType> <docNumber>
  const vaultMatch = raw.match(/^(?:save\s+(?:doc|vault)|vault\s+save|சேமி)\s+([a-zA-Z0-9_\-\u0B80-\u0BFF]+)\s+(.+)$/i);
  if (vaultMatch) {
    const docType = vaultMatch[1].trim();
    const docNumber = vaultMatch[2].trim();
    const saved = await addFamilyVaultDoc({
      phone: clean10,
      doc_type: docType,
      doc_number: docNumber,
      notes: `Saved via WhatsApp (${pincode})`,
    });
    return {
      action: 'db_vault_write',
      reply:
        `🔐 *Saved to Family Vault (${pincode})!*\n` +
        `📄 *${saved.item.doc_type}:* \`${saved.item.doc_number}\`\n` +
        `📁 Total docs in your Vault: *${saved.vault.length}*\n\n` +
        `_Send *MY VAULT* anytime to view all saved document numbers._`,
      buttons: [
        { id: 'act_view_vault', title: '📁 View Vault' },
        { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
      ],
    };
  }

  // 2. VIEW VAULT
  if (/^(?:my\s+vault|vault|saved\s+docs|my\s+docs)$|^(?:பெட்டகம்|என் ஆவணங்கள்)$/i.test(lower)) {
    const docs = await getFamilyVault(clean10);
    const lines = docs.slice(0, 6).map((d, i) => `${i + 1}. *${d.doc_type}:* \`${d.doc_number}\``);
    return {
      action: 'db_vault_read',
      reply:
        `🔐 *Family Digital Vault (${pincode})*\n\n` +
        (lines.length ? lines.join('\n') : 'No saved documents yet.') +
        `\n\n➕ Save quickly:\nSend *SAVE DOC Aadhaar XXXX-1234* or *SAVE DOC Patta 142/3A*`,
      buttons: [
        { id: 'hub_family', title: '⬅️ Family Hub' },
        { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
      ],
    };
  }

  // 3. PETITION <subject> / COMPLAINT <subject> -> Real PostgreSQL citizen_petitions insert
  const petMatch = raw.match(/^(?:petition|complaint|grievance|மனு|புகார்)\s*[:\-]?\s+(.{4,})$/i);
  if (petMatch) {
    const { generateCitizenPetition } = require('./makkalSiaEngines');
    const subject = petMatch[1].trim();
    const pet = await generateCitizenPetition({
      phone: clean10,
      name: hubData?.profile?.full_name || contactName || `Citizen ${clean10.slice(-4)}`,
      pincode: hubData?.geo?.pincode || '',
      district: hubData?.geo?.district || '',
      subject,
      details: `${subject} (Filed via AISOLOGY WhatsApp +91 63810 29380)`,
      tier_id: 'collector',
    });
    const mlaLine = pet.authority?.mla
      ? `🗣️ MLA: *${pet.authority.mla.mla_name_en}* (${pet.authority.mla.email || pet.authority.mla.phone || ''})\n`
      : '';
    return {
      action: 'db_petition_write',
      reply:
        `📜 *Petition Drafted & Saved (DB)!*\n` +
        `🏛️ To: *${pet.authority?.title || district + ' Collector'}*\n` +
        `✉️ Email: ${pet.authority?.email || 'collrtvm@nic.in'}\n` +
        mlaLine +
        `\n📌 *Subject:* ${pet.subject}\n\n` +
        `${String(pet.body || '').slice(0, 520)}\n\n` +
        `🌐 Print / Share full PDF in AISOLOGY Web: https://aisology.win/`,
      buttons: [
        { id: 'act_my_mla', title: '🗣️ MLA & Collector' },
        { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
      ],
    };
  }

  // 4. UPDATE MY PROFILE ATTRIBUTE (MY CLASS / BOARD / EXAM / CROP / BUSINESS)
  const coachCmd = raw.match(/^(?:coach|board|set\s+board|set\s+class|set\s+exam)\s+(.{2,60})$/i);
  const attrMatch = raw.match(/^(?:my\s+)?(class|exam|crop|business|trade)\s*(?:is|:)?\s+(.{2,60})$/i);
  const attrVal = (coachCmd?.[1] || attrMatch?.[2] || '').trim();
  const attrField = coachCmd ? 'exam' : (attrMatch?.[1]?.toLowerCase() || '');
  const isReservedExamCmd = /^(?:report|scorecard|history|setup|mock|lesson|results?)$/i.test(attrVal);

  if ((coachCmd || attrMatch) && !isReservedExamCmd) {
    const isEdu = attrField === 'class' || attrField === 'exam';
    const col = isEdu ? 'academic_class' : 'area_of_interest';
    await pool.query(
      `UPDATE profiles SET ${col} = $1, updated_at = NOW() WHERE phone LIKE $2 OR whatsapp LIKE $2`,
      [attrVal, `%${clean10}%`]
    ).catch(() => {});

    if (isEdu) {
      const enrolled = await enrollStudentExamTrack({
        phone: clean10,
        trackInput: attrVal,
        full_name: contactName,
      }).catch(() => null);
      if (enrolled) {
        return {
          action: 'wa_exam_enrolled',
          reply:
            `🎓 *TestO & Tuto Coaching Activated!*\n` +
            `📚 *Track:* ${enrolled.track.label}\n` +
            `🏫 *Board:* *${enrolled.school_board}* (${enrolled.active_course_id})\n` +
            `🏆 *Total XP:* *${enrolled.total_xp} pts* • Tests Done: *${enrolled.tests_taken}*\n\n` +
            `Tap *📝 5-Q Online Mock* for a timed exam or *📚 Tuto Lesson* for today's study guide!`,
          buttons: [
            { id: 'act_mock_start', title: '📝 5-Q Online Mock' },
            { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
            { id: 'act_exam_setup', title: '🎯 Switch Track' },
          ],
        };
      }
    }

    if (hubData?.family?.id) {
      const mCol = isEdu ? 'academic_class' : 'crop_or_trade';
      await pool.query(
        `UPDATE family_members SET ${mCol} = $1, updated_at = NOW() WHERE family_id = $2 AND is_primary = true`,
        [attrVal, hubData.family.id]
      ).catch(() => {});
    }
    return {
      action: 'db_profile_update',
      reply: `✅ *Profile Updated in DB!*\nSaved ${isEdu ? '🎓 Class/Exam' : '🌱 Crop/Business'}: *${attrVal}* (${pincode}).\nSIA will personalize all your AI answers, schemes & quizzes automatically!`,
      buttons: [
        { id: isEdu ? 'hub_student' : attrField === 'crop' ? 'hub_agriculture' : 'hub_entrepreneur', title: '✨ Open Hub' },
        { id: 'act_open_hubs', title: '🏠 All 4 Hubs' },
      ],
    };
  }

  // 5. NATURAL READ: QUERY HISTORY
  if (/^(?:history|my history|my queries|recent queries)$|^(?:வரலாறு|முந்தைய கேள்விகள்)$/i.test(lower)) {
    const qRes = await pool.query(
      `SELECT input_type, active_hub, prompt, created_at FROM sia_query_logs WHERE phone = $1 ORDER BY created_at DESC LIMIT 5`,
      [clean10]
    ).catch(() => ({ rows: [] }));
    const lines = qRes.rows.map((r, i) => `${i + 1}. [${r.input_type}] ${(r.prompt || '').slice(0, 60)}`);
    return {
      action: 'db_history_read',
      reply:
        `🕒 *Your Recent SIA AI & DB Queries*\n\n` +
        (lines.length ? lines.join('\n') : 'No logged queries yet — ask anything by text, photo, PDF or voice!') +
        `\n\n🌐 Full view: https://cdn.aisology.win/app/`,
      buttons: [
        { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
        { id: 'act_send_app', title: '🌐 Open Web App' },
      ],
    };
  }

  // 6. NATURAL READ: LIVE NEWS / BULLETINS
  if (/^(?:news|updates|today news|daily news|bulletins)$|^(?:செய்தி|செய்திகள்|இன்றைய செய்தி)$/i.test(lower)) {
    const nRes = await pool.query(`SELECT module, title FROM public.daily_news ORDER BY created_at DESC LIMIT 4`).catch(() => ({ rows: [] }));
    const dbLines = nRes.rows.map((n, i) => `${i + 1}. *[${n.module}]* ${n.title}`);
    const staticBulletins = [
      '🏛️ *Patta RSO 31:* ₹0 (No sub-division) / ₹60 (Sub-division)',
      '🎓 *Student Stipends:* Pudhumai Penn & Tamil Pudhalvan ₹1,000/mo',
      '🌾 *TN Mandi:* Ponni Paddy ₹2,850/100kg • Turmeric ₹14,200/100kg',
      '🚀 *MSME Grants:* Udyam Free ₹0 • UYEGP 25% • PM MUDRA ₹20L',
    ];
    return {
      action: 'db_news_read',
      reply:
        `📰 *AISOLOGY Tamil Nadu Daily Briefing (${district})*\n\n` +
        (dbLines.length ? dbLines.join('\n') + '\n\n' : '') +
        staticBulletins.join('\n'),
      buttons: [
        { id: 'act_ent_schemes', title: '🚀 Startup Schemes' },
        { id: 'act_agri_mandi', title: '📊 Mandi Rates' },
        { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
      ],
    };
  }

  // 6b. NATURAL READ: EMERGENCY SOS HELPLINES & LOCAL DRIVERS
  if (/^(?:sos|emergency|helpline|108|112|181|1098|அவசரம்|உதவி\s*எண்)$/i.test(lower)) {
    const drivers = hubData?.local_services?.drivers || [];
    const drvLine = drivers[0] ? `\n🚗 Nearby RideO: *${drivers[0].name}* — 📞 ${drivers[0].phone || 'App'}` : '';
    return {
      action: 'db_sos_read',
      reply:
        `🚨 *Tamil Nadu Emergency SOS (${district} - ${pincode})*\n\n` +
        `🆘 Unified Emergency: *112*\n` +
        `🚑 Ambulance (108): *108*\n` +
        `👮 Police Control: *100*\n` +
        `👩 Women Helpline: *181* | 👧 Childline: *1098*\n` +
        `⚡ TANGEDCO EB: *1912* | 🏛️ CM Cell: *1100*` +
        drvLine,
      buttons: [
        { id: 'act_fam_ride', title: '🚗 Local Ride / Auto' },
        { id: 'act_my_mla', title: '🗣️ Collector & MLA' },
        { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
      ],
    };
  }

  // 7. NATURAL READ: DRIVERS / RIDEO IN PINCODE
  if ((/\b(?:driver|drivers|rideo)\b|drivers\s+near\s+me|\b(?:need|book|find|show)\s+(?:a\s+)?(?:auto|cab|taxi|ride)\b|^(?:auto|cab|taxi|ride|ஆட்டோ|கார்|டிரைவர்)$/i.test(lower)) && !/^(?:ride\s+book|book\s+ride|my\s+rides)\b/i.test(lower)) {
    const drivers = hubData?.local_services?.drivers || [];
    const lines = drivers.slice(0, 4).map((d, i) => `${i + 1}. *${d.name || 'Driver'}* (${d.vehicle_type || 'Auto'}${d.vehicle_number ? ' • ' + d.vehicle_number : ''}) — 📞 ${d.phone || 'Online'}`);
    return {
      action: 'db_drivers_read',
      reply:
        `🚗 *Verified Drivers Near ${pincode} (0% Surge)*\n\n` +
        (lines.length ? lines.join('\n') : 'No drivers listed for this pincode yet — check AISOLOGY App.') +
        `\n\n🌐 Track Live: https://cdn.aisology.win/app/`,
      buttons: [
        { id: 'hub_family', title: '⬅️ Family Hub' },
        { id: 'act_open_hubs', title: '🏠 All 4 Hubs' },
      ],
    };
  }

  // 8. NATURAL READ: RENTO TRACTORS / MACHINERY
  if ((/^(?:tractor|tractors|machinery|harvester|rento|rotavator|டிராக்டர்).*$/i.test(lower) || /\b(?:tractor|tractors|rento|harvester|rotavator)\b/i.test(lower) && !/\bhow\b|\bsubsidy\b|\bloan\b/i.test(lower)) && !/^(?:rent\s+book|book\s+rento|book\s+tractor)\b/i.test(lower)) {
    const mach = hubData?.local_services?.machinery || [];
    const lines = mach.slice(0, 4).map((m, i) => `${i + 1}. *${m.tamil_name || m.name}* — ₹${m.rate}/${m.unit || 'hr'} • 📞 ${m.whatsapp_number || m.phone}`);
    return {
      action: 'db_rento_read',
      reply:
        `🚜 *Agri Machinery Near ${district} (${pincode})*\n\n` +
        (lines.length ? lines.join('\n') : 'No machinery matched nearby yet — check RentO on the AISOLOGY App.') +
        `\n\n🌐 Book RentO: https://cdn.aisology.win/app/`,
      buttons: [
        { id: 'act_agri_mandi', title: '📊 Mandi Prices' },
        { id: 'act_open_hubs', title: '🏠 All 4 Hubs' },
      ],
    };
  }

  // 9. NATURAL READ: DEALO LOCAL STORES
  if (/^(?:deals|dealo|local\s+stores|local\s+deals|கடை).*$/i.test(lower) || /\b(?:find|show)\s+(?:local\s+)?(?:deals|stores|shops)\b/i.test(lower)) {
    const deals = hubData?.local_services?.deals || [];
    const lines = deals.slice(0, 4).map((d, i) => `${i + 1}. *${d.title}* — ₹${d.price}${d.unit ? '/' + d.unit : ''} • 📞 ${d.seller_whatsapp || d.seller_phone}`);
    return {
      action: 'db_dealo_read',
      reply:
        `🛒 *Zero-Commission Local Deals (${pincode})*\n\n` +
        (lines.length ? lines.join('\n') : 'No listings yet in your pincode.') +
        `\n\n➕ Post your product free: Send *SELL Onion 45*`,
      buttons: [
        { id: 'act_ent_schemes', title: '🚀 Startup Schemes' },
        { id: 'act_open_hubs', title: '🏠 All 4 Hubs' },
      ],
    };
  }

  // 10. NATURAL READ: GROUPO SHG GROUPS
  if (/^(?:shg|group|groups|groupo|மகளிர் குழு)$/i.test(lower) || /\b(?:find|show)\s+(?:shg|group|groups)\b/i.test(lower)) {
    const groups = hubData?.local_services?.groups || [];
    const lines = groups.slice(0, 4).map((g, i) => `${i + 1}. *${g.name}* (${g.village || g.district}) • 📞 ${g.leader_phone}`);
    return {
      action: 'db_groupo_read',
      reply:
        `👥 *SHG & GroupO Ledgers (${district})*\n\n` +
        (lines.length ? lines.join('\n') : 'Start a village SHG savings ledger inside AISOLOGY GroupO!'),
      buttons: [
        { id: 'hub_entrepreneur', title: '⬅️ Biz Hub' },
        { id: 'act_open_hubs', title: '🏠 All 4 Hubs' },
      ],
    };
  }

  // 11. NATURAL READ: MY FAMILY MEMBERS
  if (/^(?:family|my family|members|குடும்பம்)$/i.test(lower)) {
    const list = (hubData?.members || [])
      .map((m, i) => `${i + 1}. *${m.member_name}* (${HUB_CONFIG[m.hub_category]?.icon || '👤'} ${m.hub_category}${m.academic_class ? ' • ' + m.academic_class : ''}${m.crop_or_trade ? ' • ' + m.crop_or_trade : ''})`)
      .join('\n');
    return {
      action: 'db_family_read',
      reply:
        `👨‍👩‍👧 *Household CRM (${pincode})*\n\n` +
        (list || '1. Household Head (You)') +
        `\n\n➕ Send *ADD STUDENT Kavin* or *MY CLASS 12th NEET* to update!`,
      buttons: [
        { id: 'act_fam_ride', title: '🚗 Local Ride' },
        { id: 'act_open_hubs', title: '🏠 Switch Hub' },
      ],
    };
  }

  // 12. 360-DEGREE DIGEST / DAILY BRIEFING
  if (/^(?:360|digest|summary|overview|today|morning|my\s+card|சுருக்கம்|இன்றைய\s+விவரம்)$/i.test(lower)) {
    const ov = await build360Overview(clean10);
    return {
      action: 'db_360_digest',
      reply: format360DigestWhatsApp(ov),
      buttons: [
        { id: 'form_expense', title: '💰 + Expense/Sale' },
        { id: 'form_reminder', title: '⏰ + Reminder' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 13. FAMILY BUDGET & BUSINESS KHATA WRITE ("SPENT Groceries 850", "INCOME Salary 32000", "SALE Rice 1800", "BIZ EXPENSE Stock 4500")
  const bizSaleMatch = raw.match(/^(?:biz\s+income|biz\s+sale|sale|sold\s+cash)\s+(.+?)\s+(\d+(?:\.\d+)?)$/i);
  if (bizSaleMatch) {
    const item = bizSaleMatch[1].trim();
    const amt = Number(bizSaleMatch[2]);
    const out = await recordLedgerEntry({
      phone: clean10,
      hub_scope: 'entrepreneur',
      entry_type: 'income',
      category: item,
      amount: amt,
      note: `WA Sale: ${item}`,
    });
    return {
      action: 'db_biz_sale_write',
      reply:
        `💼 *Business Sale Recorded!*\n🛍️ *${item}:* +₹${amt}\n` +
        `📊 *This Month:* Sales ₹${out.summary.biz_month_sales} | Expenses ₹${out.summary.biz_month_expense} | Net Profit *₹${out.summary.biz_net_profit}*`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const expenseMatch = raw.match(/^(?:spent|spend|expense|paid\s+bill|biz\s+expense|செலவு)\s+(.+?)\s+(\d+(?:\.\d+)?)$/i);
  if (expenseMatch) {
    const isBiz = /^biz\s+/i.test(raw);
    const cat = expenseMatch[1].trim();
    const amt = Number(expenseMatch[2]);
    const out = await recordLedgerEntry({
      phone: clean10,
      hub_scope: isBiz ? 'entrepreneur' : 'family',
      entry_type: 'expense',
      category: cat,
      amount: amt,
      note: `WA Expense: ${cat}`,
    });
    const mIn = isBiz ? out.summary.biz_month_sales : out.summary.family_month_income;
    const mOut = isBiz ? out.summary.biz_month_expense : out.summary.family_month_expense;
    return {
      action: 'db_expense_write',
      reply:
        `💸 *${isBiz ? 'Business' : 'Family'} Expense Saved!*\n🧾 *${cat}:* -₹${amt}\n` +
        `📊 *This Month:* In ₹${mIn} | Out *₹${mOut}* | Net ₹${mIn - mOut}`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'form_expense', title: '💰 + More Entry' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const incomeMatch = raw.match(/^(?:income|earned|salary|வரவு)\s+(.+?)\s+(\d+(?:\.\d+)?)$/i);
  if (incomeMatch) {
    const cat = incomeMatch[1].trim();
    const amt = Number(incomeMatch[2]);
    const out = await recordLedgerEntry({
      phone: clean10,
      hub_scope: 'family',
      entry_type: 'income',
      category: cat,
      amount: amt,
      note: `WA Income: ${cat}`,
    });
    return {
      action: 'db_income_write',
      reply:
        `💰 *Family Income Recorded!*\n💵 *${cat}:* +₹${amt}\n` +
        `📊 *Month Net Balance:* ₹${out.summary.family_net} (In ₹${out.summary.family_month_income} | Out ₹${out.summary.family_month_expense})`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 14. CUSTOMER CREDIT / UDHAAR & KHATA LEDGER ("UDHAAR Ravi 500", "PAID Ravi 500", "KHATA")
  const udhaarMatch = raw.match(/^(udhaar|credit|give|paid|received)\s+([a-zA-Z0-9\s.\u0B80-\u0BFF]{2,40}?)\s+(\d+(?:\.\d+)?)$/i);
  if (udhaarMatch) {
    const verb = udhaarMatch[1].toLowerCase();
    const party = udhaarMatch[2].trim();
    const amt = Number(udhaarMatch[3]);
    const isPaid = verb === 'paid' || verb === 'received';
    const out = await recordLedgerEntry({
      phone: clean10,
      hub_scope: 'entrepreneur',
      entry_type: isPaid ? 'udhaar_paid' : 'udhaar_give',
      category: 'udhaar_khata',
      party_name: party,
      amount: amt,
      note: `${isPaid ? 'Received from' : 'Given to'} ${party}`,
    });
    const remRow = out.summary.udhaar_parties.find((u) => u.party_name.toLowerCase() === party.toLowerCase());
    return {
      action: 'db_udhaar_write',
      reply:
        `📒 *Khata / Udhaar Updated!*\n👤 *${party}:* ${isPaid ? 'Received' : 'Credit Given'} ₹${amt}\n` +
        `📌 *${party} Balance Due:* *₹${remRow?.balance || 0}*\n` +
        `💼 *Total Store Pending Udhaar:* ₹${out.summary.pending_udhaar_total}`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:khata|udhaar|ledger|accounts|cashbook|கணக்கு|வரவு\s*செலவு)$/i.test(lower)) {
    const sum = await getLedgerSummary(clean10);
    const uLines = (sum?.udhaar_parties || []).slice(0, 5).map((u, i) => `${i + 1}. *${u.party_name}* — Due ₹${u.balance}`);
    return {
      action: 'db_khata_read',
      reply:
        `📒 *360° Family & Biz Cashbook*\n\n` +
        `🏡 *Family Month:* In ₹${sum?.family_month_income || 0} | Out ₹${sum?.family_month_expense || 0}\n` +
        `💼 *Biz Month:* Sales ₹${sum?.biz_month_sales || 0} | Profit *₹${sum?.biz_net_profit || 0}*\n\n` +
        `👥 *Pending Customer Udhaar (₹${sum?.pending_udhaar_total || 0}):*\n` +
        (uLines.length ? uLines.join('\n') : 'No pending Udhaar! Send *UDHAAR Ravi 500* or *PAID Ravi 500*.'),
      buttons: [
        { id: 'form_expense', title: '💰 + Entry Form' },
        { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 15. INSTANT GST INVOICE & UPI PAYMENT LINK ("BILL Rice 2 700", "GST 5000 18", "UPI 450")
  const billMatch = raw.match(/^(?:bill|invoice)\s+(.+?)\s+(\d+)\s+(\d+(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?))?$/i);
  if (billMatch) {
    const inv = await generateGstInvoiceAndUpi({
      phone: clean10,
      seller_name: hubData?.profile?.full_name || contactName || 'AISOLOGY Shop',
      item_title: billMatch[1].trim(),
      qty: Number(billMatch[2]),
      unit_price: Number(billMatch[3]),
      gst_pct: billMatch[4] ? Number(billMatch[4]) : 0,
      upi_id: hubData?.profile?.upi_id || '',
      record_sale: true,
    });
    return {
      action: 'db_invoice_create',
      reply:
        `🧾 *Invoice #${inv.invoice_no}*\n` +
        `🏪 *Seller:* ${inv.seller_name}\n` +
        `🛍️ *Item:* ${inv.qty} x ${inv.item_title} @ ₹${inv.unit_price}\n` +
        `➕ Subtotal: ₹${inv.subtotal}${inv.gst_pct ? ` + GST ${inv.gst_pct}% (₹${inv.gst_total})` : ''}\n` +
        `💵 *Grand Total:* *₹${inv.grand_total}*\n\n` +
        `📲 *1-Tap Customer UPI Pay Link:*\n${inv.upi_link}`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'hub_entrepreneur', title: '⬅️ Biz Menu' },
      ],
    };
  }

  const gstCalcMatch = raw.match(/^gst\s+(\d+(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?))?$/i);
  if (gstCalcMatch) {
    const baseAmt = Number(gstCalcMatch[1]);
    const pct = Number(gstCalcMatch[2] || 18);
    const inv = await generateGstInvoiceAndUpi({
      phone: clean10,
      seller_name: hubData?.profile?.full_name || 'AISOLOGY Shop',
      item_title: 'Taxable Supply',
      qty: 1,
      unit_price: baseAmt,
      gst_pct: pct,
      upi_id: hubData?.profile?.upi_id || '',
    });
    return {
      action: 'db_gst_calc',
      reply:
        `🧮 *GST Breakdown (${inv.gst_pct}%)*\n` +
        `• Base Amount: ₹${inv.subtotal}\n` +
        `• CGST (${inv.gst_pct / 2}%): ₹${inv.cgst} + SGST (${inv.gst_pct / 2}%): ₹${inv.sgst}\n` +
        `• *Total Payable:* *₹${inv.grand_total}*\n` +
        (inv.upi_link ? `\n📲 *UPI Link:* ${inv.upi_link}` : ''),
      buttons: [
        { id: 'hub_entrepreneur', title: '⬅️ Biz Menu' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 16. REMINDERS ("REMIND Pay EB bill tomorrow", "REMINDERS")
  const remCreateMatch = raw.match(/^(?:remind(?:\s+me)?|reminder|நினைவூட்டு)\s+(.{3,})$/i);
  if (remCreateMatch) {
    const out = await createReminder({ phone: clean10, title: remCreateMatch[1].trim() });
    const dueStr = new Date(out.reminder.due_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' });
    return {
      action: 'db_reminder_write',
      reply:
        `⏰ *Auto-Bot Reminder Scheduled!*\n📌 *${out.reminder.title}*\n🕒 Alert Time: ${dueStr} (${out.reminder.repeat_rule})\n📋 Active Reminders: *${out.pending_count}*`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'form_reminder', title: '⏰ + Reminder' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:reminders|my\s+reminders|alerts|நினைவூட்டல்)$/i.test(lower)) {
    const rData = await getReminders(clean10);
    const lines = (rData.reminders || []).filter((r) => !r.completed).slice(0, 5).map((r, i) => `${i + 1}. ⏰ *${r.title}* (${r.repeat_rule})`);
    return {
      action: 'db_reminders_read',
      reply:
        `⏰ *Your Scheduled Family Reminders*\n\n` +
        (lines.length ? lines.join('\n') : 'No active reminders yet.\nSend *REMIND Pay EB tomorrow* or tap below!'),
      buttons: [
        { id: 'form_reminder', title: '⏰ + Reminder Form' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 17. STUDENT PROGRESS REPORT & MARKS CUTOFF COUNSELOR
  if (/^(?:progress|my\s+progress|report\s+card|xp|score|மதிப்பெண்)$/i.test(lower)) {
    const prog = await getStudentProgressAndCutoff(clean10);
    return {
      action: 'db_student_progress',
      reply:
        `📊 *AISOLOGY Student 360° Progress (${pincode})*\n\n` +
        `🏆 *Total Learning XP:* *${prog?.total_xp || 100} pts*\n` +
        `📝 *TestO Points:* ${prog?.testo_points || 100} | *LMS Days:* ${prog?.lms_days_completed || 0}\n` +
        `🧠 *AI Homework Doubts Solved:* ${prog?.ai_doubts_solved || 0}\n\n` +
        `💡 _Send *QUIZ NEET* or *QUIZ TNPSC* to earn +15 XP per right answer!_`,
      buttons: [
        { id: 'act_stu_quiz', title: '📝 1-Tap Quiz' },
        { id: 'act_stu_schol', title: '🎓 Scholarships' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const cutoffMatch = raw.match(/^(cutoff|neet|tnea|tnpsc|marks)\s+(\d{2,3}(?:\.\d+)?)(?:\s+([a-zA-Z]+))?$/i);
  if (cutoffMatch) {
    const ev = evaluateMarksCutoff({
      stream: cutoffMatch[1],
      score: Number(cutoffMatch[2]),
      community: cutoffMatch[3] || 'BC',
    });
    return {
      action: 'db_cutoff_eval',
      reply:
        `🎯 *${ev.exam} Guidance (${ev.community})*\n` +
        `📌 *Score:* ${ev.score}\n\n` +
        `🏫 *Recommendation:* ${ev.band_recommendation}\n\n` +
        `💰 *Scholarship Check:* ${ev.scholarships_hint}\n` +
        `🌐 *Portal:* ${ev.portal}`,
      buttons: [
        { id: 'act_stu_schol', title: '🎓 Scholarships' },
        { id: 'act_tnega_list', title: '📜 First Grad Cert' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 18. DEALO SELLER STOREFRONT LOOKUP & MARK SOLD ("MY SHOP", "SOLD Honey")
  if (/^(?:my\s+shop|my\s+listings|my\s+store|என்\s+கடை)$/i.test(lower)) {
    const res = await pool.query(
      `SELECT title, price, status, created_at FROM market_listings WHERE seller_phone = $1 OR seller_whatsapp = $1 ORDER BY created_at DESC LIMIT 5`,
      [clean10]
    ).catch(() => ({ rows: [] }));
    const lines = res.rows.map((x, i) => `${i + 1}. *${x.title}* — ₹${x.price} [${x.status}]`);
    return {
      action: 'db_my_shop_read',
      reply:
        `🛍️ *Your Pincode DealO Listings (${pincode})*\n\n` +
        (lines.length ? lines.join('\n') : 'No listings posted yet! Tap below or send *SELL Honey 450*.'),
      buttons: [
        { id: 'form_sell', title: '🛒 + Sell Form' },
        { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const soldMatch = raw.match(/^sold\s+(.{2,60})$/i);
  if (soldMatch) {
    const term = soldMatch[1].trim();
    const upd = await pool.query(
      `UPDATE market_listings SET status = 'sold', updated_at = NOW()
       WHERE id IN (SELECT id FROM market_listings WHERE (seller_phone = $1 OR seller_whatsapp = $1) AND LOWER(title) LIKE $2 ORDER BY created_at DESC LIMIT 1)
       RETURNING title, price`,
      [clean10, `%${term.toLowerCase()}%`]
    ).catch(() => ({ rows: [] }));
    if (upd.rows[0]) {
      return {
        action: 'db_listing_sold',
        reply: `✅ Marked *${upd.rows[0].title}* (₹${upd.rows[0].price}) as *SOLD* in DealO DB!`,
        buttons: [
          { id: 'hub_entrepreneur', title: '⬅️ Biz Menu' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ],
      };
    }
  }

  // H12. 12-Hour Session-Active Pulse controls ("PAUSE PULSE", "START PULSE", "PULSE 12H", "PULSE", "CHECKIN")
  if (/^(?:pause|mute|stop|disable)\s+(?:pulse|checkin|check-in|12h)$/i.test(lower)) {
    await updatePulseConfig({ phone: clean10, enabled: false });
    return {
      action: 'wa_pulse_paused',
      reply: `🔕 *12-Hour Auto Check-Ins Paused.*\n\nYou can still text any question anytime, or send *START PULSE* whenever you want automatic 12-hour family/study/business check-ins back.`,
      buttons: [
        { id: 'act_pulse_resume', title: '🔔 Resume 12h Pulse' },
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const pulseHrsMatch = lower.match(/^(?:start|resume|enable|set)?\s*(?:pulse|checkin|check-in)(?:\s+(\d{1,2})\s*h?)?$/i);
  if (pulseHrsMatch || /^(?:stay\s+active|im\s+active|i'm\s+active)$/i.test(lower)) {
    const hrs = pulseHrsMatch?.[1] ? Math.max(6, Math.min(22, Number(pulseHrsMatch[1]))) : undefined;
    const status = await updatePulseConfig({ phone: clean10, enabled: true, interval_hours: hrs });
    const overview = await build360Overview(clean10);
    const card = build12HourCheckInCard(overview);
    return {
      action: 'wa_pulse_active',
      reply:
        `✅ *12-Hour WhatsApp Pulse Active (Every ${status?.interval_hours || 12}h)*\n` +
        `Every ~${status?.interval_hours || 12} hours, AISOLOGY sends a smart 1-tap question (Budget log, +15 XP Quiz, Mandi rate, or GST Bill) so tapping 1 button keeps your 24h free session continuously alive!\n\n` +
        card.message,
      buttons: card.buttons,
    };
  }

  // H13. Hourly Family Event Commands ("HOURLY", "TIMELINE", "HOURLY ALL", "HOURLY 4X", "HOURLY PAUSE", "ADD EVENT 7am ...")
  const customEv = parseCustomEventInput(raw);
  if (customEv) {
    await upsertCustomHourlyEvent({
      phone: clean10,
      ist_hour: customEv.ist_hour,
      hub_scope: hubData?.active_hub || 'family',
      title: customEv.title,
    });
    return {
      action: 'wa_hourly_custom_saved',
      reply:
        `🗓️ *Custom Hourly Family Event Saved!*\n` +
        `⏰ Every day at *${String(customEv.ist_hour).padStart(2, '0')}:00 IST*: *${customEv.title}*\n\n` +
        `AISOLOGY will engage your family via WhatsApp automatically at this hour whenever your 24h window is active.`,
      buttons: [
        { id: 'act_hourly_plan', title: '🗓️ Hourly Plan' },
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:hourly\s+all|all\s+hours|every\s+hour)$/i.test(lower)) {
    const sched = await updateHourlyMode(clean10, 'hourly_all');
    return {
      action: 'wa_hourly_all',
      reply:
        `🔔 *Full Hourly Family Mode Activated (06:00–22:00 IST)!*\n` +
        `All *${sched.enabled_slots}* hourly family, student, farmer & business checkpoints are now active.\n\n` +
        `Send *HOURLY 4X* for peak hours only or *ADD EVENT 7pm Pooja* to add custom events!`,
      buttons: [
        { id: 'act_hourly_plan', title: '🗓️ Hourly Plan' },
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:hourly\s+4x|smart\s+plan|peak\s+hours|hourly\s+smart)$/i.test(lower)) {
    const sched = await updateHourlyMode(clean10, 'smart_4slots');
    return {
      action: 'wa_hourly_smart',
      reply:
        `⚡ *Peak Smart Family Hours Active (${sched.enabled_slots} Slots/Day)*\n` +
        `Tailored to your Household Members (8 AM, 12 PM, 5 PM, 8 PM + role-specific hours).`,
      buttons: [
        { id: 'act_hourly_all', title: '🔔 Hourly All' },
        { id: 'act_hourly_plan', title: '🗓️ Hourly Plan' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:hourly\s+pause|pause\s+hourly|mute\s+hourly)$/i.test(lower)) {
    await updateHourlyMode(clean10, 'paused');
    return {
      action: 'wa_hourly_paused',
      reply: `🔕 *Hourly Family Event Pushes Paused.*\n\nReply *HOURLY ALL* or *SMART PLAN* anytime to resume!`,
      buttons: [
        { id: 'act_hourly_smart', title: '⚡ Smart Peak' },
        { id: 'act_hourly_all', title: '🔔 Hourly All' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:2x\s+plan|morning\s+evening|light\s+mode|light\s+plan)$/i.test(lower)) {
    const plan = await updateUserDailyPlanConfig({ phone: clean10, mode: 'morning_evening' });
    return {
      action: 'wa_daily_2x',
      reply:
        `🌅 *Light 2X Daily Plan Activated!*\n` +
        `AISOLOGY will engage your family at *08:00 AM* & *08:00 PM IST* (+ custom reminders) without extra hourly pings.\n\n` +
        formatUserDailyPlanWhatsApp(plan),
      buttons: [
        { id: 'act_daily_plan', title: '🗓️ Daily Plan' },
        { id: 'act_hourly_smart', title: '⚡ Smart Peak' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:pause\s+plan|stop\s+daily|stop\s+plan|mute\s+daily)$/i.test(lower)) {
    await updateUserDailyPlanConfig({ phone: clean10, mode: 'paused' });
    return {
      action: 'wa_daily_paused',
      reply: `🔕 *Automated Daily Plan Paused.*\n\nYou can still send any question, photo, quiz, or payment anytime! Reply *START PLAN* or *2X PLAN* anytime to resume.`,
      buttons: [
        { id: 'act_daily_resume', title: '▶️ Resume Plan' },
        { id: 'act_daily_2x', title: '🌅 2X Light Plan' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:start\s+plan|resume\s+plan|resume\s+daily)$/i.test(lower)) {
    const plan = await updateUserDailyPlanConfig({ phone: clean10, mode: 'smart_4slots' });
    return {
      action: 'wa_daily_resumed',
      reply: `🔔 *Daily Plan Resumed (Peak Smart Mode)!*\n\n` + formatUserDailyPlanWhatsApp(plan),
      buttons: [
        { id: 'act_hourly_all', title: '🔔 Hourly All' },
        { id: 'act_daily_2x', title: '🌅 2X Light Plan' },
        { id: 'act_360_digest', title: '🌅 360° Brief' },
      ],
    };
  }

  if (/^(?:daily\s+plan|my\s+plan|daily\s+tasks|today\s+tasks)$/i.test(lower)) {
    const plan = await getUserDailyExecutionPlan(clean10);
    return {
      action: 'wa_daily_plan',
      reply: formatUserDailyPlanWhatsApp(plan),
      buttons: [
        { id: 'act_hourly_smart', title: '⚡ Smart Peak' },
        { id: 'act_daily_2x', title: '🌅 2X Light Plan' },
        { id: 'act_hourly_all', title: '🔔 Hourly All' },
      ],
    };
  }

  if (/^(?:hourly|schedule|timeline|today\s+plan|day\s+plan)$/i.test(lower)) {
    const sched = await getFamilyHourlySchedule(clean10);
    const activeRows = (sched?.events || []).filter((e) => e.enabled).slice(0, 8);
    const lines = activeRows.map((e) => `• *${String(e.ist_hour).padStart(2, '0')}:00 IST* — ${e.title}`).join('\n');
    return {
      action: 'wa_hourly_timeline',
      reply:
        `🗓️ *Your Family Hourly Plan (${sched?.mode || 'smart_4slots'})*\n` +
        `🕒 Now: *${sched?.current_ist_time || ''}* • Active Slots: *${sched?.enabled_slots || 0}/${sched?.total_slots || 17}*\n\n` +
        (lines || '• 08:00 Field/Ride\n• 12:00 Noon Brief\n• 17:00 Grocery/Quiz\n• 20:00 Family Tally') +
        `\n\n➕ Custom Event: \`ADD EVENT 7pm Tuition\`\n🔔 Full Day (6AM–10PM): \`HOURLY ALL\``,
      buttons: [
        { id: 'act_hourly_all', title: '🔔 Hourly All' },
        { id: 'act_hourly_smart', title: '⚡ Smart Peak' },
        { id: 'act_360_digest', title: '🌅 360° Brief' },
      ],
    };
  }

  // H14. Direct Shop / Service UPI Configuration, Ordering & Payment Facilitation
  const setUpiMatch = raw.match(/^(?:set\s+upi|my\s+upi|upi)\s+([a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9]{2,})$/i);
  if (setUpiMatch) {
    const newUpi = setUpiMatch[1].trim();
    await Promise.all([
      pool.query(`UPDATE profiles SET upi_id = $2, updated_at = NOW() WHERE phone = $1 OR whatsapp = $1`, [clean10, newUpi]).catch(() => {}),
      pool.query(`UPDATE market_listings SET seller_upi = $2 WHERE seller_phone = $1 OR seller_whatsapp = $1`, [clean10, newUpi]).catch(() => {}),
      pool.query(`UPDATE rento_machinery SET upi_id = $2 WHERE phone = $1 OR whatsapp_number = $1`, [clean10, newUpi]).catch(() => {}),
    ]);
    return {
      action: 'wa_set_shop_upi',
      reply:
        `✅ *Shop / Receiving UPI ID Verified & Saved!*\n` +
        `🆔 *UPI VPA:* \`${newUpi}\`\n` +
        `📱 *Linked Cell:* +91 ${clean10}\n\n` +
        `Whenever WhatsApp customers order your DealO products, RentO tractors or services, their scannable QR code & pay link automatically route 100% directly to \`${newUpi}\`!`,
      buttons: [
        { id: 'act_order_list', title: '🛒 Order + Pay QR' },
        { id: 'pay_myorders', title: '📦 My Orders' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const payShopMatch = raw.match(/^(?:pay\s+shop|pay)\s+([a-zA-Z0-9.\-_+@]{6,60})\s+(\d+(?:\.\d+)?)(?:\s+(.+))?$/i);
  if (payShopMatch) {
    const target = payShopMatch[1].trim();
    const amt = Number(payShopMatch[2]);
    const itemNote = payShopMatch[3]?.trim() || 'Direct Shop Purchase';
    const isUpi = target.includes('@');
    const sellerCell = isUpi ? clean10 : normalizePhone(target).clean10;
    if (sellerCell || isUpi) {
      const order = await createShopOrderAndPayLinks({
        order_type: 'product',
        item_title: itemNote,
        qty: 1,
        unit_price: amt,
        buyer_phone: clean10,
        buyer_name: contactName,
        seller_phone: sellerCell || clean10,
        seller_upi: isUpi ? target : '',
      });
      return {
        action: 'wa_pay_shop_order',
        orderToDispatch: order,
        reply:
          `💳 *Direct Shop Payment Ready (${order.order_no})*\n` +
          `🏪 *Shop:* ${order.seller_name} (+91 ${order.seller_phone})\n` +
          `🆔 *UPI ID:* \`${order.seller_upi}\`\n` +
          `💰 *Amount:* *₹${Number(order.total_amount).toFixed(2)}*\n` +
          `🔗 *Pay Page & Apps:* ${order.pay_page_url}\n` +
          `📷 _Sending scannable QR code image & Pay buttons now..._`,
        buttons: [
          { id: `pay_done_${order.order_no}`, title: '✅ Paid (Send UTR)' },
          { id: 'pay_myorders', title: '📦 My Orders' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ],
      };
    }
  }

  const orderMatch = raw.match(/^(?:order|buy|book\s+service)\s+(?:(\d+)\s+)?(.{2,70})$/i);
  if (orderMatch && !/^order\s+from\b/i.test(raw)) {
    const qty = orderMatch[1] ? Math.max(1, Number(orderMatch[1])) : 1;
    const term = orderMatch[2].trim();
    const catalog = await findOrderableCatalogForUser({
      pincode: hubData?.geo?.pincode,
      district: hubData?.geo?.district,
      query: term,
    });
    if (catalog.length > 0) {
      const chosen = catalog[0];
      const order = await createShopOrderAndPayLinks({
        order_type: chosen.order_type,
        item_id: chosen.id,
        item_title: chosen.title,
        qty,
        unit_price: Number(chosen.price || 0),
        buyer_phone: clean10,
        buyer_name: contactName,
        seller_phone: chosen.seller_whatsapp || chosen.seller_phone,
        seller_name: chosen.seller_name,
        seller_upi: chosen.seller_upi,
        notes: chosen.location_name || chosen.pincode || '',
      });
      return {
        action: 'wa_catalog_order_created',
        orderToDispatch: order,
        reply:
          `🛒 *Order Placed: ${order.order_no}*\n` +
          `📦 *${order.item_title} × ${order.qty}* — *₹${Number(order.total_amount).toFixed(2)}*\n` +
          `🏪 *Shop / Provider:* ${order.seller_name} (+91 ${order.seller_phone})\n` +
          `🆔 *UPI:* \`${order.seller_upi}\`\n` +
          `🔗 *Pay via GPay/PhonePe/QR:* ${order.pay_page_url}`,
        buttons: [
          { id: `pay_done_${order.order_no}`, title: '✅ Paid (Send UTR)' },
          { id: `pay_cod_${order.order_no}`, title: '💵 Cash on Delivery' },
          { id: 'pay_myorders', title: '📦 My Orders' },
        ],
      };
    }
    return {
      action: 'wa_order_not_found',
      reply: `🛍️ Could not find "*${term}*" in nearby shops.\nTap *🛒 Order + Pay QR* below to pick from live DealO products & RentO services — or pay any shop directly with \`PAY SHOP 9876543210 250 Milk\`.`,
      buttons: [
        { id: 'act_order_list', title: '🛒 Order + Pay QR' },
        { id: 'act_ent_deals', title: '🛍️ Local Deals' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const paidOrderMatch = raw.match(/^(?:paid\s+order|confirm\s+order)\s+(ORD-[A-Z0-9-]+)(?:\s+([A-Z0-9-]{4,30}))?$/i);
  if (paidOrderMatch) {
    const ord = await confirmOrderPayment({
      orderNo: paidOrderMatch[1].toUpperCase(),
      actorPhone: clean10,
      utrRef: paidOrderMatch[2] || '',
      mode: paidOrderMatch[2] ? 'submitted' : 'paid',
    });
    if (ord) {
      return {
        action: 'wa_order_paid_updated',
        reply: `✅ *Order ${ord.order_no} Updated (${ord.payment_status.toUpperCase()})*\n💰 ₹${Number(ord.total_amount).toFixed(2)} • Shop: *${ord.seller_name}*${ord.utr_ref ? `\n🧾 UTR: ${ord.utr_ref}` : ''}`,
        buttons: [
          { id: 'pay_myorders', title: '📦 My Orders' },
          { id: 'act_360_digest', title: '🌅 360° Brief' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ],
      };
    }
  }

  if (/^(?:my\s+orders|orders|shop\s+orders|order\s+status)$/i.test(lower)) {
    const data = await listOrdersForUser(clean10);
    const bLines = data.bought.slice(0, 3).map((o) => `• *${o.order_no}*: ${o.item_title} — ₹${o.total_amount} [${o.payment_status.toUpperCase()}]`);
    const sLines = data.shop_received.slice(0, 3).map((o) => `• *${o.order_no}* from +91 ${o.buyer_phone}: ₹${o.total_amount} [${o.payment_status.toUpperCase()}]`);
    return {
      action: 'wa_list_orders',
      reply:
        `📦 *Your Orders & Shop Receipts*\n\n` +
        `🛒 *Ordered (${data.bought.length}):*\n${bLines.join('\n') || '  None yet — send ORDER Rice or tap Order + Pay QR.'}\n\n` +
        `🏪 *Shop Sales (${data.shop_received.length}):*\n${sLines.join('\n') || '  No shop orders yet.'}`,
      buttons: [
        { id: 'act_order_list', title: '🛒 Order + Pay QR' },
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // H15. TestO Online Exam Reports & Tuto Daily Coaching Capsule
  const lessonMatch = lower.match(/^(?:tuto|today\s+lesson|lesson|study\s+plan|coaching)(?:\s+(\d{1,3}))?$/);
  if (lessonMatch) {
    const dayNum = lessonMatch[1] ? Number(lessonMatch[1]) : undefined;
    const lesson = await getDailyTutoLesson({ phone: clean10, dayNumber: dayNum });
    return {
      action: 'wa_tuto_lesson',
      reply:
        `📚 *Tuto Daily Coaching • Day ${lesson.day_number}*\n` +
        `🎓 *${lesson.track_label} (${lesson.school_board})*\n` +
        `📖 *${lesson.chapter_title}*\n` +
        (lesson.topic_tamil_title ? `_${lesson.topic_tamil_title}_\n` : '') +
        `\n${lesson.summary_lines}\n\n` +
        `⏱️ ${lesson.estimated_minutes} mins • ⚡ Reward: *+${lesson.xp_reward} XP*`,
      buttons: [
        { id: `act_tuto_done_${lesson.course_id}_${lesson.day_number}`, title: '✅ Complete (+150XP)' },
        { id: 'act_mock_start', title: '📝 5-Q Online Mock' },
        { id: 'act_exam_setup', title: '🎯 Class & Exam' },
      ],
    };
  }

  if (/^(?:exam\s+report|scorecard|test\s+history|my\s+scorecard|exam\s+history)$/i.test(lower)) {
    const rep = await getStudentExamReportCard(clean10);
    const p = rep?.profile || {};
    const lines = (rep?.recent_tests || []).slice(0, 4).map((t, i) =>
      `${i + 1}. *${t.test_title}* — ${t.score} pts (${t.accuracy_percentage}% acc)`
    ).join('\n');
    return {
      action: 'wa_exam_report',
      reply:
        `📊 *TestO & Tuto Student Scorecard*\n` +
        `👤 *${p.full_name || 'Student'}* • ${p.track?.label || p.academic_class} (*${p.school_board}*)\n` +
        `🔥 Streak: *${p.current_streak || 1}d* • 🏆 Total XP: *${p.total_xp || 100}*\n` +
        `✅ Tuto Days Done: *${p.days_completed || 0}* • Avg Acc: *${p.avg_accuracy || 0}%*\n\n` +
        `*Recent Online Mocks:*\n${lines || '  No mocks completed yet — tap 5-Q Online Mock below!'}\n\n` +
        `🌐 Full Portal: https://cdn.aisology.win/testo/`,
      buttons: [
        { id: 'act_mock_start', title: '📝 5-Q Online Mock' },
        { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
        { id: 'act_exam_setup', title: '🎯 Switch Track' },
      ],
    };
  }

  // H16. Registered Family Business Onboarding + Cross-Family Discovery & Ordering
  // Format: "REGISTER BIZ <ShopName> | <Category> | <Products/Services> | [UPI]"
  const regBizMatch = raw.match(/^(?:register\s+biz|register\s+shop|add\s+biz|my\s+shop\s+reg)\s+(.+)$/i);
  if (regBizMatch) {
    const parts = regBizMatch[1].split('|').map((s) => s.trim()).filter(Boolean);
    const shopName = parts[0];
    const catHint = parts[1] || 'kirana_grocery';
    const services = parts[2] || parts[1] || 'Local Products & Services';
    const upiHint = parts[3] && parts[3].includes('@') ? parts[3] : '';
    const biz = await registerOrUpdateBusiness({
      phone: clean10,
      owner_name: contactName,
      shop_name: shopName,
      category: catHint,
      services_offered: services,
      upi_id: upiHint,
    });
    return {
      action: 'wa_biz_registered',
      reply:
        `🏢 *Business Published to AISOLOGY Family Network!*\n` +
        `🏪 *Shop:* *${biz.shop_name}* (${getCategoryMeta(biz.category).label})\n` +
        `📍 *Location:* ${biz.village || biz.district} (${biz.pincode || 'TN'})\n` +
        `💳 *Direct Cell / UPI:* +91 ${biz.owner_phone} • \`${biz.upi_id}\`\n\n` +
        `All registered families near ${biz.pincode || biz.district} can now order your products/services and pay directly via your UPI QR & Cell!`,
      buttons: [
        { id: 'act_browse_shops', title: '🏪 Nearby Shops' },
        { id: 'form_sell', title: '🛒 Add Item Price' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // "ORDER FROM <ShopName> <Item> <Amount>" — cross-family direct booking/purchase with QR & UPI
  const orderFromMatch = raw.match(/^order\s+from\s+(.+?)\s+(\d+(?:\.\d+)?)$/i);
  if (orderFromMatch) {
    const fullDesc = orderFromMatch[1].trim();
    const amt = Number(orderFromMatch[2]);
    const shops = await discoverNearbyBusinesses({
      pincode: hubData?.geo?.pincode,
      district: hubData?.geo?.district,
      limit: 20,
    });
    const descLower = fullDesc.toLowerCase();
    const matchedShop = shops.find((s) => descLower.startsWith(s.shop_name.toLowerCase())) || shops.find((s) => descLower.includes(s.shop_name.toLowerCase()));
    if (matchedShop) {
      const itemTitle = fullDesc.replace(new RegExp(matchedShop.shop_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '').trim() || `${matchedShop.shop_name} Order`;
      const order = await createShopOrderAndPayLinks({
        order_type: 'service',
        item_title: itemTitle,
        qty: 1,
        unit_price: amt,
        buyer_phone: clean10,
        buyer_name: contactName,
        seller_phone: matchedShop.owner_phone,
        seller_name: matchedShop.shop_name,
        seller_upi: matchedShop.upi_id,
        notes: `Cross-Family Order via ${matchedShop.shop_name}`,
      });
      return {
        action: 'wa_cross_family_biz_order',
        orderToDispatch: order,
        reply:
          `🛍️ *Ordered from Registered Family Business!*\n` +
          `🏪 *Shop:* ${matchedShop.shop_name} (+91 ${matchedShop.owner_phone})\n` +
          `📦 *Item/Service:* ${order.item_title} — *₹${Number(order.total_amount).toFixed(2)}*\n` +
          `🆔 *UPI:* \`${order.seller_upi}\`\n` +
          `🔗 *Pay / QR Link:* ${order.pay_page_url}`,
        buttons: [
          { id: `pay_done_${order.order_no}`, title: '✅ Paid (Send UTR)' },
          { id: `pay_cod_${order.order_no}`, title: '💵 Cash on Delivery' },
          { id: 'pay_myorders', title: '📦 My Orders' },
        ],
      };
    }
  }

  // "RATE <ShopName> <1-5> [Review]"
  const rateMatch = raw.match(/^rate\s+(.+?)\s+([1-5])(?:\s+(.+))?$/i);
  if (rateMatch) {
    const shopKw = rateMatch[1].trim();
    const stars = Number(rateMatch[2]);
    const txt = rateMatch[3]?.trim() || 'Trusted family business!';
    const found = await discoverNearbyBusinesses({ query: shopKw, limit: 1 });
    if (found[0]) {
      const rv = await submitBusinessReview({
        businessPhone: found[0].owner_phone,
        reviewerPhone: clean10,
        reviewerName: contactName,
        rating: stars,
        reviewText: txt,
      });
      return {
        action: 'wa_biz_rated',
        reply: `⭐ *Rated ${found[0].shop_name} (${stars}/5)!*\nNew Shop Rating: *${rv.rating_avg}★* (${rv.rating_count} family reviews).`,
        buttons: [
          { id: 'act_browse_shops', title: '🏪 Nearby Shops' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ],
      };
    }
  }

  const findShopMatch = lower.match(/^(?:find\s+shops?|search\s+shops?)\s+(.{2,50})$/);
  if (findShopMatch || /^(?:shops|nearby\s+shops|businesses|local\s+shops|stores|directory|family\s+shops)$/i.test(lower)) {
    const qKw = findShopMatch?.[1] ? findShopMatch[1].trim() : '';
    const shops = await discoverNearbyBusinesses({
      pincode: hubData?.geo?.pincode,
      district: hubData?.geo?.district,
      query: qKw,
      limit: 6,
    });
    const listTxt = shops.map((s, i) =>
      `${i + 1}. *${s.shop_name}* (${getCategoryMeta(s.category).short}) • ⭐${s.rating_avg}\n   📍 ${s.village || s.district} • 📞 +91 ${s.owner_phone}\n   🛍️ ${s.services_offered || 'Products & Services'}`
    ).join('\n');
    return {
      action: 'wa_discover_shops',
      reply:
        `🏪 *Registered Family Shops & Services (${hubData?.geo?.pincode || hubData?.geo?.district || 'TN'})*\n\n` +
        (listTxt || 'No shops matching that filter yet. Register your business in 2 taps below!') +
        `\n\n💡 Order in 1 line: \`ORDER FROM <ShopName> <Item> <₹>\``,
      buttons: [
        { id: 'act_browse_shops', title: '🏪 Pick & Pay Shop' },
        { id: 'act_biz_register', title: '🏢 Register My Biz' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // H17. Pincode Admin & Manager WhatsApp Desk (9486335870 & appointed Pincode Admins / Managers)
  const appointMatch = raw.match(/^(?:appoint|set|add)\s+(app_admin|admin|pincode_admin|manager|pincode_manager)\s+(\+?\d{10,12})\s+(all|\d{6})(?:\s+(.+))?$/i);
  if (appointMatch) {
    const rawRole = appointMatch[1].toLowerCase();
    const mappedRole = rawRole.includes('app') ? 'app_admin' : rawRole.includes('admin') ? 'pincode_admin' : 'pincode_manager';
    const targetCell = appointMatch[2];
    const targetPin = appointMatch[3].toUpperCase();
    const restParts = (appointMatch[4] || '').trim().split(/\s+/).filter(Boolean);
    const maybeSector = ['all', 'family', 'business', 'student', 'agriculture', 'civic'].includes((restParts[0] || '').toLowerCase()) ? restParts.shift().toLowerCase() : 'all';
    const dName = restParts.join(' ');
    try {
      const staff = await appointPincodeStaff({
        actorPhone: clean10,
        targetPhone: targetCell,
        role: mappedRole,
        pincode: targetPin,
        sector: maybeSector,
        displayName: dName,
        notifyWhatsApp: true,
      });
      return {
        action: 'wa_staff_appointed',
        reply:
          `✅ *Role Appointed Successfully!*\n` +
          `📱 *Cell:* +91 ${staff.phone}\n` +
          `🛡️ *Role:* *${staff.role}*\n` +
          `📍 *Pincode:* *${staff.pincode}* (${staff.sector})\n` +
          `✍️ Appointed by: +91 ${clean10} (Notified on WhatsApp!)`,
        buttons: [
          { id: 'adm_staff', title: '👥 Pincode Staff' },
          { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ],
      };
    } catch (err) {
      return {
        action: 'wa_staff_denied',
        reply: `⛔ *Appointment Not Permitted:* ${err.message}`,
        buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    }
  }

  const revokeMatch = raw.match(/^(?:revoke|remove)\s+(?:role|admin|manager|staff)\s+(\+?\d{10,12})(?:\s+(all|\d{6}))?$/i);
  if (revokeMatch) {
    try {
      const res = await revokePincodeStaff({
        actorPhone: clean10,
        targetPhone: revokeMatch[1],
        pincode: revokeMatch[2] || 'ALL',
      });
      return {
        action: 'wa_staff_revoked',
        reply: `🛑 *Revoked ${res.revoked_count} Pincode Role(s)* for +91 ${normalizePhone(revokeMatch[1]).clean10}.`,
        buttons: [
          { id: 'adm_staff', title: '👥 Pincode Staff' },
          { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
        ],
      };
    } catch (err) {
      return { action: 'wa_staff_denied', reply: `⛔ ${err.message}`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
  }

  const verifyBizMatch = raw.match(/^(verify|suspend)\s+(?:biz|shop)\s+(\+?\d{10,12})$/i);
  if (verifyBizMatch) {
    try {
      const isVer = verifyBizMatch[1].toLowerCase() === 'verify';
      const biz = await moderateBusinessByStaff({
        actorPhone: clean10,
        businessPhone: verifyBizMatch[2],
        verify: isVer ? true : undefined,
        active: isVer ? true : false,
      });
      return {
        action: 'wa_biz_moderated',
        reply: `${isVer ? '✅ *Verified' : '⛔ *Suspended'} Business:* *${biz.shop_name}* (+91 ${biz.owner_phone} • ${biz.pincode || 'TN'})`,
        buttons: [
          { id: 'adm_pending', title: '✅ Pending Verifs' },
          { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
        ],
      };
    } catch (err) {
      return { action: 'wa_staff_denied', reply: `⛔ ${err.message}`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
  }

  const bcastMatch = raw.match(/^pincode\s+broadcast\s+(all|\d{6})\s+(.{3,400})$/i);
  if (bcastMatch) {
    try {
      const bOut = await sendPincodeBroadcast({ actorPhone: clean10, pincode: bcastMatch[1], message: bcastMatch[2] });
      return {
        action: 'wa_pincode_broadcast',
        reply: `📢 *Pincode Broadcast Dispatched (${bOut.pincode})*\n✅ Sent to *${bOut.sent}/${bOut.eligible}* 24h-active WhatsApp users.`,
        buttons: [{ id: 'adm_summary', title: '🛡️ Admin Ops Desk' }],
      };
    } catch (err) {
      return { action: 'wa_staff_denied', reply: `⛔ ${err.message}`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
  }

  const dailyRunMatch = lower.match(/^(?:run\s+daily|execute\s+plan|wakeup|template\s+wakeup)(?:\s+(all|\d{6}))?$/);
  if (dailyRunMatch) {
    const auth = await getStaffAuthority(clean10);
    if (!auth.is_staff) {
      return {
        action: 'wa_staff_denied',
        reply: `🔒 Only App/Pincode Admins can run user-base batch dispatches.`,
        buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    }
    const isWakeup = lower.includes('wakeup');
    const reqPin = dailyRunMatch[1] ? dailyRunMatch[1].toUpperCase() : (auth.is_app_admin ? 'ALL' : auth.managed_pincodes[0]);
    if (reqPin === 'ALL' && !auth.is_app_admin) {
      return { action: 'wa_staff_denied', reply: `⛔ Only App Super Admin (9486335870) can run ALL-pincode batch.`, buttons: [{ id: 'adm_summary', title: '🛡️ Admin Ops Desk' }] };
    }
    if (reqPin !== 'ALL' && !auth.is_app_admin && !auth.managed_pincodes.includes(reqPin)) {
      return { action: 'wa_staff_denied', reply: `⛔ Not authorized for pincode ${reqPin}`, buttons: [{ id: 'adm_summary', title: '🛡️ Admin Ops Desk' }] };
    }
    const res = await executeDailyBatchForUserBase({
      triggerSource: 'manual_admin',
      actorPhone: clean10,
      pincodeScope: reqPin,
      includeTemplateWakeup: isWakeup,
      includeAdminDigest: false,
      forceResend: !isWakeup,
    });
    return {
      action: 'wa_admin_daily_executed',
      reply:
        `⚡ *Batch Execution Completed (${res.pincode_scope} • ${String(res.ist_hour).padStart(2, '0')}:00 IST)*\n` +
        `• Users Scanned: *${res.total_users_scanned}*\n` +
        `• Active 24h Sent: *${res.dispatched_interactive}*\n` +
        `• Template Wakeups Sent: *${res.dispatched_template}*\n` +
        `• Outside 24h Window: *${res.skipped_outside_24h}* | Paused: ${res.skipped_paused} | Failed: ${res.failed_count}\n` +
        `• Duration: *${res.duration_ms}ms*`,
      buttons: [
        { id: 'adm_daily_report', title: '📊 Daily Exec' },
        { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const dailyExecRepMatch = lower.match(/^(?:daily\s+exec|daily\s+report|user\s+base\s+plan)(?:\s+(all|\d{6}))?$/);
  if (dailyExecRepMatch) {
    const auth = await getStaffAuthority(clean10);
    if (!auth.is_staff) {
      return {
        action: 'wa_staff_denied',
        reply: `🔒 Daily Execution Ops Report is restricted to App/Pincode Admins.`,
        buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    }
    const rep = await getDailyExecutionReport({ actorPhone: clean10, pincode: dailyExecRepMatch[1] || '' });
    return {
      action: 'wa_admin_daily_report',
      reply: formatAdminDailyExecReportWhatsApp(rep),
      buttons: [
        { id: 'adm_daily_run', title: '▶️ Run Batch Now' },
        { id: 'adm_daily_wakeup', title: '🔔 Template Wake' },
        { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
      ],
    };
  }

  const fbLeadsMatch = lower.match(/^(?:fb\s+leads|ad\s+funnel|ad\s+leads)(?:\s+(all|\d{6}))?$/);
  if (fbLeadsMatch) {
    const auth = await getStaffAuthority(clean10);
    if (!auth.is_staff) {
      return {
        action: 'wa_staff_denied',
        reply: `🔒 Facebook Ad Lead Funnel is restricted to App/Pincode Admins.`,
        buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    }
    const f = await getAdminFbLeadsFunnel({ actorPhone: clean10, pincode: fbLeadsMatch[1] || '' });
    const t = f.totals || {};
    const pinLines = (f.by_pincode || [])
      .slice(0, 6)
      .map((p) => `📍 *${p.pincode}*: ${p.total_leads} Leads (✅${p.completed_cnt} • 🏪${p.business_cnt} • 🌾${p.farmer_cnt} • 🎓${p.student_cnt})`)
      .join('\n');
    return {
      action: 'wa_admin_fb_leads',
      reply:
        `📣 *Facebook Ad -> WhatsApp Lead Funnel (${f.selected_pincode})*\n\n` +
        `• Total Leads: *${t.total_leads || 0}* | Pin Classified: *${t.pincode_pinned_cnt || 0}*\n` +
        `• Completed Regs: *${t.completed_cnt || 0}*\n` +
        `• Roles: 🏪 *${t.business_cnt || 0}* Biz | 🌾 *${t.farmer_cnt || 0}* Farmer | 🎓 *${t.student_cnt || 0}* Student | 🏠 *${t.family_cnt || 0}* Family\n\n` +
        (pinLines ? `*By Pincode:*\n${pinLines}` : `_Run Click-to-WhatsApp ads pointing to +91 63810 29380!_`),
      buttons: [
        { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
        { id: 'adm_daily_report', title: '📊 Daily Exec' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const adminCmdMatch = lower.match(/^(?:admin|ops|pincode\s+summary|pincode\s+report|pincode\s+staff)(?:\s+(all|\d{6}))?$/);
  if (adminCmdMatch) {
    const auth = await getStaffAuthority(clean10);
    if (!auth.is_staff) {
      return {
        action: 'wa_staff_denied',
        reply: `🔒 *Admin / Pincode Ops Desk is restricted.*\nContact App Super Admin (+91 9486335870) to be appointed as Pincode Admin or Manager for your pincode.`,
        buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    }
    const reqPin = adminCmdMatch[1] ? adminCmdMatch[1].toUpperCase() : '';
    const snap = await getClassifiedPincodeSnapshot({ actorPhone: clean10, pincode: reqPin });
    if (lower.includes('staff')) {
      const stList = await listPincodeStaff({ actorPhone: clean10, pincode: reqPin });
      const lines = stList.slice(0, 8).map((s, i) => `${i + 1}. *+91 ${s.phone}* — ${s.role} (${s.pincode} • ${s.sector})`).join('\n');
      return {
        action: 'wa_admin_staff_list',
        reply:
          `👥 *Appointed Pincode Staff (${snap.selected_pincode})*\n\n` +
          (lines || 'None yet') +
          `\n\n➕ *Appoint Admin:* \`APPOINT ADMIN 9876543210 606703\`\n➕ *Appoint Manager:* \`APPOINT MANAGER 9123456789 606703\``,
        buttons: [
          { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
          { id: 'adm_pending', title: '✅ Pending Verifs' },
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
        ],
      };
    }

    const matrixLines = (snap.pincode_matrix || []).slice(0, 6).map((m) =>
      `📍 *${m.pincode}* (${m.district}): 👨‍👩‍👧${m.families_cnt} Fam | 🏪${m.businesses_cnt} Biz | 🛒${m.orders_cnt} Ord | 🏛️${m.petitions_cnt} Pet | 🛡️${m.staff_cnt}`
    ).join('\n');
    const c = snap.classified || {};
    return {
      action: 'wa_admin_ops_summary',
      reply:
        `🛡️ *AISOLOGY Pincode Ops Desk (${auth.highest_role.toUpperCase()})*\n` +
        `👤 *+91 ${auth.phone}* • Scope: *${snap.selected_pincode}*\n\n` +
        `📊 *Classified Counts:*\n` +
        `• Users/Families: *${(c.users_and_families || []).length}*\n` +
        `• Registered Shops: *${(c.businesses || []).length}*\n` +
        `• Shop Orders: *${(c.orders || []).length}* • Petitions: *${(c.petitions || []).length}*\n\n` +
        (matrixLines ? `*Pincode Breakdown:*\n${matrixLines}\n\n` : '') +
        `💡 Commands:\n• \`APPOINT ADMIN <cell> <pin>\`\n• \`APPOINT MANAGER <cell> <pin>\`\n• \`VERIFY BIZ <cell>\``,
      buttons: [
        { id: 'adm_staff', title: '👥 Pincode Staff' },
        { id: 'adm_pending', title: '✅ Pending Verifs' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const v2Hit = await require('./waV2ParityHandlers')
    .handleWaV2ParityQuery({ raw, lower, clean10, contactName, hubData })
    .catch((err) => {
      console.warn('[WA V2 PARITY WARN]', err.message);
      return null;
    });
  if (v2Hit) return v2Hit;

  return null;
}

/**
 * Builds a 360-degree Role & Media-Aware Prompt for Photos, PDFs, Math Problems, Leaf Scans & Invoices.
 */
function buildRoleAwareVisionPrompt({ rawText = '', hubData = null, inputType = 'image' }) {
  const caption = String(rawText || '').replace(/^\[(image|document|audio)\]\s*/i, '').trim();
  const lower = caption.toLowerCase();
  const activeHub = hubData?.active_hub || 'family';
  const loc = hubData?.geo?.pincode ? `${hubData.geo.district} (${hubData.geo.pincode})` : 'Tamil Nadu';

  const isMathOrStudent =
    activeHub === 'student' ||
    /\b(math|maths|solve|sum|equation|algebra|calculus|physics|chemistry|biology|neet|jee|tnpsc|question|homework|formula|exam|answer)\b|கணக்கு|வினா|பாடம்/i.test(lower);

  const isAgri =
    activeHub === 'agriculture' ||
    /\b(leaf|crop|pest|disease|soil|fertilizer|insect|fungus|paddy|rice|tomato|banana|turmeric|coconut|spray)\b|இலை|பயிர்|நோய்|உரம்|பூச்சி/i.test(lower);

  const isStartupOrBiz =
    activeHub === 'entrepreneur' ||
    /\b(udyam|gst|invoice|bill|loan|mudra|uyegp|pmegp|tanseed|business|shop|price|product|receipt|quotation)\b|பில்|கடன்|வணிகம்/i.test(lower);

  const userQuestion = caption ? `User request/caption: "${caption}".` : 'User shared this media without extra caption.';

  if (isMathOrStudent) {
    return (
      `You are AISOLOGY Student AI Tutor for Tamil Nadu (${loc}). Input type: ${inputType}.\n` +
      `${userQuestion}\n` +
      `Read the question/equation/diagram carefully from this ${inputType}:\n` +
      `1) Restate the exact question clearly.\n` +
      `2) Solve it step-by-step with crystal-clear math formulas or scientific reasoning.\n` +
      `3) State the final answer highlighted cleanly + 1 quick exam shortcut (Samacheer/NEET/TNPSC).\n` +
      `Reply concisely (max 900 chars) in Tamil + English key terms (or English if caption is English).`
    );
  }

  if (isAgri) {
    return (
      `You are TNAU Agronomy & Crop Doctor AI in ${loc}. Input type: ${inputType}.\n` +
      `${userQuestion}\n` +
      `Inspect the crop leaf/pest/soil/form:\n` +
      `1) Identify crop & exact disease, nutrient deficiency, or pest.\n` +
      `2) Give exact organic remedy + safe recommended spray dosage per litre/acre (TNAU standard).\n` +
      `3) Mention irrigation/weather precaution & when to file Crop Loss relief if severe.\n` +
      `Reply concisely (max 900 chars) in clear Tamil + English terms.`
    );
  }

  if (isStartupOrBiz) {
    return (
      `You are AISOLOGY TN MSME & Startup Advisor AI in ${loc}. Input type: ${inputType}.\n` +
      `${userQuestion}\n` +
      `Inspect this business bill, GST/Udyam/bank form, loan sheet, or product image:\n` +
      `1) Extract key numbers, amounts, GST/Udyam/tax items or product details.\n` +
      `2) Explain next steps & match applicable subsidies (Udyam Free ₹0, UYEGP 25%, PMEGP 15-35%, PM MUDRA ₹20L, TANSEED).\n` +
      `3) If it's a sellable product, give a ready 1-line DealO command: SELL <ItemName> <Price>.\n` +
      `Reply concisely (max 900 chars) in simple Tamil + English.`
    );
  }

  return (
    `You are SIA (மக்கள் AI) — 360-degree Family & Citizen Super-Assistant for ${loc}. Input type: ${inputType}.\n` +
    `${userQuestion}\n` +
    `Auto-classify what is inside this ${inputType} and answer completely:\n` +
    `- If School/Math/Exam question: transcribe & solve step-by-step with final answer.\n` +
    `- If Crop/Leaf/Pest: identify issue & give TNAU organic/spray dosage.\n` +
    `- If Govt Notice / Patta / Ration / EB Bill / TNeGA Form / Medical Rx: summarize in simple Tamil + English, list mandatory docs, warn official TNeGA fee (e.g., Patta ₹0 no sub-division / ₹60 sub-division), and suggest exact next step or Collector Petition.\n` +
    `- If Business Invoice / Loan / Product: summarize key figures & Udyam/MUDRA/DealO next step.\n` +
    `Keep response crisp & actionable (max 950 chars).`
  );
}

module.exports = {
  processWhatsAppDbQuery,
  buildRoleAwareVisionPrompt,
};
