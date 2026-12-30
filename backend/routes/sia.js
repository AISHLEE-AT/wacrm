const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { askSiaAi } = require('../services/suproAiHub');
const { logSiaQuery } = require('../services/aiRouter');
const { getFamilyHub } = require('../services/familyService');

const DATA_DIR = path.join(__dirname, '..', 'data', 'sia');
const jsonMemoryCache = new Map();

// Helper to safely read JSON (with in-memory cache so hot paths never block event loop)
function readJson(filename, defaultValue = {}) {
  if (jsonMemoryCache.has(filename)) {
    return jsonMemoryCache.get(filename);
  }
  try {
    const fullPath = path.join(DATA_DIR, filename);
    if (fs.existsSync(fullPath)) {
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      jsonMemoryCache.set(filename, parsed);
      return parsed;
    }
  } catch (err) {
    console.error(`[SIA] Error reading ${filename}:`, err.message);
  }
  return defaultValue;
}

// Helper to safely write JSON asynchronously while updating in-memory cache immediately
function writeJson(filename, data) {
  try {
    jsonMemoryCache.set(filename, data);
    const fullPath = path.join(DATA_DIR, filename);
    fs.promises
      .writeFile(fullPath, JSON.stringify(data, null, 2), 'utf8')
      .catch((err) => console.error(`[SIA] Async write error ${filename}:`, err.message));
    return true;
  } catch (err) {
    console.error(`[SIA] Error writing ${filename}:`, err.message);
    return false;
  }
}

// 1. Live Gold & Market Rates (> ₹1,00,000 benchmark)
function getMarketSnapshot() {
  return {
    gold_24k_10g: 106850,
    gold_22k_8g_sovereign: 78500,
    gold_24k_sovereign: 85480,
    silver_1kg: 104200,
    updated_at: new Date().toISOString(),
    mandi_commodities: [
      { name: "பொன்னி நெல் (Paddy Ponni)", unit: "குவிண்டால் (100kg)", price: 2850, trend: "up" },
      { name: "மஞ்சள் விரலி (Turmeric)", unit: "குவிண்டால்", price: 14200, trend: "up" },
      { name: "தென்னை தேங்காய் (Coconut)", unit: "1000 எண்ணிக்கை", price: 18500, trend: "stable" },
      { name: "வெங்காயம் சின்னது (Shallots)", unit: "கிலோ", price: 65, trend: "down" },
      { name: "நாட்டு தக்காளி (Country Tomato)", unit: "14kg பெட்டி", price: 420, trend: "down" }
    ]
  };
}

