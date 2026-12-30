const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const {
  HUB_CONFIG,
  normalizeHub,
  quickSetupUserAndFamily,
  getFamilyHub,
  addFamilyMember,
  switchActiveHub,
  getInstantQuizQuestion,
} = require('./familyService');
const {
  sendWhatsAppMessage,
  sendInteractiveButtons,
  sendInteractiveList,
  sendCtaUrlButton,
  downloadMetaMedia,
} = require('./whatsapp');
const { askAiCascade, transcribeAudioMessage, logSiaQuery, GEMINI_KEY_ACCESS_URL } = require('./aiRouter');
const { isFarmerProduceRateText } = require('./waV2ParityHandlers');
const { MOD_TAP_TO_CMD } = require('./waModuleServices');
const { synthesizeVoiceover } = require('./ttsService');
const { processWhatsAppDbQuery, buildRoleAwareVisionPrompt } = require('./waDbProcessor');
const { matchScenario, buildRichFallbackFromScenario, getScenarioCatalog } = require('./tnProblemSolver');
const { WHATSAPP_MENU_BLUEPRINT, handleWhatsAppFormFlow } = require('./waForms');
const { activateWhatsAppLogin } = require('./waAuthService');
const {
  completeReminder,
  fetchTargetedQuizQuestion,
  awardStudentQuizXp,
  build360Overview,
  getPulseStatus,
  updatePulseConfig,
  markPulseResponded,
} = require('./autoBotEngine');
const {
  acknowledgeHourlyEvent,
  getFamilyHourlySchedule,
  updateHourlyMode,
} = require('./hourlyEventEngine');
const { markDailyExecutionReplied } = require('./dailyExecutionEngine');
const {
  createShopOrderAndPayLinks,
  dispatchWhatsAppOrderPaymentOptions,
  confirmOrderPayment,
  findOrderableCatalogForUser,
} = require('./waUpiPayService');
const {
  enrollStudentExamTrack,
  startWhatsAppMockExam,
  gradeAndAdvanceWhatsAppMock,
  getDailyTutoLesson,
  completeTutoDayLesson,
} = require('./waExamCoachingService');
const {
  BUSINESS_CATEGORIES,
  getCategoryMeta,
  registerOrUpdateBusiness,
  discoverNearbyBusinesses,
  getBusinessStorefront,
  submitBusinessReview,
} = require('./waBusinessDirectoryService');
const {
  getStaffAuthority,
  getClassifiedPincodeSnapshot,
  moderateBusinessByStaff,
} = require('./pincodeAdminService');
const {
  normalizeAdRole,
  detectAdAttribution,
  upsertFbAdLead,
  completeRoleRegistrationFromLead,
} = require('./fbLeadCampaignEngine');

function buildStatutoryFallback(cleanMsg, context = {}) {
  const sc = matchScenario(cleanMsg, context.active_hub);
  return buildRichFallbackFromScenario(sc, cleanMsg, context);
}

/**
 * Unified AI Assistant with Multi-Model Cascade:
 * Meta Models -> Baseten -> User/Server Gemini -> SIA Bridge -> Statutory Fallback
 */
async function askSiaAi(message, context = {}) {
  const cleanMsg = String(message || '').trim();
  const geoCtx = context.pincode
    ? `User Pincode: ${context.pincode}, District: ${context.district || 'Tamil Nadu'}, Taluk: ${context.taluk || ''}.`
    : 'User Location: Tamil Nadu.';
  const hubCtx = `Active Hub: ${context.active_hub || 'family'}.`;
  const systemPrompt =
    `You are SIA (Super Intelligent Agent / மக்கள் AI) inside AISOLOGY App for Tamil Nadu.\n` +
    `${geoCtx} ${hubCtx}\n` +
    `Be Apple-simple: short, crisp, actionable (max 5-7 lines). Reply in simple Tamil + English terms if user writes Tamil, or clear English if user writes English. ` +
    `Cover Family (Patta RSO 31 ₹0 non-subdivision / ₹60 subdivision, Ration, MLA/Collector petitions), Student (10th/12th/NEET/TNPSC/Math step-by-step/TestO), Agriculture (TNAU crop advice, Mandi rates, RentO tractors), and Startup/Business (Udyam Free ₹0, TANSEED, UYEGP, PMEGP, MUDRA, DealO store, GroupO SHG).`;

  return askAiCascade({
    prompt: cleanMsg,
    systemPrompt,
    phone: context.phone || '6381029380',
    userGeminiKey: context.gemini_api_key || '',
    imageBase64: context.imageBase64 || '',
    imageMimeType: context.imageMimeType || 'image/jpeg',
    audioBase64: context.audioBase64 || '',
    audioMimeType: context.audioMimeType || 'audio/ogg',
    docBase64: context.docBase64 || '',
    docMimeType: context.docMimeType || 'application/pdf',
    prefer: context.prefer || 'meta',
    deepReasoning: Boolean(context.deepReasoning),
    fallbackBuilder: (p) => buildStatutoryFallback(p || cleanMsg, context),
  });
}

async function logOutboundAgentMessage(conversationId, customerId, bodyText) {
  if (!conversationId) return;
  try {
    await pool.query(
      `INSERT INTO messages (id, conversation_id, customer_id, sender_type, sender, content_type, content_text, content, status, created_at)
       VALUES (gen_random_uuid(), $1, $2, 'agent', 'agent', 'text', $3, $3, 'sent', NOW())`,
      [conversationId, customerId || null, bodyText]
    );
    await pool.query(
      `UPDATE conversations SET last_message_text = $1, last_message_at = NOW(), updated_at = NOW() WHERE id = $2`,
      [bodyText, conversationId]
    );
  } catch (err) {
    console.warn('[WA OUTBOUND LOG WARN]', err.message);
  }
}

async function setWaSession(clean10, step, activeHub, contextObj = {}) {
  try {
    await pool.query(
      `INSERT INTO whatsapp_sessions (phone, step, active_hub, context, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       ON CONFLICT (phone) DO UPDATE SET
         step = EXCLUDED.step,
         active_hub = COALESCE(EXCLUDED.active_hub, whatsapp_sessions.active_hub),
         context = COALESCE(EXCLUDED.context, whatsapp_sessions.context),
         updated_at = NOW()`,
      [clean10, step, activeHub || 'family', JSON.stringify(contextObj || {})]
    );
  } catch (err) {
    console.warn('[WA SESSION SAVE WARN]', err.message);
  }
}

async function getWaSession(clean10) {
  try {
    const res = await pool.query(`SELECT * FROM whatsapp_sessions WHERE phone = $1 LIMIT 1`, [clean10]);
    return res.rows[0] || null;
  } catch (_) {
    return null;
  }
}

async function sendHubPicker(to, hubData, bannerText) {
  const geo = hubData?.geo;
  const locText = geo?.pincode
    ? `📍 *${geo.village || geo.district}, ${geo.taluk || ''}, ${geo.district} - ${geo.pincode}*`
    : '📍 Tamil Nadu Super App';
  const body =
    (bannerText ? `${bannerText}\n\n` : '') +
    `${locText}\n📱 Cell & WhatsApp: *${hubData?.phone || ''}*\n` +
    `💬 Send *Text, Photo, PDF, Voice or Location Pin* anytime — or tap below:`;

  await sendInteractiveList(
    to,
    body,
    'Open Menu',
    WHATSAPP_MENU_BLUEPRINT.root_sections,
    {
      headerText: 'AISOLOGY • மக்கள் AI',
      footerText: 'Study, Mock Tests, AI Helper & Admissions',
    }
  );
  return body;
}

async function sendHubHome(to, hubId, hubData) {
  const loc = hubData?.geo
    ? `📍 *${hubData.geo.village || hubData.geo.district}* (${hubData.geo.pincode})`
    : '📍 Tamil Nadu';
  const svc = hubData?.local_services || {};
  const menuRows = WHATSAPP_MENU_BLUEPRINT.hub_menus[hubId] || WHATSAPP_MENU_BLUEPRINT.hub_menus.family;

  let body = '';
  let btnLabel = 'Choose Action';
  if (hubId === 'student') {
    body =
      `🎓 *Student Hub* • ${loc}\n` +
      `📚 *${svc.student_portal?.total_questions || 30145}+* NEET/TNPSC/School Qs • Send any Math/Science *Photo or PDF* anytime!\n\n👇 Tap a Student Tool or Quiz:`;
    btnLabel = 'Student Menu';
  } else if (hubId === 'agriculture') {
    const count = (svc.machinery || []).length;
    body =
      `🌾 *Agriculture Precision Hub* • ${loc}\n` +
      `🚜 *${count}* Tractors nearby • Send any *Crop Leaf Photo* for instant TNAU diagnosis!\n\n👇 Tap a Farmer Service:`;
    btnLabel = 'Farmer Menu';
  } else if (hubId === 'entrepreneur') {
    const dealsCount = (svc.deals || []).length;
    const grpCount = (svc.groups || []).length;
    body =
      `🚀 *Startup & Business Hub* • ${loc}\n` +
      `🛒 *${dealsCount}* DealO listings • 👥 *${grpCount}* Women SHG groups\nSend any *Bill/Deed Photo* or *SELL <Item> <Price>* anytime!\n\n👇 Tap a Business Service:`;
    btnLabel = 'Business Menu';
  } else {
    const memCount = (hubData?.members || []).length || 1;
    const drvCount = (svc.drivers || []).length;
    body =
      `🏠 *Family & Civic Hub* • ${loc}\n` +
      `👥 Family Profiles: *${memCount}* • 🚗 RideO Drivers: *${drvCount}*\n\n👇 Pick a Form, e-Sevai Shield or Local Service:`;
    btnLabel = 'Family Menu';
  }

  await sendInteractiveList(
    to,
    body,
    btnLabel,
    [{ title: `${HUB_CONFIG[hubId]?.title_en || 'Hub'} Actions`, rows: menuRows }],
    {
      headerText: HUB_CONFIG[hubId]?.title_ta || 'AISOLOGY Hub',
      footerText: 'Apple-Simple • Same DB Across App & Web',
    }
  );
  return body;
}

async function promptExpressRoleStep({ to, clean10, contactName, role, hubData }) {
  const geo = hubData?.geo;
  const pinLabel = geo?.pincode ? `${geo.village || geo.district || 'TN'} (${geo.pincode})` : 'Tamil Nadu';
  if (role === 'business') {
    await setWaSession(clean10, 'onb_biz_details', 'entrepreneur', { role: 'business' });
    const msg =
      `🏪 *Business Registration • ${pinLabel}*\n\n` +
      `Reply in 1 line with your *Shop Name | Items/Services | UPI ID*\n` +
      `📌 _Example:_ \`Sri Murugan Stores | Rice, Oil, Groceries | murugan@okaxis\`\n\n` +
      `_Your storefront goes live for all local families in Pincode ${geo?.pincode || 'your area'}!_`;
    await sendInteractiveButtons(to, msg, [
      { id: 'onb_role_skip', title: '⏭️ Skip & Explore' },
      { id: 'act_open_hubs', title: '🏠 Open 4 Hubs' },
    ]);
    return msg;
  }
  if (role === 'farmer') {
    await setWaSession(clean10, 'onb_farmer_details', 'agriculture', { role: 'farmer' });
    const msg =
      `🌾 *Farmer Profile • ${pinLabel}*\n\n` +
      `Reply with your *Main Crop & Acres* (e.g., \`Paddy & Sugarcane 4 Acres\`)\n` +
      `_Unlocks Leaf Photo Doctor AI, TN Mandi Prices & Local RentO Tractors!_`;
    await sendInteractiveButtons(to, msg, [
      { id: 'onb_role_skip', title: '⏭️ Skip & Explore' },
      { id: 'act_open_hubs', title: '🏠 Open 4 Hubs' },
    ]);
    return msg;
  }
  if (role === 'student') {
    await setWaSession(clean10, 'onb_student_track', 'student', { role: 'student' });
    const msg =
      `🎓 *Student Registration • ${pinLabel}*\n\n` +
      `Tap your Class/Exam below or type e.g. \`12th NEET\`, \`10th CBSE\`, \`TNPSC Group 4\`:\n` +
      `_Unlocks 30,145+ TestO Mock Exams, Tuto Daily Lessons & Photo Math Tutor!_`;
    await sendInteractiveButtons(to, msg, [
      { id: 'stu_pick_10th', title: '🏫 10th/12th School' },
      { id: 'stu_pick_neet', title: '🩺 NEET / JEE / NDA' },
      { id: 'stu_pick_tnpsc', title: '🏛️ TNPSC / UPSC' },
    ]);
    return msg;
  }
  return finalizeOnboardingAndSendMagicLogin({ to, clean10, contactName, role: 'family', detailsText: '', hubData });
}

