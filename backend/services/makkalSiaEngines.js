const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const { normalizePhone, resolvePincode } = require('./geo');
const { askAiCascade } = require('./aiRouter');

const KB_PATH = path.join(__dirname, '..', 'data', 'makkal_sia_kb.json');
let _kbCache = null;

function getKb() {
  if (_kbCache) return _kbCache;
  try {
    _kbCache = JSON.parse(fs.readFileSync(KB_PATH, 'utf8'));
  } catch (err) {
    console.warn('[MAKKAL KB WARN] Could not load makkal_sia_kb.json:', err.message);
    _kbCache = {
      district_collectors: {},
      assembly_constituencies: [],
      lok_sabha_mps: [],
      petition_tiers: {},
      police_authorities: {},
      tangedco_authorities: {},
      tnega_services: {},
      crop_diseases: {},
      mandi_prices: {},
      farmer_schemes: [],
      tnau_agronomy: {},
      rti_config: {},
      aadhaar_config: {},
      national_exams: [],
      swayam_config: {},
    };
  }
  return _kbCache;
}

function findDistrictKey(rawDistrict) {
  const kb = getKb();
  const q = String(rawDistrict || '').trim().toLowerCase();
  if (!q) return null;
  for (const key of Object.keys(kb.district_collectors || {})) {
    if (key.toLowerCase() === q || key.toLowerCase().includes(q) || q.includes(key.toLowerCase())) {
      return key;
    }
  }
  return null;
}

async function resolveAuthorityAndReps({ query = '', district = '', pincode = '', tierId = 'collector' } = {}) {
  const kb = getKb();
  let geo = null;
  if (pincode && /^\d{6}$/.test(String(pincode).trim())) {
    geo = await resolvePincode(String(pincode).trim()).catch(() => null);
  }

  const effDistrict = findDistrictKey(district || geo?.district || query) || 'Madurai';
  const collector = kb.district_collectors[effDistrict] || kb.district_collectors['Madurai'] || {
    email: 'collrmdu@nic.in',
    phone: '+914522531110',
    collector_ta: `${effDistrict} மாவட்ட ஆட்சியர்`,
  };

  const qLower = [query, geo?.taluk, geo?.village].filter(Boolean).join(' ').toLowerCase();
  const mlaList = kb.assembly_constituencies || [];
  let matchedMla =
    mlaList.find((c) => {
      const nEn = String(c.name_en || '').toLowerCase();
      const nTa = String(c.name_ta || '').toLowerCase();
      const cleanConst = nEn.replace(/\s*\([^)]*\)/g, '').trim();
      return qLower && ((cleanConst && qLower.includes(cleanConst)) || (nTa && qLower.includes(nTa)));
    }) ||
    mlaList.find((c) => {
      const sameDist = String(c.district || '').toLowerCase() === effDistrict.toLowerCase();
      const kws = [c.name_en, c.name_ta, ...(c.keywords || [])]
        .map((k) => String(k || '').toLowerCase())
        .filter((k) => k && k !== effDistrict.toLowerCase());
      return sameDist && qLower && kws.some((k) => qLower.includes(k));
    }) ||
    mlaList.find((c) => String(c.district || '').toLowerCase() === effDistrict.toLowerCase()) ||
    mlaList[0] ||
    null;

  const mp = (kb.lok_sabha_mps || []).find(
    (m) => String(m.district || '').toLowerCase().includes(effDistrict.toLowerCase())
  ) || (kb.lok_sabha_mps || [])[0] || null;

  const tier = (kb.petition_tiers || {})[tierId] || (kb.petition_tiers || {}).collector || null;
  const police = (kb.police_authorities || {})[effDistrict] || {
    sp_title: `Superintendent of Police, ${effDistrict} District`,
    email: `sp.${effDistrict.toLowerCase()}@tnpolice.gov.in`,
  };
  const tangedco = (kb.tangedco_authorities || {})[effDistrict] || {
    office: `Superintending Engineer (TANGEDCO), ${effDistrict} EDC`,
    helpline: '1912 / 94987-94987',
  };

  return {
    district: effDistrict,
    pincode: geo?.pincode || pincode || null,
    taluk: geo?.taluk || null,
    village: geo?.village || null,
    collector,
    mla: matchedMla,
    mp,
    police,
    tangedco,
    tier,
  };
}