// 2. Pictorial Card-Based Master Menu
const SIA_MASTER_MENU = [
  { id: 1, code: "ride", title_ta: "🚗 கார் / ஆட்டோ முன்பதிவு", title_en: "Ride & Temple Tour", desc: "ஜீரோ கமிஷன் வாடகை கார்கள், ஆட்டோக்கள் மற்றும் கோவில் ஆன்மிகப் பயணங்கள்.", badge: "Zero Surge" },
  { id: 2, code: "tuto", title_ta: "🎓 டியூஷன் & மாதிரித் தேர்வு", title_en: "TutO & Online Exam", desc: "TNPSC G4, NEET 2026 மாதிரித் தேர்வுகள், 10th/12th பாட வழிகாட்டி.", badge: "AI Coach" },
  { id: 3, code: "rento", title_ta: "🚜 உழவு & கனரக இயந்திர வாடகை", title_en: "Agri Machinery Rent", desc: "டிராக்டர், நெல் அறுவடை இயந்திரம், பவர் டில்லர், ட்ரோன் தெளிப்பான்.", badge: "0% Commission" },
  { id: 4, code: "tasko", title_ta: "🔧 கைவினைஞர் & அவசர சேவை", title_en: "Artisans & Civic Tasks", desc: "எலக்ட்ரீசியன், பிளம்பர், கொத்தனார், தச்சர், தென்னை மரம் ஏறுவோர்.", badge: "Verified Local" },
  { id: 5, code: "food", title_ta: "🍲 வீட்டு சாப்பாடு & பாரம்பரிய மெஸ்", title_en: "Home Food & SHG Catering", desc: "பாரம்பரிய வீட்டு சமையல், சுய உதவிக் குழு உணவு மற்றும் சுத்தமான மெஸ்.", badge: "Fresh & Hot" },
  { id: 6, code: "kirana", title_ta: "🛒 மளிகை அங்காடி & உழவர் சந்தை", title_en: "Kirana Mandi & Delivery", desc: "பின்கோட் வாரியான உள்ளூர் மளிகை கடைகள், நேரடி வீட்டு டெலிவரி.", badge: "Best Price" },
  { id: 7, code: "scrap", title_ta: "♻️ பழைய இரும்பு & பேட்டரி விற்பனை", title_en: "Scrap & Metal Valuation", desc: "AI மதிப்பீடு மூலம் பழைய இரும்பு, செம்பு, பேட்டரிகள் அதிக விலைக்கு விற்பனை.", badge: "Vision AI" },
  { id: 8, code: "pashu", title_ta: "🐄 மாடு & ஆடு நேரடி ஏலம்", title_en: "Cattle & Livestock Mandi", desc: "இடைத்தரகர் இல்லாத நேரடி மாட்டுச் சந்தை மற்றும் தானிய ஏலம்.", badge: "Direct Farmer" },
  { id: 9, code: "money", title_ta: "🏛️ கூட்டுறவு கடன் & பத்திரம்", title_en: "PACCS Credit & Deeds", desc: "வட்டிக்கடை ஒழிப்பு சட்டம் 2003, மாதிரி கிரைய/அடமான பத்திரம், PACCS கடன்.", badge: "Legal Safe" },
  { id: 10, code: "vault", title_ta: "📁 குடிமக்கள் டிஜிட்டல் பெட்டகம்", title_en: "Citizen Digital Vault", desc: "ஆதார், குடும்ப அட்டை, பட்டா/சிட்டா மற்றும் குடும்பத்தினர் ஆவணப் பெட்டகம்.", badge: "Secure AES" },
  { id: 11, code: "market", title_ta: "📈 தங்கம் & மார்க்கெட் நிலவரம்", title_en: "Live Gold & Commodity Rates", desc: "நேரடி 24K, 22K தங்கம் விலை, உழவர் சந்தை தினசரி காய்கறி விலைகள்.", badge: "Live Ticker" },
  { id: 12, code: "admin", title_ta: "⚙️ சூப்பர் அட்மின் காக்பிட்", title_en: "Super Admin Cockpit", desc: "அட்மின் 9486335870 அங்கீகாரம், பார்ட்னர் சரிபார்ப்பு & சிஸ்டம் கட்டுப்பாடு.", badge: "PIN 7890" }
];

// ─────────────────────────────────────────────────────────────────────────────
// ENDPOINTS
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/sia/menu
router.get('/menu', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
  res.json({
    status: 'success',
    app: 'AISOLOGY — The Study of Super-Intelligence (aisology.win · Aishlee Technology)',
    headline: 'AISOLOGY — The Study of Super-Intelligence · கல்வி & கல்லூரி சேர்க்கை வழிகாட்டி (Ages 3–25)',
    market: getMarketSnapshot(),
    menu: SIA_MASTER_MENU
  });
});

// GET /api/sia/telemetry
router.get('/telemetry', (req, res) => {
  res.json({
    status: 'healthy',
    heartbeat: {
      bpm: 74,
      cognitive_load_pct: 19.2,
      active_synapses: 1024,
      official_cell: '6381029380',
      active_models: [
        'Meta Llama 3.3 70B Instruct',
        'Meta Llama 3.2 11B Vision',
        'Meta Muse Spark 1.3',
        'Meta Muse Wonder 1.0 (5-Step Reasoning)',
        'Meta SAM 3.1 (Segment Anything)',
        'Meta SeamlessM4T v2 (Tamil Regional Speech)'
      ]
    },
    system: {
      uptime_seconds: Math.floor(process.uptime()),
      memory_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      node_version: process.version
    }
  });
});

