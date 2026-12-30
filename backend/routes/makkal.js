const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { normalizePhone } = require('../services/geo');
const { getInstantQuizQuestion } = require('../services/familyService');
const { askSiaAi, buildStatutoryFallback } = require('../services/suproAiHub');
const { askAiCascade, logSiaQuery, GEMINI_KEY_ACCESS_URL, GEMINI_SETUP_GUIDE } = require('../services/aiRouter');
const { synthesizeVoiceover } = require('../services/ttsService');
const {
  getScenarioCatalog,
  solveRealWorldProblem,
} = require('../services/tnProblemSolver');
const { WHATSAPP_MENU_BLUEPRINT } = require('../services/waForms');
const {
  getKb,
  resolveAuthorityAndReps,
  generateCitizenPetition,
  diagnoseCrop,
  auditCitizenDocument,
  getStartupSchemes,
  getStudentScholarships,
  generateStartupPitchPlan,
} = require('../services/makkalSiaEngines');

// ─── 0. Unified AI Endpoint (/api/ai, /api/ai/generate) for Mobile, Flutter, Web & WhatsApp ───
router.post(['/ai', '/ai/generate'], async (req, res) => {
  try {
    const body = req.body || {};
    const prompt = body.prompt || body.message || body.query || '';
    const firstAtt = Array.isArray(body.attachments) ? body.attachments[0] : null;
    const isAudio = Boolean(firstAtt?.mimeType?.startsWith('audio/') || body.base64Audio || body.audioBase64);
    const isDoc = Boolean(
      firstAtt?.mimeType === 'application/pdf' ||
      (firstAtt?.mimeType || '').includes('pdf') ||
      body.docBase64 ||
      body.pdfBase64
    );

    const imageBase64 = (!isAudio && !isDoc) ? (body.imageBase64 || body.base64Image || firstAtt?.base64 || '') : '';
    const audioBase64 = body.audioBase64 || body.base64Audio || (firstAtt?.mimeType?.startsWith('audio/') ? firstAtt.base64 : '') || '';
    const docBase64 = body.docBase64 || body.pdfBase64 || (isDoc ? firstAtt?.base64 : '') || '';

    const defaultSysPrompt =
      `You are SIA (மக்கள் AI) in AISOLOGY App for Tamil Nadu` +
      (body.pincode ? ` (${body.district || 'TN'} - ${body.pincode})` : '') +
      `. Active hub: ${body.active_hub || body.hub || 'family'}. ` +
      `Verified TN rules: RSO 31 Patta non-subdivision fee ₹0 / subdivision ₹60; Smart Ration ₹0; Udyam MSME ₹0; RTI ₹10. Be concise and accurate.`;

    const out = await askAiCascade({
      prompt,
      systemPrompt: body.systemPrompt || defaultSysPrompt,
      phone: body.phone || '',
      role: body.role || '',
      isAdmin: Boolean(body.isAdmin),
      strictUserGemini: Boolean(body.toolboxMode || body.mode === 'toolbox'),
      userGeminiKey: body.apiKey || body.gemini_api_key || '',
      imageBase64,
      imageMimeType: body.imageMimeType || (!isAudio && !isDoc && firstAtt?.mimeType) || 'image/jpeg',
      audioBase64,
      audioMimeType: body.audioMimeType || (firstAtt?.mimeType?.startsWith('audio/') ? firstAtt.mimeType : 'audio/webm'),
      docBase64,
      docMimeType: body.docMimeType || (isDoc && firstAtt?.mimeType) || 'application/pdf',
      prefer: body.prefer || (body.apiKey || audioBase64 || docBase64 ? 'gemini' : 'meta'),
      deepReasoning: Boolean(body.deepReasoning),
      fallbackBuilder: (p) => buildStatutoryFallback(p, { pincode: body.pincode, district: body.district }),
    });

    let voiceUrl = null;
    if (body.generateVoice || body.tts) {
      const tts = await synthesizeVoiceover(out.reply, body.lang || 'ta');
      voiceUrl = tts?.voiceUrl || null;
    }

    const inputType = docBase64 ? 'document' : imageBase64 ? 'image' : audioBase64 ? 'audio' : 'text';
    logSiaQuery({
      phone: body.phone || '',
      channel: body.channel || 'web',
      activeHub: body.active_hub || body.hub || 'family',
      inputType,
      prompt: prompt || `[${inputType}]`,
      reply: out.reply,
      provider: out.provider,
      model: out.model,
      voiceUrl,
      pincode: body.pincode || null,
      district: body.district || null,
    });

    res.json({
      status: 'success',
      result: out.reply,
      text: out.reply,
      reply: out.reply,
      source: out.source,
      provider: out.provider,
      model: out.model,
      attempts: out.attempts,
      needs_gemini_key: Boolean(out.needs_gemini_key),
      voice_url: voiceUrl,
      gemini_key_url: GEMINI_KEY_ACCESS_URL,
      gemini_setup_guide: out.gemini_setup_guide || (!body.apiKey && !body.gemini_api_key ? GEMINI_SETUP_GUIDE : undefined),
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// ─── 0b. Unified AI Query History & On-Demand Bilingual Voiceover (/api/ai/history, /api/ai/tts) ───
router.get('/ai/history', async (req, res) => {
  try {
    const { clean10 } = normalizePhone(req.query.phone || '');
    const limit = Math.min(Math.max(parseInt(req.query.limit || '20', 10) || 20, 1), 50);
    const r = clean10
      ? await pool.query(
          `SELECT id, channel, active_hub, input_type, prompt, ai_reply, provider, model, voice_url, pincode, district, created_at
           FROM sia_query_logs WHERE phone = $1 ORDER BY created_at DESC LIMIT $2`,
          [clean10, limit]
        )
      : await pool.query(
          `SELECT id, channel, active_hub, input_type, prompt, ai_reply, provider, model, voice_url, pincode, district, created_at
           FROM sia_query_logs ORDER BY created_at DESC LIMIT $1`,
          [limit]
        );
    res.json({ status: 'success', history: r.rows });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/ai/tts', async (req, res) => {
  const { text, lang } = req.body || {};
  if (!text) return res.status(400).json({ error: 'text is required' });
  const tts = await synthesizeVoiceover(text, lang || 'ta');
  if (!tts) return res.status(502).json({ error: 'TTS generation failed' });
  res.json({ status: 'success', ...tts });
});

// ─── 0c. Live Citizen & Sector News Feed (DB + TN Statutory Bulletins + AI Brief) ───
router.get('/news/live', async (req, res) => {
  try {
    const mod = String(req.query.module || 'all').toLowerCase();
    const pincode = String(req.query.pincode || '').trim();
    const r = mod && mod !== 'all'
      ? await pool.query(`SELECT * FROM public.daily_news WHERE LOWER(module) = $1 ORDER BY created_at DESC LIMIT 12`, [mod])
      : await pool.query(`SELECT * FROM public.daily_news ORDER BY created_at DESC LIMIT 12`);

    const bulletins = [
      {
        module: 'family',
        title_ta: 'பட்டா பெயர் மாற்றம் (RSO 31): உட்பிரிவு இல்லையெனில் ₹0 அரசு கட்டணம் மட்டுமே',
        title_en: 'TNeGA Patta Transfer Fee Lock: ₹0 (no sub-division) / ₹60 (with sub-division)',
        source_name: 'Tamil Nadu Revenue & TNeGA',
      },
      {
        module: 'student',
        title_ta: 'புதுமைப் பெண் & தமிழ்ப் புதல்வன் (₹1,000/மாதம்) + TestO 30,145+ வினாக்கள் தயார்',
        title_en: 'TN Student Stipends (₹1,000/mo) & 30,145+ NEET/TNPSC Practice Qs Active',
        source_name: 'AISOLOGY Student Arena',
      },
      {
        module: 'agriculture',
        title_ta: 'உழவர் சந்தை: பொன்னி நெல் ₹2,850/100kg | மஞ்சள் ₹14,200 | தேங்காய் ₹18,500',
        title_en: 'TN Mandi Snapshot: Paddy Ponni ₹2,850/qtl • Turmeric ₹14,200 • Coconut ₹18,500',
        source_name: 'TNAU & AISOLOGY Mandi',
      },
      {
        module: 'startup',
        title_ta: 'Udyam MSME ₹0 இலவச பதிவு & PM MUDRA 2.0 கடன் ₹20 லட்சம் வரை',
        title_en: 'Udyam MSME ₹0 Free Reg, UYEGP 25% Subsidy & PM MUDRA 2.0 up to ₹20L',
        source_name: 'StartupTN & MSME',
      },
    ];

    res.json({
      status: 'success',
      pincode: pincode || null,
      db_news: r.rows,
      bulletins,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// ─── 1. MLA & Collector Directory ───
router.get('/mla/constituencies', (req, res) => {
  const kb = getKb();
  const { district, q } = req.query;
  let items = kb.assembly_constituencies || [];
  if (district) {
    const d = String(district).toLowerCase();
    items = items.filter((c) => String(c.district || '').toLowerCase().includes(d));
  }
  if (q) {
    const ql = String(q).toLowerCase();
    items = items.filter((c) =>
      [c.name_en, c.name_ta, c.mla_name_en, c.mla_name_ta, c.district].some((v) =>
        String(v || '').toLowerCase().includes(ql)
      )
    );
  }
  res.json({ status: 'success', count: items.length, constituencies: items, collectors: kb.district_collectors });
});

router.post(['/mla/resolve', '/petitions/resolve-authority'], async (req, res) => {
  try {
    const { query, district, pincode, tier_id } = req.body || {};
    const resolved = await resolveAuthorityAndReps({ query, district, pincode, tierId: tier_id || 'collector' });
    res.json({ status: 'success', ...resolved });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// ─── 2. Citizen Petitions (Collector, RDO, SP, TANGEDCO, MLA, RTI, Crop Loss) ───
router.get('/petitions/categories', (req, res) => {
  const kb = getKb();
  res.json({ status: 'success', tiers: Object.values(kb.petition_tiers || {}), rti: kb.rti_config });
});

router.get('/petitions/history', async (req, res) => {
  try {
    const { clean10 } = normalizePhone(req.query.phone || '');
    const r = clean10
      ? await pool.query(`SELECT * FROM citizen_petitions WHERE phone = $1 ORDER BY created_at DESC LIMIT 25`, [clean10])
      : await pool.query(`SELECT id, district, constituency, tier_id, authority_name, subject, status, created_at FROM citizen_petitions ORDER BY created_at DESC LIMIT 20`);
    res.json({ status: 'success', petitions: r.rows });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post(['/petitions/submit', '/mla/submit-petition', '/generate-petition'], async (req, res) => {
  try {
    const petition = await generateCitizenPetition(req.body || {});
    res.status(201).json({ status: 'success', petition });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/generate-rti-petition', async (req, res) => {
  try {
    const body = req.body || {};
    const petition = await generateCitizenPetition({
      ...body,
      tier_id: 'collector',
      subject: body.subject || 'RTI Act 2005 Section 6(1) Information Request (₹10 Statutory Fee)',
      petition_type: 'rti',
    });
    res.status(201).json({ status: 'success', petition });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.post('/agriculture/generate-crop-loss-petition', async (req, res) => {
  try {
    const body = req.body || {};
    const petition = await generateCitizenPetition({
      ...body,
      tier_id: 'collector',
      subject: body.subject || `SDRF / PMFBY Crop Loss Relief Petition — ${body.crop || 'Agricultural Crop'}`,
      petition_type: 'crop_loss',
    });
    res.status(201).json({ status: 'success', petition });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// ─── 3. TNeGA e-Sevai Statutory Checklists & Fee Locks ───
router.get('/tnega/services', (req, res) => {
  const kb = getKb();
  res.json({ status: 'success', services: Object.values(kb.tnega_services || {}) });
});

router.get('/tnega/checklists/:service_id', (req, res) => {
  const kb = getKb();
  const svc = (kb.tnega_services || {})[req.params.service_id];
  if (!svc) {
    return res.status(404).json({ status: 'error', error: 'Service checklist not found' });
  }
  res.json({ status: 'success', service: svc });
});

router.post('/tnega/verify-documents', (req, res) => {
  const kb = getKb();
  const { service_id, uploaded_doc_codes = [] } = req.body || {};
  const svc = (kb.tnega_services || {})[service_id];
  if (!svc) return res.status(404).json({ status: 'error', error: 'Service not found' });

  const uploadedSet = new Set(Array.isArray(uploaded_doc_codes) ? uploaded_doc_codes : []);
  const missing = (svc.mandatory_checklist || []).filter((d) => d.is_mandatory && !uploadedSet.has(d.doc_code));
  res.json({
    status: 'success',
    ready: missing.length === 0,
    statutory_fee_lock: svc.statutory_fee_lock,
    missing_docs: missing,
    service: svc,
  });
});

// ─── 4. Agriculture Engine (TNAU, Mandi, Schemes, Crop Diagnosis) ───
router.get('/agriculture/schemes', (req, res) => {
  const kb = getKb();
  res.json({ status: 'success', schemes: kb.farmer_schemes || [] });
});

router.get('/agriculture/mandi-prices', (req, res) => {
  const kb = getKb();
  res.json({ status: 'success', mandi: kb.mandi_prices || {} });
});

router.get('/agriculture/crop-diseases', (req, res) => {
  const kb = getKb();
  res.json({ status: 'success', crops: kb.crop_diseases || {} });
});

router.get('/agriculture/regional-advisory', async (req, res) => {
  const kb = getKb();
  const cropKey = String(req.query.crop || 'paddy').toLowerCase();
  const advisory = (kb.tnau_agronomy || {})[cropKey] || Object.values(kb.tnau_agronomy || {})[0] || null;
  res.json({
    status: 'success',
    crop: cropKey,
    district: req.query.district || 'Tamil Nadu',
    advisory,
    schemes: kb.farmer_schemes || [],
  });
});

router.post('/agriculture/diagnose-crop', async (req, res) => {
  try {
    const b = req.body || {};
    const result = await diagnoseCrop({ ...b, userGeminiKey: b.gemini_api_key || b.apiKey || '' });
    res.json({ status: 'success', ...result });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// ─── 5. Central Services, MPs, RTI, Aadhaar, National Exams ───
router.get('/central-services/all', (req, res) => {
  const kb = getKb();
  res.json({
    status: 'success',
    rti: kb.rti_config,
    aadhaar: kb.aadhaar_config,
    national_exams: kb.national_exams,
    swayam: kb.swayam_config,
    lok_sabha_mps: kb.lok_sabha_mps,
  });
});

router.get('/central-services/mp-lookup/:district', (req, res) => {
  const kb = getKb();
  const d = String(req.params.district || '').toLowerCase();
  const matches = (kb.lok_sabha_mps || []).filter((m) => String(m.district || '').toLowerCase().includes(d));
  res.json({ status: 'success', district: req.params.district, mps: matches });
});

// ─── 6. Student / Education / Samacheer Kalvi Hub ───
router.get(['/education/catalog', '/samacheer-kalvi/curriculum'], (req, res) => {
  const kb = getKb();
  res.json({
    status: 'success',
    exams: kb.national_exams || [],
    swayam: kb.swayam_config || {},
    samacheer_standards: ['Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10 (SSLC)', 'Class 11', 'Class 12 (+2 HSC)', 'NEET UG', 'TNPSC Group 2 & 4'],
    testo_url: `${(process.env.CDN_PUBLIC_URL || 'https://cdn.aisology.win').replace(/\/+$/, '')}/testo/`,
  });
});

router.post(['/education/learn', '/samacheer-kalvi/homework'], async (req, res) => {
  const { question, message, subject, class_level, pincode, district, phone } = req.body || {};
  const ai = await askSiaAi(
    `Student Tutor (${class_level || 'School/Competitive'}, ${subject || 'General'}): ${question || message || 'Explain an important concept with 2 practice tips.'}`,
    { phone, pincode, district, active_hub: 'student' }
  );
  res.json({ status: 'success', ...ai });
});

router.post('/samacheer-kalvi/quiz', async (req, res) => {
  const q = await getInstantQuizQuestion(req.body?.exam || null);
  res.json({ status: 'success', question: q });
});

// ─── 7. Document / Deed AI Auditor ───
router.post(['/audit-document', '/vision/llama-audit'], async (req, res) => {
  try {
    const b = req.body || {};
    const out = await auditCitizenDocument({ ...b, userGeminiKey: b.gemini_api_key || b.apiKey || '' });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

// ─── 8. Startups, MSME Subsidies & Student Scholarships ───
router.get('/startup/schemes', (req, res) => {
  res.json({ status: 'success', schemes: getStartupSchemes() });
});

router.post('/startup/pitch-plan', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await generateStartupPitchPlan({ ...b, userGeminiKey: b.gemini_api_key || b.apiKey || '' });
    res.json({ status: 'success', ...out });
  } catch (err) {
    res.status(400).json({ status: 'error', error: err.message });
  }
});

router.get('/student/scholarships', (req, res) => {
  res.json({ status: 'success', scholarships: getStudentScholarships() });
});

// ─── 9. Tamil Nadu Real-World Family Scenarios (Input -> Expected Output) & Unified Solver ───
router.get('/scenarios', (req, res) => {
  const { hub = 'all', lang = 'ta', q = '' } = req.query;
  res.json({ status: 'success', ...getScenarioCatalog({ hub, lang, q }) });
});

router.get(['/whatsapp/blueprint', '/sia/whatsapp-blueprint'], (req, res) => {
  res.json({ status: 'success', whatsapp_blueprint: WHATSAPP_MENU_BLUEPRINT });
});

router.post('/solve', async (req, res) => {
  try {
    const b = req.body || {};
    const firstAtt = Array.isArray(b.attachments) ? b.attachments[0] : null;
    const isAudio = Boolean(firstAtt?.mimeType?.startsWith('audio/') || b.audioBase64 || b.base64Audio);
    const isDoc = Boolean(
      firstAtt?.mimeType === 'application/pdf' ||
      (firstAtt?.mimeType || '').includes('pdf') ||
      b.docBase64 ||
      b.pdfBase64
    );
    const out = await solveRealWorldProblem({
      phone: b.phone || '',
      hub: b.hub || b.active_hub || '',
      scenario_id: b.scenario_id || b.scenarioId || '',
      input_type: b.input_type || b.inputType || '',
      prompt: b.prompt || b.message || b.query || b.question || '',
      pincode: b.pincode || '',
      district: b.district || '',
      imageBase64: (!isAudio && !isDoc) ? (b.imageBase64 || b.base64Image || firstAtt?.base64 || '') : '',
      imageMimeType: b.imageMimeType || (!isAudio && !isDoc && firstAtt?.mimeType) || 'image/jpeg',
      audioBase64: b.audioBase64 || b.base64Audio || (isAudio ? firstAtt?.base64 : '') || '',
      audioMimeType: b.audioMimeType || (isAudio && firstAtt?.mimeType) || 'audio/ogg',
      docBase64: b.docBase64 || b.pdfBase64 || (isDoc ? firstAtt?.base64 : '') || '',
      docMimeType: b.docMimeType || (isDoc && firstAtt?.mimeType) || 'application/pdf',
      userGeminiKey: b.gemini_api_key || b.apiKey || '',
      generateVoice: Boolean(b.generateVoice || b.tts),
      lang: b.lang || 'ta',
      channel: b.channel || 'web',
    });
    res.json(out);
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

module.exports = router;