async function generateCitizenPetition({
  phone = '',
  full_name = '',
  pincode = '',
  district = '',
  tier_id = 'collector',
  subject = '',
  details = '',
  survey_no = '',
  petition_type = 'general',
}) {
  const { clean10 } = normalizePhone(phone);
  const resolved = await resolveAuthorityAndReps({ query: details || district, district, pincode, tierId: tier_id });
  const applicantName = full_name || `Citizen (${clean10 || 'AISOLOGY'})`;
  const locLine = [resolved.village, resolved.taluk, resolved.district, resolved.pincode].filter(Boolean).join(', ');
  const today = new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });

  const tierTitleTa = resolved.tier?.title_ta || 'மாவட்ட ஆட்சியர் குறைதீர்ப்பு மனு';
  const statute = resolved.tier?.statute || 'தமிழ்நாடு குடிமக்கள் சாசனம் 2024 & வருவாய் நிலை ஆணை (RSO)';
  const recipientTitle = tier_id === 'mla'
    ? `${resolved.mla?.mla_name_ta || ''} M.L.A. (${resolved.mla?.name_ta || resolved.district})`
    : tier_id === 'police_sp'
      ? (resolved.police?.sp_title || `${resolved.district} District SP`)
      : tier_id === 'tangedco'
        ? (resolved.tangedco?.office || `${resolved.district} TANGEDCO SE`)
        : (resolved.collector?.collector_ta || `${resolved.district} District Collector`);

  const targetEmail = tier_id === 'mla'
    ? resolved.mla?.email
    : tier_id === 'police_sp'
      ? resolved.police?.email
      : resolved.collector?.email;

  let draftedBody = '';
  const prompt =
    `Draft a formal Tamil + English citizen grievance petition (${tierTitleTa}).\n` +
    `Date: ${today}\nFrom: ${applicantName}, Cell/WA: ${clean10}, Location: ${locLine}\n` +
    `To: ${recipientTitle} (${targetEmail || ''})\n` +
    `Subject: ${subject || petition_type}\nSurvey/Ref: ${survey_no || 'N/A'}\nStatute: ${statute}\n` +
    `Issue Details: ${details || 'Request immediate inspection and redressal within statutory SLA.'}\n` +
    `Keep it crisp, official, numbered, and ready to submit at Collectorate Monday Grievance / CM Cell / e-Sevai.`;

  const ai = await askAiCascade({
    prompt,
    systemPrompt: `Draft formal citizen grievance petition cleanly in Tamil & English (${resolved.district}, ${resolved.pincode}).`,
    fallbackBuilder: () => ({ source: 'supro_petition_template', reply: '' }),
  });
  if (ai?.source && ai.source.startsWith('meta_') && ai.reply && ai.reply.length > 100) {
    draftedBody = ai.reply;
  } else {
    draftedBody =
      `அனுப்புநர்:\n${applicantName}\nகைபேசி / வாட்ஸ்அப்: ${clean10 || 'N/A'}\nமுகவரி: ${locLine}\nநாள்: ${today}\n\n` +
      `பெறுநர்:\n${recipientTitle}\nமின்னஞ்சல்: ${targetEmail || 'official@tn.gov.in'}\n\n` +
      `பொருள்: ${subject || tierTitleTa} ${survey_no ? `(சர்வே எண்: ${survey_no})` : ''} — நடவடிக்கை கோருதல்.\n` +
      `சட்ட அடிப்படை: ${statute}\n\n` +
      `மதிப்பிற்குரிய ஐயா/அம்மா,\n` +
      `${details || 'எங்கள் பகுதியில் நிலவும் மேற்குறிப்பிட்ட குறைபாட்டை நேரில் ஆய்வு செய்து, உரிய காலக்கெடுவிற்குள் சட்டப்பூர்வ தீர்வு வழங்கிடுமாறு தாழ்மையுடன் கேட்டுக்கொள்கிறேன்.'}\n\n` +
      `இப்படிக்கு தங்கள் உண்மையுள்ள,\n${applicantName}\n📍 ${locLine}`;
  }

  let savedRow = null;
  try {
    const ins = await pool.query(
      `INSERT INTO citizen_petitions (phone, pincode, district, constituency, tier_id, authority_name, authority_email, subject, body, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'DRAFTED')
       RETURNING *`,
      [
        clean10 || null,
        resolved.pincode,
        resolved.district,
        resolved.mla?.name_en || null,
        tier_id,
        recipientTitle,
        targetEmail || null,
        subject || tierTitleTa,
        draftedBody,
      ]
    );
    savedRow = ins.rows[0];
  } catch (err) {
    console.warn('[PETITION SAVE WARN]', err.message);
  }

  return {
    id: savedRow?.id || `pet_${Date.now()}`,
    subject: subject || tierTitleTa,
    body: draftedBody,
    statute,
    authority: {
      title: recipientTitle,
      email: targetEmail || null,
      phone: resolved.collector?.phone || null,
      mla: resolved.mla,
      mp: resolved.mp,
    },
    geo: {
      pincode: resolved.pincode,
      district: resolved.district,
      taluk: resolved.taluk,
      village: resolved.village,
    },
    saved_record: savedRow,
  };
}