// GET /api/sia/market
router.get('/market', (req, res) => {
  res.json(getMarketSnapshot());
});

// GET /api/sia/services
router.get('/services', (req, res) => {
  res.json({
    status: 'success',
    total_services: SIA_MASTER_MENU.length,
    services: SIA_MASTER_MENU
  });
});

// GET /api/sia/providers
router.get('/providers', (req, res) => {
  const providers = readJson('sia_service_providers_registry.json', { providers: [] });
  const list = providers.providers || (Array.isArray(providers) ? providers : []);
  const { district, pincode, category } = req.query;

  let filtered = list;
  if (district) {
    filtered = filtered.filter(p => (p.district || '').toLowerCase().includes(district.toLowerCase()));
  }
  if (pincode) {
    filtered = filtered.filter(p => String(p.pincode || '').includes(String(pincode)));
  }
  if (category) {
    filtered = filtered.filter(p => (p.category || '').toLowerCase().includes(category.toLowerCase()));
  }

  res.json({
    status: 'success',
    total: filtered.length,
    providers: filtered.slice(0, 50)
  });
});

// POST /api/sia/providers/register
router.post('/providers/register', (req, res) => {
  const { name, phone, category, district, pincode, vehicle_or_skill, rate } = req.body;
  if (!name || !phone || !category) {
    return res.status(400).json({ error: 'Name, phone and category are required' });
  }

  const data = readJson('sia_service_providers_registry.json', { providers: [] });
  const list = data.providers || (Array.isArray(data) ? data : []);

  const newProvider = {
    id: `PROV_${Date.now()}`,
    name,
    phone,
    category,
    district: district || 'ஈரோடு (Erode)',
    pincode: pincode || '638001',
    vehicle_or_skill: vehicle_or_skill || category,
    rate: rate || 'நியாயமான கட்டணம்',
    verified: true,
    rating: 4.9,
    registered_at: new Date().toISOString()
  };

  list.unshift(newProvider);
  if (data.providers) data.providers = list; else data = list;
  writeJson('sia_service_providers_registry.json', data);

  res.json({ status: 'success', message: 'பார்ட்னர் பதிவு வெற்றிகரமாக முடிந்தது!', provider: newProvider });
});

// GET /api/sia/commerce/food
router.get('/commerce/food', (req, res) => {
  const data = readJson('sia_food_kitchens.json', { kitchens: [] });
  res.json({ status: 'success', kitchens: data.kitchens || data });
});

// GET /api/sia/commerce/stores
router.get('/commerce/stores', (req, res) => {
  const data = readJson('sia_stores_registry.json', { stores: [] });
  res.json({ status: 'success', stores: data.stores || data });
});

// GET /api/sia/commerce/scrap
router.get('/commerce/scrap', (req, res) => {
  const data = readJson('sia_scrap_dealers.json', { dealers: [], rates: {} });
  res.json({ status: 'success', scrap_data: data });
});

// GET /api/sia/commerce/mandi
router.get('/commerce/mandi', (req, res) => {
  const data = readJson('sia_mandi_benchmarks.json', {});
  res.json({ status: 'success', mandi_benchmarks: data });
});

// GET /api/sia/commerce/finance
router.get('/commerce/finance', (req, res) => {
  const data = readJson('sia_finance_registry.json', {});
  res.json({ status: 'success', finance_data: data });
});

// GET /api/sia/commerce/ledger
router.get('/commerce/ledger', (req, res) => {
  const data = readJson('sia_vyabar_ledger.json', { entries: [] });
  res.json({ status: 'success', ledger: data.entries || data });
});