async function sendOnboardingRoleSelector({ to, clean10, hubData, bannerPrefix = '' }) {
  const geo = hubData?.geo;
  const pinTxt = geo?.pincode ? `📍 *Classified: ${geo.village || geo.district}, ${geo.district} (${geo.pincode})*` : '📍 Step 1: Pincode Ready';
  const mlaTxt = hubData?.authority?.mla?.mla_name_en ? `\n🏛️ MLA: *${hubData.authority.mla.mla_name_en}*` : '';
  await setWaSession(clean10, 'awaiting_ad_role', 'family', {});
  const msg =
    `${bannerPrefix ? bannerPrefix + '\n\n' : ''}${pinTxt}${mlaTxt}\n\n` +
    `👤 *Select Your Category to Personalize Your AISOLOGY App:*\n` +
    `Tap Business, Farmer or Student below (or reply *FAMILY* for Family/TNeGA Hub):`;
  await sendInteractiveButtons(to, msg, [
    { id: 'onb_role_business', title: '🏪 Business / Shop' },
    { id: 'onb_role_farmer', title: '🌾 Farmer / Agri' },
    { id: 'onb_role_student', title: '🎓 Student / Exam' },
  ]);
  return msg;
}

async function finalizeOnboardingAndSendMagicLogin({ to, clean10, contactName, role, detailsText, hubData }) {
  const res = await completeRoleRegistrationFromLead({
    phone: clean10,
    fullName: hubData?.profile?.full_name || contactName,
    contactName,
    pincode: hubData?.geo?.pincode || '',
    role,
    detailsText,
  });
  await setWaSession(clean10, 'ready', res.hub_key, {});
  const geo = res.hub_data?.geo || hubData?.geo;
  const pinBanner = geo?.pincode ? `📍 *Pincode ${geo.pincode} (${geo.village || geo.district}, ${geo.district})*` : '📍 *Tamil Nadu*';
  const msg =
    `🎉 *Registration Active & Profile Ready!*\n` +
    `${pinBanner}\n` +
    `📱 Cell & WA: *${clean10}*\n\n` +
    `${res.role_summary_text}\n\n` +
    `🌐 *1-Tap Auto-Login Web App:*\n👉 ${res.magic_url}\n` +
    `📱 *Android Flutter APK:*\n👉 https://r2.aisology.win/supro-app.apk\n` +
    `🔐 _Use your WhatsApp OTP & 4-Digit PIN identically across Mobile & Web App._`;
  await sendInteractiveButtons(to, msg, [
    { id: `hub_${res.hub_key}`, title: '✨ Open My Hub' },
    { id: 'act_wa_login_otp', title: '🔐 Get Login OTP' },
    { id: 'act_open_hubs', title: '🏠 Open 4 Hubs' },
  ]);
  return msg;
}

/**
 * Main Apple-Simple WhatsApp Concierge Handler (1-2 taps end-to-end)
 */