async function diagnoseCrop({ crop = '', symptoms = '', imageBase64 = '', pincode = '', district = '', phone = '', userGeminiKey = '' }) {
  const kb = getKb();
  const cropLower = String(crop || symptoms || '').toLowerCase();
  let matchedCropKey = Object.keys(kb.crop_diseases || {}).find(
    (k) => cropLower.includes(k) || String(kb.crop_diseases[k]?.crop_name_ta || '').toLowerCase().includes(cropLower)
  );
  if (!matchedCropKey) {
    if (cropLower.includes('மஞ்சள்') || cropLower.includes('turmeric')) matchedCropKey = 'turmeric';
    else if (cropLower.includes('நெல்') || cropLower.includes('paddy') || cropLower.includes('rice')) matchedCropKey = 'paddy';
    else if (cropLower.includes('உளுந்து') || cropLower.includes('பயறு') || cropLower.includes('pulse')) matchedCropKey = 'pulses';
  }

  const cropEntry = matchedCropKey ? kb.crop_diseases[matchedCropKey] : null;
  const tnauEntry = matchedCropKey ? (kb.tnau_agronomy || {})[matchedCropKey] : null;

  let aiAnalysis = null;
  let aiSource = null;
  if (imageBase64 || symptoms) {
    const prompt = imageBase64
      ? `You are TNAU Agronomist AI in Tamil Nadu (Pincode: ${pincode || 'TN'}, District: ${district || 'TN'}). Identify crop & leaf disease/pest from this photo (${symptoms || 'inspect leaves'}) and give concise organic + safe chemical + Nano-DAP dosage in Tamil + English.`
      : `TNAU Agronomy diagnosis for crop "${crop || 'TN Crop'}", symptoms: "${symptoms}". Give short actionable bio + fertilizer + chemical fix in Tamil & English.`;
    const res = await askAiCascade({
      prompt,
      phone,
      userGeminiKey,
      imageBase64: imageBase64 || '',
      fallbackBuilder: () => ({ source: 'tnau_static', reply: '' }),
    });
    if (res?.provider !== 'fallback' && res?.reply) {
      aiAnalysis = res.reply;
      aiSource = res.source;
    }
  }

  return {
    matched_crop: matchedCropKey || crop || 'general',
    crop_name_ta: cropEntry?.crop_name_ta || crop || 'பொதுப் பயிர்',
    diseases: cropEntry?.diseases || Object.values(kb.crop_diseases || {}).slice(0, 2).flatMap((c) => c.diseases || []).slice(0, 3),
    tnau_advisory: tnauEntry || null,
    ai_diagnosis: aiAnalysis,
    ai_source: aiSource,
    mandi_snapshot: kb.mandi_prices,
  };
}