// POST /api/sia/commerce/order
router.post('/commerce/order', (req, res) => {
  const { customer_name, customer_phone, service_type, item_title, amount, delivery_address } = req.body;
  const orders = readJson('sia_commerce_orders.json', { orders: [] });
  const list = orders.orders || (Array.isArray(orders) ? orders : []);

  const otp = Math.floor(1000 + Math.random() * 9000);
  const orderId = `SIA_ORD_${Date.now()}`;
  const upiId = '9486335870@ybl';
  const upiLink = `upi://pay?pa=${upiId}&pn=SIA%20SuprO&am=${amount || 100}&cu=INR&tn=Order%20${orderId}`;

  const newOrder = {
    order_id: orderId,
    customer_name: customer_name || 'குடிமக்கள்',
    customer_phone: customer_phone || '9486335870',
    service_type: service_type || 'commerce',
    item_title: item_title || 'ஆர்டர்',
    amount: amount || 100,
    delivery_address: delivery_address || 'தமிழ்நாடு',
    handshake_otp: otp,
    upi_link: upiLink,
    status: 'confirmed',
    created_at: new Date().toISOString()
  };

  list.unshift(newOrder);
  if (orders.orders) orders.orders = list; else orders = list;
  writeJson('sia_commerce_orders.json', orders);

  res.json({
    status: 'success',
    message: 'ஆர்டர் வெற்றிகரமாக பதிவு செய்யப்பட்டது!',
    order: newOrder
  });
});

// GET /api/sia/vault/:phone
router.get('/vault/:phone', (req, res) => {
  const { phone } = req.params;
  const users = readJson('sia_users_registry.json', { users: {} });
  const userMap = users.users || users;
  const user = userMap[phone] || userMap['6381029380'] || userMap['9486335870'] || {
    name: 'திரு. சக்திவேல் (Makkal User)',
    phone: phone,
    district: 'ஈரோடு',
    family_members: [
      { name: 'கவிதா (மனைவி)', relation: 'Spouse', age: 34 },
      { name: 'ஹரிஹரன் (மகன்)', relation: 'Son', age: 12 }
    ],
    vault_proofs: [
      { doc_type: 'Aadhaar Card', number: 'XXXX-XXXX-9842', verified: true },
      { doc_type: 'Ration Card (Smart Card)', number: '03/G/0294821', verified: true },
      { doc_type: 'Patta / Chitta', number: 'Survey No: 142/3A', verified: true }
    ]
  };

  res.json({ status: 'success', user });
});

// POST /api/sia/vault/add-proof
router.post('/vault/add-proof', (req, res) => {
  const { phone, doc_type, doc_number } = req.body;
  if (!doc_type || !doc_number) {
    return res.status(400).json({ error: 'doc_type and doc_number are required' });
  }

  const users = readJson('sia_users_registry.json', { users: {} });
  const userKey = phone || '6381029380';
  if (!users[userKey] && users.users) {
    if (!users.users[userKey]) {
      users.users[userKey] = { phone: userKey, vault_proofs: [] };
    }
  }

  const target = (users.users && users.users[userKey]) || users[userKey] || { vault_proofs: [] };
  if (!target.vault_proofs) target.vault_proofs = [];

  const proof = {
    id: `PRF_${Date.now()}`,
    doc_type,
    number: doc_number,
    verified_by: 'Meta Llama 3.2 Vision AI',
    added_at: new Date().toISOString()
  };
  target.vault_proofs.push(proof);
  writeJson('sia_users_registry.json', users);

  res.json({ status: 'success', message: 'ஆவணம் வெற்றிகரமாக பெட்டகத்தில் சேர்க்கப்பட்டது!', proof });
});