async function handleWhatsAppAssistant({
  from_number,
  contactName,
  msgType,
  mediaId,
  text,
  buttonId,
  listId,
  location,
  referral = null,
  conversationId,
  customerId,
}) {
  const { clean10 } = normalizePhone(from_number);
  if (!clean10) return;

  let actionId = buttonId || listId || '';
  const rawText = String(text || '').trim();
  const lower = rawText.toLowerCase();

  let hubData = await getFamilyHub(clean10);
  const session = await getWaSession(clean10);
  const adAttr = detectAdAttribution({ referral, rawText });

  // Track 12h check-in, hourly & daily execution responsiveness automatically on any incoming interaction
  markPulseResponded(clean10, actionId || (rawText ? rawText.slice(0, 40) : msgType)).catch(() => {});
  acknowledgeHourlyEvent(clean10, actionId || (rawText ? rawText.slice(0, 40) : msgType)).catch(() => {});
  markDailyExecutionReplied(clean10, actionId || (rawText ? rawText.slice(0, 40) : msgType)).catch(() => {});

  // 0. Save Gemini API key anytime user pastes AIza... on WhatsApp!
  const geminiMatch = rawText.match(/\b(AIza[0-9A-Za-z_-]{20,})\b/);
  if (geminiMatch) {
    const gKey = geminiMatch[1];
    hubData = await quickSetupUserAndFamily({
      phone: clean10,
      full_name: contactName,
      gemini_api_key: gKey,
      hub_category: session?.active_hub || hubData?.active_hub || 'family',
    });
    const nextHint = hubData?.geo?.pincode
      ? `✅ Everything is set for *${hubData.geo.district} (${hubData.geo.pincode})*! Ask anything now.`
      : `📍 Now send your *6-digit Pincode* (or 📎 *Location Pin*) to unlock local village & pincode services!`;
    const reply =
      `🔑 *Gemini API Key Saved Successfully!*\n\n` +
      `Your WhatsApp & AISOLOGY App now use *Meta AI + Gemini AI Fallback* automatically.\n${nextHint}`;
    await sendInteractiveButtons(from_number, reply, [
      { id: 'act_open_hubs', title: '🏠 Open 4 Hubs' },
      { id: 'act_send_app', title: '🌐 Open Web App' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, reply);
    return;
  }

  // 0b. Explicit "Set Gemini Key" action or keyword
  if (actionId === 'act_set_gemini' || lower === 'gemini' || lower === 'set gemini' || lower === 'api key' || lower === 'gemini key') {
    const msg =
      `🔑 *Set Your Free Gemini API Key (Set It Now)*\n\n` +
      `1️⃣ Tap *Set It Now ↗* below (Google AI Studio)\n` +
      `2️⃣ Tap *"Create API Key"* and copy (\`AIza...\`)\n` +
      `3️⃣ Paste the \`AIza...\` key right here on WhatsApp or in AISOLOGY App!\n\n` +
      `⚡ AISOLOGY cascades *Meta AI + Gemini AI + Tamil Playbooks* automatically.`;
    await sendCtaUrlButton(from_number, msg, {
      displayText: '🔑 Set It Now ↗',
      url: GEMINI_KEY_ACCESS_URL,
      headerText: 'Dual AI Fallback Setup',
      footerText: 'Paste AIza... here after creating key',
    });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  // 0c. Facebook / Instagram Ad Click-to-WhatsApp Referral OR explicit Register Campaign Trigger
  if ((adAttr.is_ad_arrival || /^(?:register|signup|onboard|join\s+supro|join\s+aisology)$/i.test(lower)) && !actionId) {
    hubData = await quickSetupUserAndFamily({
      phone: clean10,
      full_name: contactName,
      pincode: adAttr.inline_pincode || undefined,
      hub_category: adAttr.intended_role === 'business' ? 'entrepreneur' : adAttr.intended_role === 'farmer' ? 'agriculture' : adAttr.intended_role === 'student' ? 'student' : 'family',
      markWhatsappInbound: true,
    }).catch(() => hubData);

    const knownPin = adAttr.inline_pincode || hubData?.geo?.pincode || '';
    await upsertFbAdLead({
      phone: clean10,
      fullName: contactName,
      pincode: knownPin,
      leadSource: adAttr.is_ad_arrival ? adAttr.lead_source : 'organic',
      adId: adAttr.ad_id,
      campaignName: adAttr.campaign_name || 'Direct WA Registration',
      headline: adAttr.headline,
      body: adAttr.body,
      ctwaClid: adAttr.ctwa_clid,
      sourceUrl: adAttr.source_url,
      intendedRole: adAttr.intended_role,
      funnelStage: knownPin ? 'pincode_pinned' : 'clicked_ad',
    }).catch(() => {});

    if (knownPin) {
      if (adAttr.intended_role && adAttr.intended_role !== 'unknown') {
        const msg = await promptExpressRoleStep({ to: from_number, clean10, contactName, role: adAttr.intended_role, hubData });
        await logOutboundAgentMessage(conversationId, customerId, msg);
        return;
      }
      const msg = await sendOnboardingRoleSelector({
        to: from_number,
        clean10,
        hubData,
        bannerPrefix: `👋 *Welcome${contactName && !contactName.startsWith('WhatsApp User') ? ' ' + contactName : ''} to AISOLOGY மக்கள் AI!*`,
      });
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }

    await setWaSession(clean10, 'awaiting_ad_pincode', 'family', {
      intendedRole: adAttr.intended_role,
      leadSource: adAttr.lead_source,
    });
    const roleHint =
      adAttr.intended_role === 'business'
        ? '🏪 *Business Registration Selected!*\n'
        : adAttr.intended_role === 'farmer'
          ? '🌾 *Farmer Profile Selected!*\n'
          : adAttr.intended_role === 'student'
            ? '🎓 *Student Coaching Selected!*\n'
            : '';
    const promptMsg =
      `👋 *வணக்கம்${contactName && !contactName.startsWith('WhatsApp User') ? ' ' + contactName : ''}! Welcome to AISOLOGY*\n` +
      roleHint +
      `📱 Cell & WA: *${clean10}*\n` +
      `🌐 *Web App:* https://aisology.win/  |  📱 *Android APK:* https://r2.aisology.win/supro-app.apk\n\n` +
      `📍 *Step 1/2 — Enter Your 6-Digit Pincode* (e.g., \`606703\`)\n` +
      `_(Or tap a Role Button below, or share 📎 Location Pin!)_`;
    await sendInteractiveButtons(from_number, promptMsg, [
      { id: 'onb_role_business', title: '🏪 Business / Shop' },
      { id: 'onb_role_farmer', title: '🌾 Farmer / Agri' },
      { id: 'onb_role_student', title: '🎓 Student / Exam' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, promptMsg);
    return;
  }

  // 0d. Express Ad-Onboarding Role Buttons & Multi-Step Role Capture
  if (actionId.startsWith('onb_role_') && actionId !== 'onb_role_skip') {
    const pickedRole = normalizeAdRole(actionId.replace('onb_role_', ''));
    const hasPin = Boolean(hubData?.geo?.pincode);
    await upsertFbAdLead({
      phone: clean10,
      fullName: contactName,
      pincode: hubData?.geo?.pincode || '',
      intendedRole: pickedRole,
      funnelStage: hasPin ? 'role_selected' : 'clicked_ad',
    }).catch(() => {});

    if (!hasPin) {
      await setWaSession(clean10, 'awaiting_ad_pincode', 'family', { intendedRole: pickedRole });
      const msg =
        `✅ *${pickedRole.toUpperCase()} Track Selected!*\n\n` +
        `📍 *Step 1/2 — Send your 6-digit Pincode* (e.g. \`606703\`) or tap 📎 *Location Pin* so we classify your village & local Hub first!`;
      await sendWhatsAppMessage(from_number, msg);
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }

    const msg = await promptExpressRoleStep({ to: from_number, clean10, contactName, role: pickedRole, hubData });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'onb_role_skip') {
    const rRole = session?.context?.role || (hubData?.active_hub === 'entrepreneur' ? 'business' : hubData?.active_hub === 'agriculture' ? 'farmer' : hubData?.active_hub === 'student' ? 'student' : 'family');
    const msg = await finalizeOnboardingAndSendMagicLogin({ to: from_number, clean10, contactName, role: rRole, detailsText: '', hubData });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (session?.step === 'awaiting_ad_role' && /^(?:family|home|citizen|business|shop|farmer|agri|student|குடும்ப)$/i.test(lower) && !actionId) {
    const pickedRole = normalizeAdRole(lower);
    const msg = await promptExpressRoleStep({ to: from_number, clean10, contactName, role: pickedRole, hubData });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (session?.step === 'onb_biz_details' && rawText && !actionId && !/^(?:menu|hi|hello|cancel)$/i.test(lower)) {
    const msg = await finalizeOnboardingAndSendMagicLogin({ to: from_number, clean10, contactName, role: 'business', detailsText: rawText, hubData });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (session?.step === 'onb_farmer_details' && rawText && !actionId && !/^(?:menu|hi|hello|cancel)$/i.test(lower)) {
    const msg = await finalizeOnboardingAndSendMagicLogin({ to: from_number, clean10, contactName, role: 'farmer', detailsText: rawText, hubData });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if ((actionId.startsWith('stu_pick_') || (session?.step === 'onb_student_track' && rawText && !actionId)) && !/^(?:menu|hi|hello|cancel)$/i.test(lower)) {
    const trackMap = { stu_pick_10th: '10th TNSB', stu_pick_neet: 'NEET', stu_pick_tnpsc: 'TNPSC Group 4' };
    const trackText = trackMap[actionId] || rawText;
    const msg = await finalizeOnboardingAndSendMagicLogin({ to: from_number, clean10, contactName, role: 'student', detailsText: trackText, hubData });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  // 1. Handle GPS Location Pin OR explicit 6-digit Tamil Nadu Pincode anywhere!
  const pinMatch = rawText.match(/\b(6\d{5})\b/);
  if (msgType === 'location' && location?.latitude && location?.longitude) {
    hubData = await quickSetupUserAndFamily({
      phone: clean10,
      full_name: contactName,
      latitude: location.latitude,
      longitude: location.longitude,
      hub_category: session?.active_hub || hubData?.active_hub || 'family',
    });
    if (hubData?.geo?.pincode) {
      await upsertFbAdLead({ phone: clean10, fullName: contactName, pincode: hubData.geo.pincode, funnelStage: 'pincode_pinned' }).catch(() => {});
    }
    if (session?.step === 'awaiting_ad_pincode' || session?.step === 'awaiting_location') {
      const intended = session?.context?.intendedRole;
      if (intended && intended !== 'unknown') {
        const msg = await promptExpressRoleStep({ to: from_number, clean10, contactName, role: intended, hubData });
        await logOutboundAgentMessage(conversationId, customerId, msg);
        return;
      }
      const msg = await sendOnboardingRoleSelector({ to: from_number, clean10, hubData });
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }
    await setWaSession(clean10, 'ready', hubData.profile?.active_hub || 'family');
    const geminiTip = !hubData?.setup_status?.has_gemini_key
      ? `\n\n🔑 *Optional AI Boost:* Set your free Gemini key (\`Set It Now\`): ${GEMINI_KEY_ACCESS_URL} and paste \`AIza...\` here!`
      : '';
    const sent = await sendHubPicker(from_number, hubData, `✅ *Location Pinned Automatically!*${geminiTip}`);
    await logOutboundAgentMessage(conversationId, customerId, sent);
    return;
  }

  if (pinMatch && (lower.startsWith('pin') || lower === pinMatch[1] || !hubData?.registered || session?.step === 'awaiting_location' || session?.step === 'awaiting_ad_pincode')) {
    hubData = await quickSetupUserAndFamily({
      phone: clean10,
      full_name: contactName,
      pincode: pinMatch[1],
      hub_category: session?.active_hub || hubData?.active_hub || 'family',
    });
    await upsertFbAdLead({ phone: clean10, fullName: contactName, pincode: pinMatch[1], funnelStage: 'pincode_pinned' }).catch(() => {});
    if (session?.step === 'awaiting_ad_pincode' || session?.step === 'awaiting_location') {
      const intended = session?.context?.intendedRole;
      if (intended && intended !== 'unknown') {
        const msg = await promptExpressRoleStep({ to: from_number, clean10, contactName, role: intended, hubData });
        await logOutboundAgentMessage(conversationId, customerId, msg);
        return;
      }
      const msg = await sendOnboardingRoleSelector({ to: from_number, clean10, hubData });
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }
    await setWaSession(clean10, 'ready', hubData.profile?.active_hub || 'family');
    const geminiTip = !hubData?.setup_status?.has_gemini_key
      ? `\n\n🔑 *Optional AI Boost:* Set your free Gemini key (\`Set It Now\`): ${GEMINI_KEY_ACCESS_URL} and paste \`AIza...\` here!`
      : '';
    const sent = await sendHubPicker(from_number, hubData, `✅ *Pincode ${pinMatch[1]} Saved!*${geminiTip}`);
    await logOutboundAgentMessage(conversationId, customerId, sent);
    return;
  }

  // 1b. Update user/family head full name anytime from WhatsApp ("name Karthik" / "my name is Karthik")
  const nameMatch = rawText.match(/^(?:name|my\s+name\s+is|பெயர்)\s*[:\-]?\s+(.{2,60})$/i);
  if (nameMatch) {
    const newName = nameMatch[1].trim();
    hubData = await quickSetupUserAndFamily({
      phone: clean10,
      full_name: newName,
      hub_category: session?.active_hub || hubData?.active_hub || 'family',
      markWhatsappInbound: true,
    });
    const reply = `✅ *Name Updated Across Web, App & WhatsApp!*\n👤 *${hubData.profile?.full_name || newName}* (${clean10})${hubData?.geo?.pincode ? `\n📍 ${hubData.geo.district} - ${hubData.geo.pincode}` : ''}`;
    await sendInteractiveButtons(from_number, reply, [
      { id: 'act_open_hubs', title: '🏠 Open 4 Hubs' },
      { id: 'act_send_app', title: '📱 Web & App' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, reply);
    return;
  }

  // 2. If user is new / needs Location + optional Gemini Key setup (correlate users + profiles + families immediately!)
  if (!hubData?.registered && msgType !== 'image' && msgType !== 'audio' && msgType !== 'document' && !actionId && !session?.step?.startsWith('form_') && !/^(?:help|problems|scenarios|solve|tnega|esevai|sos|108|112|360|digest|summary|khata|udhaar|bill|gst|cutoff|neet|tnea|tnpsc|remind|spent|income|sale|petition\s+form|sell\s+form|vault\s+form)/i.test(lower)) {
    if (!hubData?.profile || !hubData?.family) {
      hubData = await quickSetupUserAndFamily({
        phone: clean10,
        full_name: contactName,
        hub_category: session?.active_hub || 'family',
        markWhatsappInbound: true,
      }).catch(() => hubData);
    }
    await setWaSession(clean10, 'awaiting_location', 'family');
    const greetName = contactName && !contactName.startsWith('WhatsApp User') ? ` ${contactName}` : '';
    const promptMsg =
      `👋 *வணக்கம்${greetName}!* Welcome to *AISOLOGY மக்கள் AI*\n\n` +
      `📱 Cell & WhatsApp: *${clean10}* _(Synced with Web & Mobile App)_\n\n` +
      `📍 *Step 1 — Pin Location:* Reply with your *6-digit Pincode* (e.g. *606703*) or send 📎 *Location*.\n` +
      `👤 *Optional Name:* Send *NAME Your Name* to personalize your Family Card.\n` +
      `🔑 *Step 2 — Set Gemini API Key (Set It Now):*\n👉 ${GEMINI_KEY_ACCESS_URL}\n_(Tap, create free key, and paste \`AIza...\` here for Meta + Gemini Dual AI!)_\n\n` +
      `💡 _Send *LOGIN* anytime for a 1-tap auto-login Web link!_`;
    await sendInteractiveButtons(from_number, promptMsg, [
      { id: 'act_set_gemini', title: '🔑 Set Gemini Key' },
      { id: 'act_open_hubs', title: '⚡ Open 4 Hubs' },
      { id: 'act_send_app', title: '📱 Web & App' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, promptMsg);
    return;
  }

  // 2b. Guided Multi-Step Forms & 10 TNeGA Fee-Shield Interactive Checklists
  if (!mediaId) {
    const formHit = await handleWhatsAppFormFlow({
      actionId,
      rawText,
      clean10,
      from_number,
      contactName,
      hubData,
      session,
      setWaSession,
    });
    if (formHit) {
      if (!formHit.alreadySent) {
        await sendInteractiveButtons(
          from_number,
          formHit.reply,
          formHit.buttons || [
            { id: 'act_open_hubs', title: '🏠 Master Menu' },
            { id: 'act_send_app', title: '🌐 Web & APK' },
          ]
        );
      }
      await logOutboundAgentMessage(conversationId, customerId, formHit.reply);
      return;
    }
  }

  // 3. Direct Invite / OTP / Onboarding / Hub Menu Triggers
  if (actionId === 'act_wa_login_otp') {
    const authSess = await activateWhatsAppLogin({
      fromNumber: from_number,
      extractedPhone: clean10,
      contactName,
    });
    const otpReply =
      `🔐 *AISOLOGY Instant Login OTP & Auto-Unlock*\n\n` +
      `🔢 *6-Digit OTP:* *${authSess.otp}*\n` +
      `🌐 *1-Tap Open Web App:*\n👉 ${authSess.magic_url}\n\n` +
      `✅ _Any waiting Web Browser or Android App screen for ${authSess.phone} has been unlocked automatically. After first login, use your 4-digit PIN anytime!_`;
    await sendInteractiveButtons(from_number, otpReply, [
      { id: 'onb_start', title: '👤 Setup Profile' },
      { id: 'act_open_hubs', title: '🏠 Open 4 Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, otpReply);
    return;
  }

  if (actionId === 'onb_start') {
    if (!hubData?.geo?.pincode) {
      await setWaSession(clean10, 'awaiting_ad_pincode', 'family', {});
      const askMsg =
        `👋 *Let's Personalize Your AISOLOGY Account!*\n\n` +
        `📍 *Step 1 — Select Your Role Below or Reply With Your 6-Digit TN Pincode* (e.g., \`606703\`):`;
      await sendInteractiveButtons(from_number, askMsg, [
        { id: 'onb_role_business', title: '🏪 Business / Shop' },
        { id: 'onb_role_farmer', title: '🌾 Farmer / Agri' },
        { id: 'onb_role_student', title: '🎓 Student / Exam' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, askMsg);
      return;
    }
    const roleMsg = await sendOnboardingRoleSelector({
      to: from_number,
      clean10,
      hubData,
      bannerPrefix: `👋 *Personalize AISOLOGY • ${contactName || clean10}*`,
    });
    await logOutboundAgentMessage(conversationId, customerId, roleMsg);
    return;
  }

  const isGreeting = ['hi', 'hii', 'hello', 'vanakkam', 'வணக்கம்', 'start'].includes(lower);
  if (isGreeting && (!hubData?.profile?.onboarding_completed || !hubData?.geo?.pincode)) {
    const webAppUrl = (process.env.SUPRO_WEB_APP_URL || 'https://aisology.win').replace(/\/+$/, '');
    const tgBot = (process.env.TELEGRAM_BOT_USERNAME || 'Aishleetech_bot').replace(/^@/, '');
    const welcomeInvite =
      `🌟 *வணக்கம்${contactName && !contactName.startsWith('WhatsApp User') ? ' ' + contactName : ''}! Welcome to AISOLOGY (aisology.win)*\n` +
      `_The Study of Super-Intelligence · by Aishlee Technology_\n\n` +
      `🚀 *Open Web App (Zero Install):*\n👉 ${webAppUrl}/\n` +
      `📱 *Download Android App (Flutter APK):*\n👉 https://r2.aisology.win/supro-app.apk\n` +
      `🎓 *First-Time Student ₹0 Bot (Telegram):*\n👉 https://t.me/${tgBot}\n\n` +
      `Opened our Web App or Android App? Tap *Get Login OTP* below to auto-unlock immediately, or tap *Setup Profile* to choose your Role!`;
    await sendInteractiveButtons(from_number, welcomeInvite, [
      { id: 'act_wa_login_otp', title: '🔐 Get Login OTP' },
      { id: 'onb_start', title: '👤 Setup Profile' },
      { id: 'act_open_hubs', title: '🏠 Open 4 Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, welcomeInvite);
    return;
  }

  if (actionId === 'act_open_hubs' || ['menu', 'hi', 'hello', 'vanakkam', 'வணக்கம்', 'hub', 'hubs', 'start'].includes(lower)) {
    await setWaSession(clean10, 'ready', hubData?.active_hub || 'family');
    const sent = await sendHubPicker(from_number, hubData, '✨ *AISOLOGY Simple Menu*');
    await logOutboundAgentMessage(conversationId, customerId, sent);
    return;
  }

  if (actionId === 'act_change_pin') {
    await setWaSession(clean10, 'awaiting_location', hubData?.active_hub || 'family');
    const msg = `📍 Send your new *6-digit Pincode* (e.g. *641001*) or share a WhatsApp *Location Pin*.`;
    await sendWhatsAppMessage(from_number, msg);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId.startsWith('hub_')) {
    const newHub = normalizeHub(actionId.replace('hub_', ''));
    await switchActiveHub(clean10, newHub);
    await setWaSession(clean10, 'ready', newHub);
    hubData = await getFamilyHub(clean10);
    const sent = await sendHubHome(from_number, newHub, hubData);
    await logOutboundAgentMessage(conversationId, customerId, sent);
    return;
  }

  // 4. One-Line Family Member Add ("add student Arjun 10th", "add farmer Mani")
  const addMemMatch = rawText.match(/^add\s+(family|student|agriculture|agri|farmer|entrepreneur|biz)\s+(.+)$/i);
  if (addMemMatch) {
    const cat = normalizeHub(addMemMatch[1]);
    const rest = addMemMatch[2].trim();
    const res = await addFamilyMember({
      head_phone: clean10,
      member_name: rest,
      hub_category: cat,
      relation: cat === 'student' ? 'child' : 'member',
    });
    const reply = `✅ Added *${res.member.member_name}* under *${HUB_CONFIG[cat].title_en}* (Cell/WA: ${clean10}).\nTotal family members: *${res.members.length}*`;
    await sendInteractiveButtons(from_number, reply, [
      { id: 'act_fam_view', title: '👥 View Family' },
      { id: `hub_${cat}`, title: `${HUB_CONFIG[cat].icon} Open Hub` },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, reply);
    return;
  }

  // 5. One-Line Entrepreneur Listing ("sell Ponni Rice 450")
  const sellMatch = rawText.match(/^sell\s+(.+?)\s+(\d+(?:\.\d+)?)$/i);
  if (sellMatch && hubData?.geo?.pincode) {
    const title = sellMatch[1].trim();
    const price = Number(sellMatch[2]);
    await pool.query(
      `INSERT INTO market_listings (seller_name, seller_phone, seller_whatsapp, title, category, price, pincode, district, location_name, status)
       VALUES ($1, $2, $2, $3, 'local_business', $4, $5, $6, $7, 'active')`,
      [
        hubData.profile?.full_name || contactName || 'Local Seller',
        clean10,
        title,
        price,
        hubData.geo.pincode,
        hubData.geo.district,
        hubData.geo.village || hubData.geo.district,
      ]
    );
    const reply = `✅ *Listed in DealO (${hubData.geo.pincode})!*\n🛍️ *${title}* — ₹${price}\n📞 Direct Contact/WA: ${clean10}`;
    await sendWhatsAppMessage(from_number, reply);
    await logOutboundAgentMessage(conversationId, customerId, reply);
    return;
  }

  // 6. Specific 1-Tap Hub Action Buttons
  if (actionId === 'act_fam_view') {
    const list = (hubData?.members || [])
      .map((m, i) => `${i + 1}. *${m.member_name}* (${HUB_CONFIG[m.hub_category]?.icon || '👤'} ${m.hub_category})`)
      .join('\n');
    const reply =
      `👨‍👩‍👧 *Your Family (${hubData?.geo?.pincode || 'TN'})*\n${list || '1. Head (You)'}\n\n` +
      `➕ Add member fast:\nType *ADD STUDENT <Name>* or *ADD AGRI <Name>* or *ADD BIZ <Name>*`;
    await sendInteractiveButtons(from_number, reply, [
      { id: 'act_open_hubs', title: '🏠 Switch Hub' },
      { id: 'act_fam_ride', title: '🚗 Local Ride' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, reply);
    return;
  }

  if (actionId === 'act_fam_ride') {
    const drivers = hubData?.local_services?.drivers || [];
    const lines = drivers.slice(0, 3).map((d, i) => `${i + 1}. *${d.name || 'Driver'}* (${d.vehicle_type || 'Auto'}) • 📞 ${d.phone || 'Available'}`);
    const reply =
      `🚗 *RideO Near ${hubData?.geo?.pincode || 'You'}* (Zero Surge)\n` +
      (lines.length > 0 ? lines.join('\n') : 'Drivers are active on the AISOLOGY App.') +
      `\n\n🌐 Book Live: https://cdn.aisology.win/app/`;
    await sendInteractiveButtons(from_number, reply, [
      { id: 'hub_family', title: '⬅️ Family Hub' },
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, reply);
    return;
  }

  if (actionId.startsWith('rem_done_')) {
    const remId = actionId.replace('rem_done_', '');
    const row = await completeReminder(remId).catch(() => null);
    const msg = row ? `✅ Marked reminder *${row.title}* complete!` : '✅ Reminder marked complete.';
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_order_list') {
    const catalog = await findOrderableCatalogForUser({
      pincode: hubData?.geo?.pincode,
      district: hubData?.geo?.district,
    });
    if (catalog.length === 0) {
      const emptyMsg = `🛒 *No products listed yet near ${hubData?.geo?.pincode || 'Tamil Nadu'}!*\nAdd yours in 1 line: \`SELL Ponni Rice 1400\` or pay any shop directly: \`PAY SHOP 9876543210 250 Items\`.`;
      await sendInteractiveButtons(from_number, emptyMsg, [
        { id: 'form_sell', title: '🛒 Sell Item Form' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, emptyMsg);
      return;
    }
    const rows = catalog.slice(0, 10).map((it) => ({
      id: `ord_pick_${it.order_type}_${it.id}`,
      title: `${it.order_type === 'rento' ? '🚜 ' : '🛍️ '}${it.title}`,
      description: `₹${it.price} • ${it.seller_name} (+91 ${normalizePhone(it.seller_whatsapp || it.seller_phone).clean10})`,
    }));
    const listBody =
      `🛍️ *Direct Shop & Service Order (${hubData?.geo?.pincode || 'TN'})*\n` +
      `Tap any product or tractor service below to get the seller's **live UPI QR Code, Cell Number (+91), & GPay/PhonePe Pay options** with 0% commission:`;
    await sendInteractiveList(from_number, listBody, 'Order & Pay', [{ title: 'Shop Products & Services', rows }], {
      headerText: 'Direct Shop UPI + QR Pay',
      footerText: 'Pay Directly to Shop Cell or UPI ID',
    });
    await logOutboundAgentMessage(conversationId, customerId, listBody);
    return;
  }

  if (actionId.startsWith('ord_pick_')) {
    const rest = actionId.replace('ord_pick_', '');
    const sepIdx = rest.indexOf('_');
    const kind = sepIdx > 0 ? rest.slice(0, sepIdx) : 'product';
    const itemId = sepIdx > 0 ? rest.slice(sepIdx + 1) : rest;
    let chosen = null;
    if (kind === 'rento') {
      const r = await pool.query(`SELECT id, 'rento'::text AS order_type, name AS title, rate AS price, unit, operator_name AS seller_name, phone AS seller_phone, whatsapp_number AS seller_whatsapp, upi_id AS seller_upi, pincode, specifications AS location_name FROM rento_machinery WHERE id::text = $1 LIMIT 1`, [itemId]).catch(() => ({ rows: [] }));
      chosen = r.rows[0];
    } else {
      const r = await pool.query(`SELECT id, 'product'::text AS order_type, title, price, unit, seller_name, seller_phone, seller_whatsapp, seller_upi, pincode, location_name FROM market_listings WHERE id::text = $1 LIMIT 1`, [itemId]).catch(() => ({ rows: [] }));
      chosen = r.rows[0];
    }
    if (chosen) {
      const order = await createShopOrderAndPayLinks({
        order_type: chosen.order_type,
        item_id: chosen.id,
        item_title: chosen.title,
        qty: 1,
        unit_price: Number(chosen.price || 0),
        buyer_phone: clean10,
        buyer_name: contactName,
        seller_phone: chosen.seller_whatsapp || chosen.seller_phone,
        seller_name: chosen.seller_name,
        seller_upi: chosen.seller_upi,
        notes: chosen.location_name || chosen.pincode || '',
      });
      await dispatchWhatsAppOrderPaymentOptions({ buyerTo: from_number, order, notifySeller: true });
      await logOutboundAgentMessage(conversationId, customerId, `🛒 Order ${order.order_no}: ${order.item_title} ₹${order.total_amount} -> UPI ${order.seller_upi}`);
      return;
    }
  }

  if (actionId.startsWith('pay_done_')) {
    const orderNo = actionId.replace('pay_done_', '');
    const ord = await confirmOrderPayment({ orderNo, actorPhone: clean10, mode: 'submitted' });
    await setWaSession(clean10, 'awaiting_utr', hubData?.active_hub || 'family', { orderNo });
    const msg = ord
      ? `✅ *Notified ${ord.seller_name} (+91 ${ord.seller_phone})!*\n🧾 Order: *${ord.order_no}* (₹${Number(ord.total_amount).toFixed(2)})\n\nReply with your *12-digit UPI UTR / Ref Number* now to complete receipt (or tap My Orders).`
      : `Reply with *PAID ORDER <OrderNo> <UTR>* to confirm.`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'pay_myorders', title: '📦 My Orders' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (session?.step === 'awaiting_utr' && session?.context?.orderNo && rawText && !actionId) {
    const utr = rawText.trim().slice(0, 32);
    const ord = await confirmOrderPayment({ orderNo: session.context.orderNo, actorPhone: clean10, utrRef: utr, mode: 'submitted' });
    await setWaSession(clean10, 'ready', hubData?.active_hub || 'family', {});
    const msg = ord
      ? `🧾 *UTR Ref Saved: ${utr}*\nOrder *${ord.order_no}* submitted to *${ord.seller_name}* (+91 ${ord.seller_phone}).`
      : `✅ Saved UTR ref ${utr}.`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'pay_myorders', title: '📦 My Orders' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId.startsWith('pay_cod_')) {
    const orderNo = actionId.replace('pay_cod_', '');
    const ord = await confirmOrderPayment({ orderNo, actorPhone: clean10, mode: 'cod' });
    const msg = ord
      ? `💵 *Cash on Delivery Confirmed!*\n🧾 Order *${ord.order_no}* — ₹${Number(ord.total_amount).toFixed(2)} payable to *${ord.seller_name}* (+91 ${ord.seller_phone}).`
      : `💵 Cash on Delivery selected.`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'pay_myorders', title: '📦 My Orders' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId.startsWith('shop_paid_')) {
    const orderNo = actionId.replace('shop_paid_', '');
    const ord = await confirmOrderPayment({ orderNo, actorPhone: clean10, mode: 'paid' });
    const msg = ord
      ? `✅ *Payment Settled & Biz Khata Updated!*\n🧾 *${ord.order_no}* — +₹${Number(ord.total_amount).toFixed(2)} recorded in your 360° Shop Cashbook.`
      : `✅ Order marked Paid.`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'pay_myorders', title: '📦 Shop Orders' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'pay_myorders') {
    const hit = await processWhatsAppDbQuery({ text: 'MY ORDERS', clean10, contactName, hubData });
    if (hit) {
      await sendInteractiveButtons(from_number, hit.reply, hit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, hit.reply);
      return;
    }
  }

  // ── 6A. TestO & Tuto Online Exam Coaching Hub (KG-12th CBSE/TNSB + NEET/JEE/NDA/TNPSC/UPSC) ──
  if (session?.step === 'exam_mock_active' && (actionId.startsWith('mockans_') || /^(?:a|b|c|d|skip|end\s+test)$/i.test(lower))) {
    const pick = actionId.startsWith('mockans_')
      ? actionId.replace('mockans_', '')
      : lower.startsWith('end') || lower === 'skip'
        ? 'SKIP'
        : lower.toUpperCase();
    const res = await gradeAndAdvanceWhatsAppMock({ phone: clean10, pickedOption: pick });
    if (res) {
      if (res.finished) {
        await sendInteractiveButtons(from_number, res.message, res.buttons);
        await logOutboundAgentMessage(conversationId, customerId, res.message);
        return;
      }
      const nextCard = res.nextQuestionCard;
      const bodyCombined = `${res.feedbackLine}\n\n${nextCard.message}`;
      await sendInteractiveList(from_number, bodyCombined, 'Select Answer', [{ title: 'Pick Option', rows: nextCard.rows }], {
        headerText: `Question ${nextCard.index + 1} of ${nextCard.total}`,
        footerText: 'Tap option or reply A / B / C / D',
      });
      await logOutboundAgentMessage(conversationId, customerId, bodyCombined);
      return;
    }
  }

  if (actionId === 'act_exam_setup' || /^(?:exam\s+setup|switch\s+board|boards|coaches)$/i.test(lower)) {
    const setupMsg =
      `🎯 *AISOLOGY TestO & TutO Online Exam Coaching*\n` +
      `Pick your Class, Board (*CBSE / TNSB*) or Competitive Exam below (or text e.g. \`COACH 12th CBSE\`, \`COACH NEET\`, \`COACH NDA\`, \`COACH UPSC\`):`;
    await sendInteractiveList(from_number, setupMsg, 'Choose Track', [{
      title: 'KG-12th & Competitive',
      rows: [
        { id: 'exstage_kg5', title: '🎒 LKG, UKG & Class 1-5', description: 'CBSE & TNSB early phonics, numeracy & GK' },
        { id: 'exstage_6to10', title: '📘 Class 6-10 (Boards)', description: '10th SSLC TNSB & CBSE full subject mastery' },
        { id: 'exstage_11to12', title: '📗 Class 11-12 (+1/+2)', description: '11th & 12th CBSE / TN State Board Centum' },
        { id: 'exstage_neetjee', title: '🩺 NEET & JEE Entrance', description: '3,330+ Medical & IIT/NIT timed MCQs (+4/-1)' },
        { id: 'exstage_nda', title: '🎖️ NDA & Defence Exams', description: 'UPSC NDA, CDS & Agniveer Math + GAT prep' },
        { id: 'exstage_tnpsc', title: '🏛️ TNPSC Group 1/2/4', description: '16,500+ Tamil + English TNPSC VAO & Grp 1/2' },
        { id: 'exstage_upsc', title: '🇮🇳 UPSC CSE (IAS/IPS)', description: '5,495+ Prelims GS, Polity, Economy & History' },
        { id: 'exstage_switchboard', title: '🔄 Switch CBSE / TNSB', description: 'Toggle school board between CBSE & TNSB' },
      ],
    }], { headerText: 'All Exams & Boards (KG-UPSC)', footerText: 'Synced with TestO & Tuto LMS' });
    await logOutboundAgentMessage(conversationId, customerId, setupMsg);
    return;
  }

  if (actionId.startsWith('exstage_')) {
    const stage = actionId.replace('exstage_', '');
    if (stage === 'switchboard') {
      const msg = `🏫 *Pick Your School Board:*\nChoose *CBSE (NCERT)* or *TNSB (Samacheer Kalvi)* below:`;
      await sendInteractiveButtons(from_number, msg, [
        { id: 'exenroll_keep_CBSE', title: '📘 CBSE Board' },
        { id: 'exenroll_keep_TNSB', title: '📗 TNSB State' },
        { id: 'act_mock_start', title: '📝 5-Q Online Mock' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }
    const stageRowsMap = {
      kg5: [
        { id: 'exenroll_lkg_TNSB', title: '🐣 LKG (KG Foundation)', description: 'Phonics, Shapes & Early Discovery' },
        { id: 'exenroll_ukg_TNSB', title: '🐥 UKG Mastery', description: 'Reading, Word Blending & Numbers' },
        { id: 'exenroll_class_5_CBSE', title: '📘 Class 1-5 (CBSE)', description: 'NCERT Primary Foundation & Math' },
        { id: 'exenroll_class_5_TNSB', title: '📗 Class 1-5 (TNSB)', description: 'TN Samacheer Primary Bilingual' },
      ],
      '6to10': [
        { id: 'exenroll_class_8_CBSE', title: '📘 Class 6-9 (CBSE)', description: 'Middle School NCERT + NTSE' },
        { id: 'exenroll_class_8_TNSB', title: '📗 Class 6-9 (TNSB)', description: 'Samacheer Kalvi Bilingual Track' },
        { id: 'exenroll_class_10_CBSE', title: '🎯 Class 10 CBSE Board', description: 'Full CBSE 10th Science/Math Mock' },
        { id: 'exenroll_class_10_TNSB', title: '🏆 Class 10 TNSB SSLC', description: 'Tamil + English SSLC Centum Plan' },
      ],
      '11to12': [
        { id: 'exenroll_class_11_CBSE', title: '📘 11th CBSE (+1)', description: 'NCERT Higher Secondary Prep' },
        { id: 'exenroll_class_11_TNSB', title: '📗 11th TNSB (+1)', description: 'TN State Board Higher Secondary' },
        { id: 'exenroll_class_12_CBSE', title: '🎯 12th CBSE Board', description: 'CBSE +2 Physics/Chem/Math/Bio' },
        { id: 'exenroll_class_12_TNSB', title: '🏆 12th TNSB (+2 HSC)', description: 'TN Board +2 Bilingual Centum' },
      ],
      neetjee: [
        { id: 'exenroll_neet_CBSE', title: '🩺 NEET (UG) Medical', description: '720 Marks NTA (+4/-1) Mock & Tuto' },
        { id: 'exenroll_jee_CBSE', title: '⚛️ JEE Main & Advanced', description: 'IIT/NIT Phys/Chem/Calculus' },
      ],
      nda: [
        { id: 'exenroll_nda_CBSE', title: '🎖️ UPSC NDA / Defence', description: 'Math & GAT (+2.5/-0.83) Timed Mock' },
      ],
      tnpsc: [
        { id: 'exenroll_tnpsc_4_TNSB', title: '🏛️ TNPSC Group 4 & VAO', description: 'General Tamil + GS + Aptitude' },
        { id: 'exenroll_tnpsc_2_TNSB', title: '📋 TNPSC Group 2 & 2A', description: 'Unit 8/9 TN Dev & Mains Base' },
        { id: 'exenroll_tnpsc_1_TNSB', title: '👑 TNPSC Group 1', description: 'Deputy Collector & DSP Level' },
      ],
      upsc: [
        { id: 'exenroll_upsc_CBSE', title: '🇮🇳 UPSC CSE (IAS/IPS)', description: 'Polity, Economy, History & CSAT' },
      ],
    };
    const subRows = stageRowsMap[stage] || stageRowsMap['6to10'];
    if (subRows.length === 1) {
      actionId = subRows[0].id; // Auto-enroll directly for single-item tracks!
    } else {
      await sendInteractiveList(from_number, `📚 *Select Exact Class & Board:*`, 'Select Level', [{ title: 'Class & Board Options', rows: subRows }]);
      return;
    }
  }

  if (actionId.startsWith('exenroll_')) {
    const parts = actionId.replace('exenroll_', '').split('_');
    const brd = parts.pop();
    const trk = parts.join('_');
    const enrolled = await enrollStudentExamTrack({
      phone: clean10,
      trackInput: trk === 'keep' ? undefined : trk,
      board: brd,
      full_name: contactName,
    });
    const msg =
      `✅ *Enrolled in ${enrolled.track.label} (${enrolled.school_board})!*\n` +
      `📚 *Tuto LMS Course:* \`${enrolled.active_course_id}\`\n` +
      `🏆 *XP:* *${enrolled.total_xp} pts* • Scoring: +${enrolled.track.marks_right} / -${enrolled.track.marks_wrong}\n\n` +
      `Tap *📝 5-Q Online Mock* now to start an instant TestO practice exam!`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_mock_start', title: '📝 5-Q Online Mock' },
      { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
      { id: 'act_exam_report', title: '📊 Scorecard' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  const mockCmdMatch = rawText.match(/^(?:mock|online\s+test|exam\s+mock)(?:\s+(.+))?$/i);
  if (actionId === 'act_mock_start' || (!mediaId && mockCmdMatch)) {
    const arg = mockCmdMatch?.[1] ? mockCmdMatch[1].trim() : '';
    const started = await startWhatsAppMockExam({
      phone: clean10,
      trackInput: arg || undefined,
      count: 5,
    });
    const qCard = started.questionCard;
    await sendInteractiveList(from_number, qCard.message, 'Select Answer', [{ title: 'Choose A / B / C / D', rows: qCard.rows }], {
      headerText: `TestO Mock • Q1/${qCard.total}`,
      footerText: `${started.mockState.track_label} (${started.mockState.school_board})`,
    });
    await logOutboundAgentMessage(conversationId, customerId, qCard.message);
    return;
  }

  if (actionId === 'act_tuto_lesson') {
    const hit = await processWhatsAppDbQuery({ text: 'TODAY LESSON', clean10, contactName, hubData });
    if (hit) {
      await sendInteractiveButtons(from_number, hit.reply, hit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, hit.reply);
      return;
    }
  }

  if (actionId.startsWith('act_tuto_done_')) {
    const rest = actionId.replace('act_tuto_done_', '');
    const lastIdx = rest.lastIndexOf('_');
    const cId = lastIdx > 0 ? rest.slice(0, lastIdx) : 'school-std-10';
    const dayN = lastIdx > 0 ? Number(rest.slice(lastIdx + 1)) || 1 : 1;
    const doneOut = await completeTutoDayLesson({ phone: clean10, courseId: cId, dayNumber: dayN });
    const msg =
      `🎉 *Tuto Day ${doneOut.day_number} Completed!*\n` +
      `📚 Course: \`${doneOut.course_id}\`\n` +
      `⚡ *+${doneOut.xp_earned} XP Awarded* across TestO & GameO!\n\n` +
      `Ready to test what you studied with a 5-question online mock?`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_mock_start', title: '📝 5-Q Online Mock' },
      { id: 'act_exam_report', title: '📊 Scorecard' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_exam_report') {
    const hit = await processWhatsAppDbQuery({ text: 'EXAM REPORT', clean10, contactName, hubData });
    if (hit) {
      await sendInteractiveButtons(from_number, hit.reply, hit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, hit.reply);
      return;
    }
  }

  // ── 6B. Registered Business Onboarding & Cross-Family Store Usage ──
  if (actionId === 'act_biz_register' || /^(?:biz\s+register|register\s+business|setup\s+business)$/i.test(lower)) {
    const rows = BUSINESS_CATEGORIES.slice(0, 9).map((c) => ({
      id: `bregcat_${c.id}`,
      title: c.label,
      description: `Register under ${c.short} for local TN families`,
    }));
    const body =
      `🏢 *Register Your Shop / Service on AISOLOGY*\n` +
      `All registered families in *${hubData?.geo?.district || 'Tamil Nadu'} (${hubData?.geo?.pincode || ''})* will see your business & pay you 0%-fee via Cell/UPI QR!\n\n1️⃣ *Step 1/3:* Pick your business category:`;
    await sendInteractiveList(from_number, body, 'Pick Category', [{ title: 'Business Categories', rows }], {
      headerText: 'Entrepreneur Storefront Setup',
      footerText: 'Auto-synced with Family Hub & UPI',
    });
    await logOutboundAgentMessage(conversationId, customerId, body);
    return;
  }

  if (actionId.startsWith('bregcat_')) {
    const catId = actionId.replace('bregcat_', '');
    await setWaSession(clean10, 'biz_reg_name', 'entrepreneur', { category: catId });
    const msg = `✍️ *Step 2/3 — Shop / Business Name*\nCategory: *${getCategoryMeta(catId).label}*\n\nReply with your *Shop or Business Name* (Example: \`Sri Murugan Kirana\` or \`Selvam Tractor Works\`).`;
    await sendInteractiveButtons(from_number, msg, [{ id: 'form_cancel', title: '❌ Cancel Setup' }]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (session?.step === 'biz_reg_name' && rawText && !actionId) {
    await setWaSession(clean10, 'biz_reg_details', 'entrepreneur', {
      category: session.context?.category || 'kirana_grocery',
      shop_name: rawText.trim().slice(0, 90),
    });
    const msg =
      `📦 *Step 3/3 — Services & Receiving UPI ID*\nShop: *${rawText.trim()}*\n\n` +
      `Reply with products/services offered + optional UPI ID separated by \`|\`:\n` +
      `_Example:_ \`Rice, Cold Pressed Oil, Milk | store@okicici\`\n_(Or just type products; we automatically enable Cell +91 ${clean10} payments!)_`;
    await sendInteractiveButtons(from_number, msg, [{ id: 'form_cancel', title: '❌ Cancel Setup' }]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (session?.step === 'biz_reg_details' && rawText && !actionId) {
    const parts = rawText.split('|').map((s) => s.trim()).filter(Boolean);
    const servicesOffered = parts[0] || rawText.trim();
    const upiHint = parts[1] && parts[1].includes('@') ? parts[1] : '';
    const biz = await registerOrUpdateBusiness({
      phone: clean10,
      owner_name: contactName,
      shop_name: session.context?.shop_name || `${contactName} Enterprise`,
      category: session.context?.category || 'kirana_grocery',
      services_offered: servicesOffered,
      upi_id: upiHint,
    });
    await setWaSession(clean10, 'ready', 'entrepreneur', {});
    const msg =
      `🎉 *Your Business is LIVE for All Registered Families!*\n\n` +
      `🏪 *${biz.shop_name}* (${getCategoryMeta(biz.category).label})\n` +
      `📍 *${biz.village || biz.district} (${biz.pincode || 'TN'})*\n` +
      `🛍️ *Services:* ${biz.services_offered}\n` +
      `💳 *Direct Cell / UPI:* +91 ${biz.owner_phone} • \`${biz.upi_id}\`\n\n` +
      `Now tap *🛒 Add Product Price* to list priced items or let families discover you via *Nearby Shops*!`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'form_sell', title: '🛒 Add Item Price' },
      { id: 'act_browse_shops', title: '🏪 Nearby Shops' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_browse_shops') {
    const shops = await discoverNearbyBusinesses({
      pincode: hubData?.geo?.pincode,
      district: hubData?.geo?.district,
      limit: 10,
    });
    if (shops.length === 0) {
      const msg = `🏪 *No Businesses Registered Near ${hubData?.geo?.pincode || 'You'} Yet!*\nTap *Register My Biz* to list the first local Kirana, Farm, Tuition or Repair shop.`;
      await sendInteractiveButtons(from_number, msg, [
        { id: 'act_biz_register', title: '🏢 Register My Biz' },
        { id: 'act_order_list', title: '🛒 Product Catalog' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }
    const rows = shops.slice(0, 10).map((s) => ({
      id: `biz_view_${s.owner_phone}`,
      title: `🏪 ${s.shop_name}`,
      description: `${getCategoryMeta(s.category).short} • ⭐${s.rating_avg} • ${s.pincode || s.district} • +91 ${s.owner_phone}`,
    }));
    const body =
      `🏪 *Registered Family Businesses (${hubData?.geo?.pincode || hubData?.geo?.district || 'TN'})*\n` +
      `Tap any neighbor's business below to inspect services, order items, or pay directly via QR & Cell Number:`;
    await sendInteractiveList(from_number, body, 'Browse Shops', [{ title: 'Registered Local Shops', rows }], {
      headerText: 'Trusted Family Directory',
      footerText: '0% Commission • Direct Shop UPI/QR',
    });
    await logOutboundAgentMessage(conversationId, customerId, body);
    return;
  }

  if (actionId.startsWith('biz_view_')) {
    const owner10 = actionId.replace('biz_view_', '');
    const store = await getBusinessStorefront(owner10);
    if (store?.business) {
      const b = store.business;
      const catLines = store.catalog_items.slice(0, 3).map((it, i) => `  ${i + 1}. *${it.title}* — ₹${it.price}`).join('\n');
      const revLines = store.recent_reviews.slice(0, 2).map((rv) => `  "⭐${rv.rating} ${rv.review_text}" — ${rv.reviewer_name}`).join('\n');
      const msg =
        `🏪 *${b.shop_name}* (${store.category_meta.label})\n` +
        `⭐ *Rating:* *${b.rating_avg}* (${b.rating_count} reviews • ${b.total_orders} orders)\n` +
        `👤 *Owner:* ${b.owner_name} • 📱 *Cell/WA:* +91 ${b.owner_phone}\n` +
        `📍 ${b.village || ''}, ${b.district || ''} (${b.pincode || 'TN'}) • 🕒 ${b.open_hours}\n` +
        `🛍️ *Offers:* ${b.services_offered || 'Products & Services'}\n` +
        (catLines ? `\n📦 *Priced Items:*\n${catLines}\n` : '') +
        (revLines ? `\n💬 *Family Reviews:*\n${revLines}\n` : '') +
        `\nTap *💳 Book / Pay Shop* below to order or pay directly to \`${b.upi_id}\`!`;
      await sendInteractiveButtons(from_number, msg, [
        { id: `biz_paystart_${b.owner_phone}`, title: '💳 Book / Pay Shop' },
        { id: `biz_rate5_${b.owner_phone}`, title: '⭐ Rate 5 Stars' },
        { id: 'act_browse_shops', title: '🏪 All Shops' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }
  }

  if (actionId.startsWith('biz_paystart_')) {
    const owner10 = actionId.replace('biz_paystart_', '');
    const store = await getBusinessStorefront(owner10);
    const shopName = store?.business?.shop_name || owner10;
    await setWaSession(clean10, 'biz_pay_val', 'family', {
      seller_phone: owner10,
      seller_name: shopName,
      seller_upi: store?.business?.upi_id || '',
    });
    const msg =
      `💳 *Order / Pay ${shopName} (+91 ${owner10})*\n\n` +
      `Reply with *Item/Service & Amount in ₹*:\n📌 _Example:_ \`Groceries 450\` or \`Electrician Service 300\``;
    await sendInteractiveButtons(from_number, msg, [{ id: 'form_cancel', title: '❌ Cancel' }]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (session?.step === 'biz_pay_val' && session?.context?.seller_phone && rawText && !actionId) {
    const m = rawText.match(/^(.+?)\s+(\d+(?:\.\d+)?)$/);
    if (!m) {
      await sendInteractiveButtons(from_number, '🔢 Reply with Item + Amount (Example: `Rice 450`).', [{ id: 'form_cancel', title: '❌ Cancel' }]);
      return;
    }
    const order = await createShopOrderAndPayLinks({
      order_type: 'service',
      item_title: m[1].trim(),
      qty: 1,
      unit_price: Number(m[2]),
      buyer_phone: clean10,
      buyer_name: contactName,
      seller_phone: session.context.seller_phone,
      seller_name: session.context.seller_name,
      seller_upi: session.context.seller_upi,
      notes: 'Direct Registered Business Order',
    });
    await setWaSession(clean10, 'ready', 'family', {});
    await dispatchWhatsAppOrderPaymentOptions({ buyerTo: from_number, order, notifySeller: true });
    await logOutboundAgentMessage(conversationId, customerId, `💳 Order ${order.order_no}: ${order.item_title} ₹${order.total_amount} -> ${order.seller_name}`);
    return;
  }

  if (actionId.startsWith('biz_rate5_')) {
    const owner10 = actionId.replace('biz_rate5_', '');
    const rv = await submitBusinessReview({
      businessPhone: owner10,
      reviewerPhone: clean10,
      reviewerName: contactName,
      rating: 5,
      reviewText: 'Verified 5-Star AISOLOGY Family Recommendation!',
    }).catch(() => null);
    const msg = rv
      ? `⭐ *Thank you! 5-Star rating saved.*\nUpdated rating: *${rv.rating_avg}★* (${rv.rating_count} reviews).`
      : '⭐ Rating saved!';
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_browse_shops', title: '🏪 Nearby Shops' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'adm_summary' || actionId === 'adm_staff') {
    const cmdText = actionId === 'adm_staff' ? 'PINCODE STAFF' : 'ADMIN';
    const hit = await processWhatsAppDbQuery({ text: cmdText, clean10, contactName, hubData });
    if (hit) {
      await sendInteractiveButtons(from_number, hit.reply, hit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, hit.reply);
      return;
    }
  }

  if (actionId === 'adm_pending') {
    const auth = await getStaffAuthority(clean10);
    if (auth.is_staff) {
      const snap = await getClassifiedPincodeSnapshot({ actorPhone: clean10 });
      const pendingBiz = (snap.classified?.businesses || []).filter((b) => !b.is_verified);
      if (pendingBiz.length === 0) {
        const msg = `✅ *All Registered Businesses Verified!* (${snap.selected_pincode})`;
        await sendInteractiveButtons(from_number, msg, [
          { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
          { id: 'adm_staff', title: '👥 Pincode Staff' },
        ]);
        await logOutboundAgentMessage(conversationId, customerId, msg);
        return;
      }
      const rows = pendingBiz.slice(0, 10).map((b) => ({
        id: `admbiz_verify_${b.owner_phone}`,
        title: `✅ Verify ${b.shop_name}`,
        description: `${b.pincode || 'TN'} • +91 ${b.owner_phone} • ${b.services_offered || b.category}`,
      }));
      const msg = `📋 *Unverified Shops (${pendingBiz.length})* — Tap any shop below to Verify immediately:`;
      await sendInteractiveList(from_number, msg, 'Verify Shop', [{ title: 'Pending Verification', rows }]);
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }
  }

  if (actionId.startsWith('admbiz_verify_')) {
    const bizPhone = actionId.replace('admbiz_verify_', '');
    try {
      const biz = await moderateBusinessByStaff({ actorPhone: clean10, businessPhone: bizPhone, verify: true, active: true });
      const msg = `✅ *Verified ${biz.shop_name}* (+91 ${biz.owner_phone} • ${biz.pincode || 'TN'})!`;
      await sendInteractiveButtons(from_number, msg, [
        { id: 'adm_pending', title: '✅ More Pending' },
        { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    } catch (err) {
      await sendWhatsAppMessage(from_number, `⛔ ${err.message}`);
      return;
    }
  }

  if (actionId === 'adm_daily_report' || actionId === 'adm_daily_run' || actionId === 'adm_daily_wakeup') {
    const cmdText = actionId === 'adm_daily_run' ? 'RUN DAILY' : actionId === 'adm_daily_wakeup' ? 'WAKEUP' : 'DAILY EXEC';
    const hit = await processWhatsAppDbQuery({ text: cmdText, clean10, contactName, hubData });
    if (hit) {
      await sendInteractiveButtons(from_number, hit.reply, hit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, hit.reply);
      return;
    }
  }

  if (actionId === 'act_daily_plan' || actionId === 'act_daily_2x' || actionId === 'act_daily_pause' || actionId === 'act_daily_resume') {
    const cmdText =
      actionId === 'act_daily_2x'
        ? '2X PLAN'
        : actionId === 'act_daily_pause'
          ? 'PAUSE PLAN'
          : actionId === 'act_daily_resume'
            ? 'START PLAN'
            : 'DAILY PLAN';
    const hit = await processWhatsAppDbQuery({ text: cmdText, clean10, contactName, hubData });
    if (hit) {
      await sendInteractiveButtons(from_number, hit.reply, hit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, hit.reply);
      return;
    }
  }

  if (actionId === 'act_hourly_plan' || actionId === 'act_hourly_all' || actionId === 'act_hourly_smart') {
    const cmdText = actionId === 'act_hourly_all' ? 'HOURLY ALL' : actionId === 'act_hourly_smart' ? 'SMART PLAN' : 'HOURLY';
    const hit = await processWhatsAppDbQuery({ text: cmdText, clean10, contactName, hubData });
    if (hit) {
      await sendInteractiveButtons(from_number, hit.reply, hit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, hit.reply);
      return;
    }
  }

  if (actionId === 'act_water_ok' || actionId === 'act_goodnight') {
    const sched = await getFamilyHourlySchedule(clean10).catch(() => null);
    const isNight = actionId === 'act_goodnight';
    const msg = isNight
      ? `🌙 *Goodnight & Tomorrow Prepped!*\n✅ Today's events acknowledged: *${sched?.acknowledged_today || 1}* • Tomorrow starts cleanly at 06:00 AM IST!`
      : `💧 *Morning Health Check-In Saved!*\n🌟 Have a prosperous day! Your AISOLOGY alerts stay active for 24h.`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_hourly_plan', title: '🗓️ Hourly Plan' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_pulse_resume') {
    const pulse = await updatePulseConfig({ phone: clean10, enabled: true });
    const msg = `🔔 *12-Hour Check-In Pulse Resumed (Every ${pulse?.interval_hours || 12}h)!*\n\nYour 24h session is active right now. AISOLOGY will check in with a 1-tap card every ~${pulse?.interval_hours || 12} hours.`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_pulse_checkin', title: '✅ Daily Pulse' },
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_pulse_checkin') {
    const ov = await build360Overview(clean10);
    const hub = ov?.active_hub || hubData?.active_hub || 'family';
    let bonusLine = '✅ *24-Hour Active Session Renewed!*';
    if (hub === 'student') {
      const bal = await awardStudentQuizXp(clean10, 5).catch(() => null);
      bonusLine = `🔥 *+5 Daily Streak XP Awarded!* (Total XP: *${bal?.testo_points || ((ov?.student_progress?.testo_points || 100) + 5)} pts*)\n✅ *24-Hour Active Session Renewed!*`;
    }
    const pulse = await getPulseStatus(clean10).catch(() => null);
    const loc = ov?.geo?.village || ov?.geo?.district || 'Tamil Nadu';
    const mlaName = ov?.authority?.mla?.mla_name_en ? ` • MLA: ${ov.authority.mla.mla_name_en}` : '';
    const msg =
      `${bonusLine}\n` +
      `📍 *${loc}*${mlaName}\n\n` +
      `🔁 Next helpful check-in arrives in *~${pulse?.interval_hours || 12} hours* so you never lose instant WhatsApp alerts.\n` +
      `💰 Family Month: In ₹${ov?.ledger?.family_month_income || 0} | Out ₹${ov?.ledger?.family_month_expense || 0}\n` +
      `💼 Biz Khata: Sales ₹${ov?.ledger?.biz_month_sales || 0} | Udhaar ₹${ov?.ledger?.pending_udhaar_total || 0}`;
    await sendInteractiveButtons(from_number, msg, [
      hub === 'student'
        ? { id: 'act_stu_quiz', title: '🧠 Quiz (+15 XP)' }
        : hub === 'entrepreneur'
          ? { id: 'act_biz_bill', title: '🧾 GST + UPI Bill' }
          : { id: 'form_expense', title: '💸 Log ₹ Spend' },
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_360_digest') {
    const dig = await processWhatsAppDbQuery({ text: '360', clean10, contactName, hubData });
    if (dig) {
      await sendInteractiveButtons(from_number, dig.reply, dig.buttons);
      await logOutboundAgentMessage(conversationId, customerId, dig.reply);
      return;
    }
  }

  if (actionId === 'act_stu_progress') {
    const progHit = await processWhatsAppDbQuery({ text: 'MY PROGRESS', clean10, contactName, hubData });
    if (progHit) {
      await sendInteractiveButtons(from_number, progHit.reply, progHit.buttons);
      await logOutboundAgentMessage(conversationId, customerId, progHit.reply);
      return;
    }
  }

  if (actionId === 'act_biz_bill') {
    const msg =
      `🧾 *Instant Shop GST Bill & Customer UPI Pay Link*\n\n` +
      `Send a 1-line command anytime:\n` +
      `• *BILL <Item> <Qty> <UnitPrice> [GST%]*\n  _Example:_ \`BILL Ponni Rice 2 1400 5\`\n` +
      `• *GST <Amount> <Rate%>*\n  _Example:_ \`GST 5000 18\`\n\n` +
      `💳 Generates tax breakdown + instant *upi://pay* link using your registered UPI ID (\`${hubData?.profile?.upi_id || clean10 + '@upi'}\`) and saves sale into Biz Khata!`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'form_expense', title: '💰 + Biz Khata' },
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  const quizMatch = rawText.match(/^quiz(?:\s+(.+))?$/i);
  if (actionId === 'act_stu_quiz' || quizMatch) {
    const topicHint = quizMatch?.[1] ? quizMatch[1].trim() : '';
    const q = await fetchTargetedQuizQuestion(topicHint);
    if (q) {
      const opts = q.options || {};
      const qText = q.question_text_ta || q.question_text;
      const msg =
        `📝 *${q.subject} (${q.exam_category || topicHint || 'Practice'})*\n\n${qText}\n\n` +
        `A) ${opts.A || ''}\nB) ${opts.B || ''}\nC) ${opts.C || ''}\nD) ${opts.D || ''}`;
      await setWaSession(clean10, 'quiz_answer', 'student', {
        correct: q.correct_option,
        explanation: q.explanation_ta || q.explanation,
      });
      await sendInteractiveButtons(from_number, msg, [
        { id: 'ans_A', title: 'Option A' },
        { id: 'ans_B', title: 'Option B' },
        { id: 'ans_C', title: 'Option C / D' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, msg);
      return;
    }
  }

  if (actionId.startsWith('ans_') && session?.context?.correct) {
    const picked = actionId.replace('ans_', '');
    const correct = String(session.context.correct).trim().toUpperCase();
    const isRight = picked === correct || (picked === 'C' && correct === 'D');
    let xpLine = '';
    if (isRight) {
      const bal = await awardStudentQuizXp(clean10, 15).catch(() => null);
      if (bal?.testo_points) xpLine = ` (+15 XP! Total: ${bal.testo_points})`;
    }
    const msg = `${isRight ? `🎉 *Correct!*${xpLine}` : `ℹ️ Correct Answer: *${correct}*`}\n\n💡 ${session.context.explanation || ''}`;
    await setWaSession(clean10, 'ready', 'student', {});
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_stu_quiz', title: '➡️ Next Question' },
      { id: 'act_stu_progress', title: '📊 My Progress' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_stu_testo') {
    const msg = `🎓 *AISOLOGY TestO Online Exam Portal*\n30,145+ NEET, TNPSC Group 2/4 & Samacheer Kalvi MCQs with instant explanations!`;
    await sendCtaUrlButton(from_number, msg, {
      displayText: '🌐 Open TestO ↗',
      url: 'https://cdn.aisology.win/testo/',
      headerText: 'Student TestO Portal',
      footerText: 'Or send QUIZ here on WhatsApp',
    });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_stu_tutor') {
    const msg =
      `📸 *Photo / PDF Homework & Math Tutor*\n\n` +
      `Send any *Camera Photo* or *PDF Question Paper* right here (Maths, Physics, Chemistry, Samacheer/NEET) — SIA will solve it step-by-step in Tamil + English!\n\n` +
      `💡 Or type: \`Solve 2x^2 - 5x + 2 = 0\``;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_stu_quiz', title: '📝 Daily Quiz' },
      { id: 'act_stu_schol', title: '🎓 Scholarships' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_agri_doc') {
    const msg =
      `🌱 *TNAU Crop Leaf Vision Doctor*\n\n` +
      `Take a close-up *Photo* of your paddy, turmeric, tomato, banana, coconut, or cotton leaf — SIA identifies the pest/disease & gives exact organic + safe spray dosage!\n\n` +
      `🌾 If damaged >33%, tap *Crop Loss Petition* below.`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'form_petition', title: '🌾 Relief Petition' },
      { id: 'act_agri_mandi', title: '📊 Mandi Prices' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_agri_schemes') {
    const { getKb } = require('./makkalSiaEngines');
    const schemes = (getKb().farmer_schemes || []).slice(0, 4).map((s, i) => `${i + 1}. *${s.name_ta || s.title}* — ${s.benefit_ta || s.benefit || 'Official Subsidy'}`).join('\n');
    const msg =
      `💰 *Tamil Nadu Farmer Subsidies & Insurance (${hubData?.geo?.district || 'TN'})*\n\n` +
      (schemes || '• PM-KISAN ₹6,000/yr\n• PMFBY Crop Insurance\n• AED 70% Solar Pump Subsidy\n• Free Agri EB Connection') +
      `\n\n📞 Kisan Call Centre: *1800-180-1551* | PM-KISAN: *155261*`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'form_petition', title: '🌾 Relief Petition' },
      { id: 'act_agri_rento', title: '🚜 Book Tractor' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_ent_udyam') {
    const msg =
      `💼 *Udyam MSME Official Registration (₹0 Free)*\n\n` +
      `⚠️ Do NOT pay agents ₹1,500–₹2,500!\n` +
      `• Required: *Aadhaar + PAN + Bank IFSC*\n` +
      `• Unlocks: *UYEGP 25%*, *PMEGP 35%*, *MUDRA ₹20L* & Priority Bank Loans.\n\n` +
      `Tap *Register Free ↗* or save your Udyam ID into Vault via *🔐 Vault Form*!`;
    await sendCtaUrlButton(from_number, msg, {
      displayText: '💼 Udyam ₹0 Portal ↗',
      url: 'https://udyamregistration.gov.in',
      headerText: 'Anti-Tout MSME Shield',
      footerText: 'Official Govt Fee: ₹0',
    });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_ent_audit') {
    const msg =
      `📄 *Bill, GST Invoice & Legal Deed AI Auditor*\n\n` +
      `Send a *Photo* or *PDF* of any supplier bill, rental/sale deed, or government notice here — SIA summarizes terms, warns of missing stamps/fees & saves to Vault!`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'form_vault', title: '🔐 Save Vault Form' },
      { id: 'act_tnega_list', title: '📜 10 TNeGA Shield' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_sos_help') {
    const sos = await processWhatsAppDbQuery({ text: 'SOS', clean10, contactName, hubData });
    if (sos) {
      await sendInteractiveButtons(from_number, sos.reply, sos.buttons);
      await logOutboundAgentMessage(conversationId, customerId, sos.reply);
      return;
    }
  }

  if (actionId === 'act_agri_rento') {
    const mach = hubData?.local_services?.machinery || [];
    const lines = mach.slice(0, 3).map((m, i) => `${i + 1}. *${m.tamil_name || m.name}* — ₹${m.rate}/${m.unit || 'hr'}\n   👤 ${m.operator_name} • 📞 ${m.whatsapp_number || m.phone}`);
    const msg =
      `🚜 *RentO Farm Machinery (${hubData?.geo?.district || 'Tamil Nadu'})*\n\n` +
      (lines.length > 0 ? lines.join('\n') : 'Tractors & harvesters ready on AISOLOGY RentO.') +
      `\n\n🌐 Book: https://cdn.aisology.win/app/`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_order_list', title: '🛒 Order + Pay QR' },
      { id: 'hub_agriculture', title: '⬅️ Agri Hub' },
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_agri_mandi') {
    const msg =
      `📊 *Today's Tamil Nadu Mandi Rates*\n` +
      `• பொன்னி நெல் (Ponni Paddy): *₹2,850 / 100kg*\n` +
      `• மஞ்சள் விரலி (Turmeric): *₹14,200 / 100kg*\n` +
      `• தேங்காய் (Coconut): *₹18,500 / 1000 nos*\n` +
      `• சின்ன வெங்காயம்: *₹65 / kg*\n` +
      `• நாட்டு தக்காளி: *₹420 / 14kg box*`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_agri_rento', title: '🚜 Book Tractor' },
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_ent_deals') {
    const deals = hubData?.local_services?.deals || [];
    const lines = deals.slice(0, 3).map((d, i) => `${i + 1}. *${d.title}* — ₹${d.price} (${d.pincode}) • 📞 ${d.seller_whatsapp || d.seller_phone}`);
    const msg =
      `🛒 *Local Stores & DealO (${hubData?.geo?.pincode || 'TN'})*\n\n` +
      (lines.length > 0 ? lines.join('\n') : 'No listings yet in your pincode — be the first!') +
      `\n\n🛍️ Tap *🛒 Order + Pay QR* below or send *ORDER Rice* / *SELL Rice 450*!`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_order_list', title: '🛒 Order + Pay QR' },
      { id: 'hub_entrepreneur', title: '⬅️ Biz Hub' },
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_ent_groupo') {
    const groups = hubData?.local_services?.groups || [];
    const lines = groups.slice(0, 3).map((g, i) => `${i + 1}. *${g.name}* (${g.village}, ${g.district}) • Leader: ${g.leader_phone}`);
    const msg =
      `👥 *SHG & GroupO Ledgers (${hubData?.geo?.district || 'TN'})*\n\n` +
      (lines.length > 0 ? lines.join('\n') : 'Create or join a village SHG ledger on AISOLOGY GroupO.');
    await sendInteractiveButtons(from_number, msg, [
      { id: 'hub_entrepreneur', title: '⬅️ Biz Hub' },
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_send_app') {
    const tgBot = (process.env.TELEGRAM_BOT_USERNAME || 'Aishleetech_bot').replace(/^@/, '');
    const webAppUrl = (process.env.SUPRO_WEB_APP_URL || 'https://aisology.win').replace(/\/+$/, '');
    const msg =
      `🌐 *AISOLOGY — Web App & Android APK*\n\n` +
      `🚀 *Web App (PWA):* ${webAppUrl}/\n` +
      `📱 *Android APK (v3.3.5):* https://r2.aisology.win/supro-app.apk\n` +
      `📥 *Download Page:* ${webAppUrl}/download\n` +
      `🎓 *Telegram Study & Admissions Bot:* https://t.me/${tgBot}\n` +
      `📝 *TestO 300×8 Exam Portal:* ${webAppUrl}/testo\n\n` +
      `💡 Tap below to open aisology.win directly, then click Login via WhatsApp for instant auto-unlock!`;
    await sendCtaUrlButton(from_number, msg, {
      displayText: '🌐 Open AISOLOGY Web ↗',
      url: `${webAppUrl}/`,
      headerText: 'AISOLOGY Web & Android App',
      footerText: 'Or send LOGIN anytime for OTP & Magic Link',
    });
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_tn_problems' || (!mediaId && /^(?:help|problems|scenarios|solve|commands|guide|உதவி|பிரச்சனைகள்)$/i.test(lower))) {
    const cat = getScenarioCatalog({ hub: 'all', lang: 'ta' });
    const msg =
      `⚡ *AISOLOGY மக்கள் AI — 14 TN Problem Solvers*\n` +
      `📥 *நீங்கள் அனுப்பக்கூடிய Input வகைகள்:*\n` +
      `• 💬 தமிழ் / English உரை (எ.கா: *patta*, *ration*, *eb*, *quiz*, *udyam*)\n` +
      `• 📸 புகைப்படம் (கணக்கு கேள்வி, பயிர் இலை, EB பில், பத்திரம்)\n` +
      `• 📄 PDF அரசு நோட்டீஸ் / வினாத்தாள் / ஒப்பந்தம்\n` +
      `• 🎙️ குரல் பதிவு (Voice Note — தமிழ்/EN Audio பதில்)\n` +
      `• 📍 GPS Location / 6-digit Pincode\n\n` +
      `📋 *முக்கிய தீர்வுகள் (${cat.total}):*\n` +
      `1️⃣ பட்டா (₹0/₹60) & ரேஷன் (tnpds.gov.in)\n` +
      `2️⃣ EB 1912, மகளிர் ₹1,000, MLA/ஆட்சியர் மனு (*PETITION <விவரம்>*)\n` +
      `3️⃣ மாணவர்: புகைப்பட கணக்கு தீர்வு, *QUIZ*, *SCHOLARSHIP*\n` +
      `4️⃣ விவசாயி: இலை நோய் படம், *MANDI*, *TRACTOR*, பயிர் காப்பீடு\n` +
      `5️⃣ தொழில்: *UDYAM ₹0*, MUDRA ₹20L, *SELL பொருள் விலை*, SHG\n\n` +
      `🌐 Interactive Matrix: https://crm.aisology.win/`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_open_hubs', title: '🏠 All 4 Hubs' },
      { id: 'act_my_mla', title: '🗣️ MLA & Collector' },
      { id: 'act_stu_quiz', title: '📝 Daily Quiz' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  // 6b. Verified 2026 MLA & District Collector lookup on WhatsApp
  if (actionId === 'act_my_mla' || (!mediaId && /\b(mla|collector|mp)\b/i.test(lower))) {
    const { resolveAuthorityAndReps } = require('./makkalSiaEngines');
    const auth = await resolveAuthorityAndReps({
      pincode: hubData?.geo?.pincode || '',
      district: hubData?.geo?.district || '',
      query: rawText || hubData?.geo?.taluk || hubData?.geo?.village || '',
    });
    const m = auth.mla || {};
    const c = auth.collector || {};
    const msg =
      `🏛️ *${auth.district} Civic Directory (${hubData?.geo?.pincode || 'TN'})*\n\n` +
      `👤 *Collector:* ${c.collector_ta || auth.district}\n` +
      `✉️ Email: ${c.email || 'collrmdu@nic.in'}\n\n` +
      `🗣️ *MLA (${m.name_en || auth.district}):* *${m.mla_name_en || 'N/A'}*${m.party ? ` (${m.party})` : ''}\n` +
      (m.email ? `✉️ Email: ${m.email}\n` : '') +
      (m.phone ? `📞 Phone: ${m.phone}\n` : '') +
      (auth.mp ? `🇮🇳 *MP:* ${auth.mp.mp_name_en} (${auth.mp.constituency_en})\n` : '') +
      `\n🌐 Draft 1-Tap Petition: https://cdn.aisology.win/app/`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
      { id: 'act_send_app', title: '🌐 Open Web App' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  // 6c. Startup & MSME / Student Scholarship shortcuts
  if (actionId === 'act_ent_schemes' || (!mediaId && /\b(startup|msme|udyam|mudra|uyegp|pmegp)\b/i.test(lower))) {
    const { getStartupSchemes } = require('./makkalSiaEngines');
    const items = getStartupSchemes().slice(0, 4).map((s, i) => `${i + 1}. *${s.name_en}* — ${s.subsidy}`).join('\n');
    const msg =
      `🚀 *Tamil Nadu & India Startup / MSME Schemes*\n\n${items}\n\n` +
      `✅ *Udyam MSME Registration is ₹0 Free* (udyamregistration.gov.in)\n` +
      `🌐 Full Pitch & Subsidy Planner: https://cdn.aisology.win/app/`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_ent_deals', title: '🛒 Local DealO' },
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_stu_schol' || (!mediaId && /\b(scholarship|stipend|pudhumai|pudhalvan|graduate)\b/i.test(lower))) {
    const { getStudentScholarships } = require('./makkalSiaEngines');
    const items = getStudentScholarships().map((s, i) => `${i + 1}. *${s.name_ta}* (${s.name_en})`).join('\n');
    const msg = `🎓 *Tamil Nadu Student Scholarships*\n\n${items}\n\n🌐 Apply / Check in AISOLOGY Web (aisology.win): https://aisology.win/`;
    await sendInteractiveButtons(from_number, msg, [
      { id: 'act_stu_quiz', title: '📝 Daily Quiz' },
      { id: 'act_open_hubs', title: '🏠 All Hubs' },
    ]);
    await logOutboundAgentMessage(conversationId, customerId, msg);
    return;
  }

  if (actionId === 'act_view_vault') {
    const dbVault = await processWhatsAppDbQuery({ text: 'MY VAULT', clean10, contactName, hubData });
    if (dbVault) {
      await sendInteractiveButtons(from_number, dbVault.reply, dbVault.buttons);
      await logOutboundAgentMessage(conversationId, customerId, dbVault.reply);
      return;
    }
  }

  // 7. Interactive Module Directory Taps (mod_*) & Natural-Language DB Read/Write Processor
  if (actionId && MOD_TAP_TO_CMD[actionId]) {
    const modHit = await processWhatsAppDbQuery({ text: MOD_TAP_TO_CMD[actionId], clean10, contactName, hubData });
    if (modHit) {
      if (modHit.listSections) {
        await sendInteractiveList(from_number, modHit.reply, modHit.listButtonLabel || 'Open Module', modHit.listSections, {
          headerText: modHit.headerText || 'AISOLOGY Modules',
          footerText: modHit.footerText || 'Tap any service',
        });
      } else {
        await sendInteractiveButtons(from_number, modHit.reply, modHit.buttons || [{ id: 'act_open_hubs', title: '🏠 Master Menu' }]);
      }
      await logOutboundAgentMessage(conversationId, customerId, modHit.reply);
      return;
    }
  }

  const isMediaProduceWithRate = Boolean(mediaId && rawText) && isFarmerProduceRateText(rawText);
  if ((!mediaId || isMediaProduceWithRate) && rawText) {
    const dbHit = await processWhatsAppDbQuery({ text: rawText, clean10, contactName, hubData });
    if (dbHit) {
      if (dbHit.listSections) {
        await sendInteractiveList(from_number, dbHit.reply, dbHit.listButtonLabel || 'Browse Modules', dbHit.listSections, {
          headerText: dbHit.headerText || 'AISOLOGY Portal',
          footerText: dbHit.footerText || 'All Modules on WhatsApp',
        });
      } else {
        await sendInteractiveButtons(from_number, dbHit.reply, dbHit.buttons || [
          { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
          { id: 'act_send_app', title: '🌐 Open Web App' },
        ]);
      }
      if (dbHit.orderToDispatch) {
        dispatchWhatsAppOrderPaymentOptions({ buyerTo: from_number, order: dbHit.orderToDispatch, notifySeller: true }).catch(() => {});
      }
      if (dbHit.mediaImageUrl) {
        sendWhatsAppMessage(from_number, dbHit.mediaCaption || '', {
          mediaKind: 'image',
          mediaUrl: dbHit.mediaImageUrl,
        }).catch(() => {});
      }
      await logOutboundAgentMessage(conversationId, customerId, dbHit.reply);
      logSiaQuery({
        phone: clean10,
        channel: 'whatsapp',
        activeHub: hubData?.active_hub || 'family',
        inputType: 'db_query',
        prompt: rawText,
        reply: dbHit.reply,
        provider: 'postgresql',
        model: dbHit.action || 'wa_db',
        pincode: hubData?.geo?.pincode,
        district: hubData?.geo?.district,
      });
      return;
    }
  }

  // 7b. Quick Voiceover Playback Request ("voice" / "audio" / "பேசு" repeats last reply in Tamil/EN audio)
  if (!mediaId && /^(?:voice|audio|voiceover|speak|read\s+aloud|வாய்ஸ்|பேசு)$/i.test(lower)) {
    const lastRes = await pool.query(
      `SELECT ai_reply FROM sia_query_logs WHERE phone = $1 AND ai_reply IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
      [clean10]
    ).catch(() => ({ rows: [] }));
    const speakText = lastRes.rows[0]?.ai_reply || 'வணக்கம்! நான் ஐசாலஜி (AISOLOGY) மக்கள் AI உதவியாளர். உங்கள் கேள்வியை அனுப்புங்கள்.';
    const tts = await synthesizeVoiceover(speakText, hubData?.profile?.preferred_lang || 'ta');
    if (tts?.voiceUrl) {
      await sendWhatsAppMessage(from_number, '', { mediaKind: 'audio', mediaUrl: tts.voiceUrl });
      await sendInteractiveButtons(from_number, `🔊 *Voiceover Ready (${tts.lang === 'ta' ? 'Tamil' : 'English'})*`, [
        { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
      ]);
      await logOutboundAgentMessage(conversationId, customerId, `🔊 [Voiceover] ${speakText.slice(0, 120)}`);
      return;
    }
  }

  // 8. 360-Degree Multimodal (Photo / PDF Document / Audio Voice Note) + AI Cascade + Bilingual Voiceover Out
  let imageBase64 = '';
  let imageMimeType = 'image/jpeg';
  let audioBase64 = '';
  let audioMimeType = 'audio/ogg';
  let docBase64 = '';
  let docMimeType = 'application/pdf';

  if (mediaId && (msgType === 'image' || msgType === 'audio' || msgType === 'document' || msgType === 'sticker')) {
    const dl = await downloadMetaMedia(mediaId);
    if (dl?.base64) {
      if (msgType === 'audio') {
        audioBase64 = dl.base64;
        audioMimeType = dl.mimeType;
      } else if (msgType === 'document' || String(dl.mimeType).includes('pdf')) {
        docBase64 = dl.base64;
        docMimeType = dl.mimeType || 'application/pdf';
      } else {
        imageBase64 = dl.base64;
        imageMimeType = dl.mimeType || 'image/jpeg';
      }
    }
  }

  const wantsVoiceReply =
    msgType === 'audio' ||
    /\b(?:voice|audio|voiceover|speak|read\s+aloud)\b|வாய்ஸ்|பேசு/i.test(lower);

  const cleanedPromptText = rawText
    .replace(/^\[(?:audio|image|document|video|sticker|message)\]$/i, '')
    .replace(/^(?:voice|audio|voiceover)\s*[:\-]?\s*/i, '')
    .trim();

  let aiPrompt = cleanedPromptText || 'How can AISOLOGY help my family?';
  if (audioBase64 && !cleanedPromptText) {
    const audioTranscript = await transcribeAudioMessage({
      audioBase64,
      audioMimeType,
      phone: clean10,
      userGeminiKey: hubData?.profile?.gemini_api_key || '',
    }).catch(() => null);
    if (audioTranscript) {
      const voiceDbHit = await processWhatsAppDbQuery({
        text: audioTranscript,
        clean10,
        contactName,
        hubData,
      }).catch(() => null);
      if (voiceDbHit) {
        await sendInteractiveButtons(from_number, `🎙️ _Heard:_ "${audioTranscript}"\n\n${voiceDbHit.reply}`, voiceDbHit.buttons || [
          { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
        ]);
        const tts = await synthesizeVoiceover(voiceDbHit.reply, hubData?.profile?.preferred_lang || 'ta').catch(() => null);
        if (tts?.voiceUrl) {
          sendWhatsAppMessage(from_number, '', { mediaKind: 'audio', mediaUrl: tts.voiceUrl }).catch(() => {});
        }
        await logOutboundAgentMessage(conversationId, customerId, voiceDbHit.reply);
        logSiaQuery({
          phone: clean10,
          channel: 'whatsapp',
          activeHub: hubData?.active_hub || 'family',
          inputType: 'audio_db',
          prompt: audioTranscript,
          reply: voiceDbHit.reply,
          provider: 'voice_parser',
          model: voiceDbHit.action || 'wa_voice_db',
          mediaUrl: mediaId ? `/api/whatsapp/media/${mediaId}` : null,
          voiceUrl: tts?.voiceUrl || null,
          pincode: hubData?.geo?.pincode,
          district: hubData?.geo?.district,
        });
        return;
      }
      aiPrompt = `Citizen voice message transcript: "${audioTranscript}". Reply helpfully and concisely in Tamil or English matching the user.`;
    }
  }
  if (docBase64) {
    aiPrompt = buildRoleAwareVisionPrompt({ rawText: cleanedPromptText, hubData, inputType: 'PDF document/form' });
  } else if (imageBase64) {
    aiPrompt = buildRoleAwareVisionPrompt({ rawText: cleanedPromptText, hubData, inputType: 'photo' });
  } else if (audioBase64 && aiPrompt === (cleanedPromptText || 'How can AISOLOGY help my family?')) {
    aiPrompt = '';
  }

  const aiRes = await askSiaAi(aiPrompt, {
    phone: clean10,
    pincode: hubData?.geo?.pincode,
    district: hubData?.geo?.district,
    taluk: hubData?.geo?.taluk,
    village: hubData?.geo?.village,
    active_hub: hubData?.active_hub || 'family',
    imageBase64,
    imageMimeType,
    audioBase64,
    audioMimeType,
    docBase64,
    docMimeType,
  });

  let voiceUrl = null;
  if (wantsVoiceReply && aiRes.reply && !aiRes.needs_gemini_key) {
    const tts = await synthesizeVoiceover(aiRes.reply, hubData?.profile?.preferred_lang || 'ta');
    if (tts?.voiceUrl) {
      voiceUrl = tts.voiceUrl;
      await sendWhatsAppMessage(from_number, '', { mediaKind: 'audio', mediaUrl: voiceUrl });
    }
  }

  await sendInteractiveButtons(from_number, aiRes.reply, [
    { id: 'act_open_hubs', title: '🏠 4 Hubs Menu' },
    { id: 'act_stu_quiz', title: '📝 Daily Quiz' },
    { id: 'act_set_gemini', title: '🔑 Gemini Key' },
  ]);
    await logOutboundAgentMessage(conversationId, customerId, aiRes.reply);

    logSiaQuery({
    phone: clean10,
    channel: 'whatsapp',
    activeHub: hubData?.active_hub || 'family',
    inputType: docBase64 ? 'document' : imageBase64 ? 'image' : audioBase64 ? 'audio' : 'text',
    prompt: rawText || `[${msgType}]`,
    reply: aiRes.reply,
    provider: aiRes.provider,
    model: aiRes.model,
    mediaUrl: mediaId ? `/api/whatsapp/media/${mediaId}` : null,
    voiceUrl,
    pincode: hubData?.geo?.pincode,
    district: hubData?.geo?.district,
  });
}

module.exports = {
  askSiaAi,
  buildStatutoryFallback,
  handleWhatsAppAssistant,
};