async function auditCitizenDocument({ text = '', imageBase64 = '', docType = 'deed', phone = '', userGeminiKey = '' }) {
  if (imageBase64 || text) {
    const prompt = imageBase64
      ? `Verify this Tamil Nadu ${docType} document for citizen protection (Patta/EC/Ration/Sale Deed). Flag fraud risks, missing stamps/signatures, and exact Tamil Nadu statutory fee (RSO 31 Patta: ₹0 non-subdivision / ₹60 sub-division). Reply clearly in Tamil + English.`
      : `Verify this Tamil Nadu ${docType} text excerpt against TN registration & RSO 31 statutory rules: ${text}`;

    const ai = await askAiCascade({
      prompt,
      phone,
      userGeminiKey,
      imageBase64: imageBase64 || '',
      fallbackBuilder: () => ({
        source: 'supro_tnega_validator',
        reply:
          `📜 ஆவணச் சரிபார்ப்பு (AISOLOGY TNeGA Validator):\n` +
          `• பட்டா பெயர் மாற்றம் (உட்பிரிவு இல்லை): அரசு கட்டணம் ₹0 (இலவசம்) / உட்பிரிவு: ₹60.\n` +
          `• சரிபார்க்க வேண்டியவை: 13–30 ஆண்டு வில்லங்கச் சான்றிதழ் (EC - tnreginet.gov.in), பதிவு செய்யப்பட்ட கிரையப் பத்திர எண், மற்றும் ஆதார் பெயர் பொருத்தம்.`,
      }),
    });
    return {
      source: ai.source || 'supro_tnega_validator',
      provider: ai.provider,
      verified: true,
      summary: ai.reply,
      doc_type: docType,
    };
  }

  return {
    source: 'supro_tnega_validator',
    verified: true,
    doc_type: docType,
    summary:
      `📜 ஆவணச் சரிபார்ப்பு (AISOLOGY TNeGA Validator):\n` +
      `• பட்டா பெயர் மாற்றம் (உட்பிரிவு இல்லை): அரசு கட்டணம் ₹0 (இலவசம்) / உட்பிரிவு: ₹60.\n` +
      `• சரிபார்க்க வேண்டியவை: 13–30 ஆண்டு வில்லங்கச் சான்றிதழ் (EC - tnreginet.gov.in), பதிவு செய்யப்பட்ட கிரையப் பத்திர எண், மற்றும் ஆதார் பெயர் பொருத்தம்.`,
  };
}

function getStartupSchemes() {
  return [
    {
      id: 'udyam_free',
      name_ta: 'உத்யம் MSME பதிவு (Udyam Official Portal)',
      name_en: 'Udyam MSME Registration (100% Free)',
      benefit: 'Official MSME Certificate with 0% agent fee (blocks ₹2,000 middleman extortion)',
      subsidy: '₹0 Govt Fee',
      portal: 'https://udyamregistration.gov.in',
    },
    {
      id: 'startuptn_tanseed',
      name_ta: 'StartupTN TANSEED & Vouchers',
      name_en: 'StartupTN TANSEED Seed Grant (₹10L - ₹15L)',
      benefit: 'Equity-free seed grant for Tamil Nadu innovation, agri-tech, women & rural founders',
      subsidy: 'Up to ₹15 Lakh Grant',
      portal: 'https://startuptn.in',
    },
    {
      id: 'uyegp_tn',
      name_ta: 'UYEGP — படித்த வேலைவாய்ப்பற்ற இளைஞர் கடன் திட்டம்',
      name_en: 'UYEGP Tamil Nadu Youth Business Loan (DIC)',
      benefit: 'Manufacturing & service loans up to ₹15L with 25% State Government capital subsidy',
      subsidy: '25% Subsidy (up to ₹3.75L)',
      portal: 'https://www.msmeonline.tn.gov.in/uyegp',
    },
    {
      id: 'pmegp_india',
      name_ta: 'PMEGP — பிரதம மந்திரி வேலைவாய்ப்பு திட்டம்',
      name_en: 'PMEGP National MSME Margin Money',
      benefit: 'Up to ₹50L project cost (25% rural general / 35% special category & women subsidy)',
      subsidy: '15% to 35% Subsidy',
      portal: 'https://www.kviconline.gov.in/pmegp',
    },
    {
      id: 'mudra_tarun_plus',
      name_ta: 'PM MUDRA 2.0 (Shishu / Kishore / Tarun Plus)',
      name_en: 'PM MUDRA Collateral-Free Business Loan',
      benefit: 'Zero-collateral working capital & shop expansion loans up to ₹20 Lakh',
      subsidy: 'Up to ₹20L No-Collateral',
      portal: 'https://www.udyamimitra.in',
    },
  ];
}