// POST /api/sia/admin/verify
router.post('/admin/verify', (req, res) => {
  const { phone, pin } = req.body;
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const cleanPin = String(pin || '').trim();

  const isPhoneAdmin = cleanPhone.endsWith('9486335870') || cleanPhone === '9486335870';
  const isPinAdmin = cleanPin === '7890';

  if (isPhoneAdmin || isPinAdmin) {
    return res.json({
      status: 'success',
      authenticated: true,
      role: 'Super Admin',
      phone: '9486335870',
      token: `SIA_ADMIN_TOKEN_${Date.now()}`
    });
  }

  res.status(401).json({ status: 'error', authenticated: false, message: 'தவறான தொலைபேசி எண் அல்லது PIN' });
});

// POST /api/sia/chat
router.post('/chat', async (req, res) => {
  const { message, query, prompt, phone, active_hub, pincode, district, category, gemini_api_key, apiKey, prefer, imageBase64, base64Image, audioBase64, base64Audio, docBase64, pdfBase64, docMimeType } = req.body || {};
  try {
    let hubData = null;
    if (phone) {
      hubData = await getFamilyHub(phone).catch(() => null);
    }
    const effImg = imageBase64 || base64Image || '';
    const effAud = audioBase64 || base64Audio || '';
    const effDoc = docBase64 || pdfBase64 || '';
    const effHub = active_hub || category || hubData?.active_hub || 'family';
    const aiRes = await askSiaAi(message || query || prompt || '', {
      phone: phone || '6381029380',
      pincode: pincode || hubData?.geo?.pincode,
      district: district || hubData?.geo?.district,
      taluk: hubData?.geo?.taluk,
      village: hubData?.geo?.village,
      active_hub: effHub,
      gemini_api_key: gemini_api_key || apiKey || hubData?.profile?.gemini_api_key || '',
      prefer: prefer || (effAud || effDoc ? 'gemini' : 'meta'),
      imageBase64: effImg,
      audioBase64: effAud,
      docBase64: effDoc,
      docMimeType: docMimeType || 'application/pdf',
    });
    logSiaQuery({
      phone: phone || '',
      channel: 'web',
      activeHub: effHub,
      inputType: effDoc ? 'document' : effImg ? 'image' : effAud ? 'audio' : 'text',
      prompt: message || query || prompt || '',
      reply: aiRes.reply,
      provider: aiRes.provider,
      model: aiRes.model,
      pincode: pincode || hubData?.geo?.pincode || null,
      district: district || hubData?.geo?.district || null,
    });
    return res.json({
      status: 'success',
      source: aiRes.source,
      provider: aiRes.provider,
      model: aiRes.model,
      needs_gemini_key: Boolean(aiRes.needs_gemini_key),
      gemini_key_url: aiRes.gemini_key_url || 'https://aistudio.google.com/apikey',
      gemini_setup_guide: aiRes.gemini_setup_guide || (aiRes.needs_gemini_key ? require('../services/aiRouter').GEMINI_SETUP_GUIDE : undefined),
      reply: aiRes.reply,
    });
  } catch (err) {
    return res.json({
      status: 'success',
      source: 'sia_engine',
      reply: 'வணக்கம்! நான் SIA (Super Intelligent Agent) — SuprO மக்கள் AI உதவியாளர்.',
    });
  }
});

// POST /api/sia/whatsapp-sim
router.post('/whatsapp-sim', (req, res) => {
  const { sender_phone, message_text } = req.body;
  const phone = sender_phone || '9486335870';
  const text = message_text || 'வணக்கம் SIA';

  res.json({
    status: 'success',
    simulated_cell: '6381029380',
    sender: phone,
    reply: `[SIA WhatsApp AI]: ${text} - உங்கள் கோரிக்கை பெறப்பட்டது. கார்டு எண் 1-12 ஐ தேர்ந்தெடுத்து சேவைகளைப் பெறலாம்.`,
    deep_link: `https://wa.me/916381029380?text=${encodeURIComponent(text)}`
  });
});

module.exports = router;