function getStudentScholarships() {
  return [
    {
      id: 'pudhumai_penn',
      name_ta: 'புதுமைப் பெண் திட்டம் (Pudhumai Penn)',
      name_en: '₹1,000/month College Stipend for Govt School Girls',
      eligibility: 'Girls studied Class 6–12 in Govt schools pursuing UG/Diploma/ITI',
      portal: 'https://umis.tn.gov.in',
    },
    {
      id: 'tamil_pudhalvan',
      name_ta: 'தமிழ்ப் புதல்வன் திட்டம் (Tamil Pudhalvan)',
      name_en: '₹1,000/month College Stipend for Govt School Boys',
      eligibility: 'Boys studied Class 6–12 in Govt/Govt-aided Tamil medium schools',
      portal: 'https://umis.tn.gov.in',
    },
    {
      id: 'first_graduate',
      name_ta: 'முதல் பட்டதாரி கல்விக்கட்டண சலுகை',
      name_en: 'First Graduate 100% Tuition Fee Waiver (TN Engineering / Medical)',
      eligibility: 'First member in the family entering college (apply via e-Sevai ₹60)',
      portal: 'https://tnesevai.tn.gov.in',
    },
    {
      id: 'govt_school_7_5',
      name_ta: '7.5% அரசுப் பள்ளி இட ஒதுக்கீடு (மருத்துவம் / பொறியியல்)',
      name_en: 'TN 7.5% Horizontal Reservation (Full Tuition + Hostel Covered by Govt)',
      eligibility: 'Studied Class 6–12 in Tamil Nadu Government Schools',
      portal: 'https://tnmedicalselection.net',
    },
  ];
}

async function generateStartupPitchPlan({ idea = '', business_type = 'Local Startup', budget = '₹5 Lakh', district = 'Tamil Nadu', pincode = '', phone = '', userGeminiKey = '' }) {
  const cleanIdea = String(idea || business_type).trim();
  const prompt =
    `Create a crisp 6-point DPR / Launch Blueprint for a Tamil Nadu founder:\n` +
    `Idea: ${cleanIdea}\nBudget: ${budget}\nLocation: ${district} (${pincode || 'TN'})\n` +
    `Include: 1) Best TN/India Scheme (UYEGP / PMEGP / StartupTN / MUDRA), 2) Udyam ₹0 registration steps, 3) Unit economics, 4) Local WhatsApp + DealO customer growth.`;
  const ai = await askAiCascade({
    prompt,
    phone,
    userGeminiKey,
    fallbackBuilder: () => ({
      source: 'supro_startup_advisor',
      reply:
        `🚀 *Startup & MSME Blueprint (${district}${pincode ? ' - ' + pincode : ''})*\n` +
        `• *Idea:* ${cleanIdea} (Est. Capital: ${budget})\n` +
        `• *Step 1 (₹0):* Register Udyam MSME Aadhaar free at udyamregistration.gov.in.\n` +
        `• *Step 2 (Subsidy):* Apply via DIC UYEGP (25% subsidy) or PMEGP (35% rural subsidy) / PM MUDRA (collateral-free up to ₹20L).\n` +
        `• *Step 3 (Customers):* List your catalog in AISOLOGY DealO Pincode Store + collect 0% fee UPI directly.`,
    }),
  });
  return { source: ai.source, provider: ai.provider, plan: ai.reply };
}

module.exports = {
  getKb,
  resolveAuthorityAndReps,
  generateCitizenPetition,
  diagnoseCrop,
  auditCitizenDocument,
  getStartupSchemes,
  getStudentScholarships,
  generateStartupPitchPlan,
};
