const axios = require('axios');
const { pool } = require('../db');
const { normalizePhone, getPhoneVariants } = require('./geo');

const GEMINI_KEY_ACCESS_URL = 'https://aistudio.google.com/apikey';

const GEMINI_SETUP_GUIDE = {
  url: GEMINI_KEY_ACCESS_URL,
  title_en: 'How to get your Free Google Gemini API Key Online',
  title_ta: 'இலவச Google Gemini API Key ஆன்லைனில் பெறுவது எப்படி?',
  steps_en: [
    `1. Open ${GEMINI_KEY_ACCESS_URL} and sign in with your Google account.`,
    '2. Tap "Create API Key" and copy the generated key (starts with AIza...).',
    '3. Paste the key into AISOLOGY Setup / Profile for everyday AI assistance.',
  ],
  steps_ta: [
    `1. ${GEMINI_KEY_ACCESS_URL} இணைப்பைத் தொட்டு உங்கள் Google கணக்கில் உள்நுழையவும்.`,
    '2. "Create API Key" பொத்தானை அழுத்தி, "AIza..." எனத் தொடங்கும் Key-ஐ Copy செய்யவும்.',
    '3. அந்த Key-ஐ AISOLOGY Setup அல்லது Profile-ல் Paste செய்து சேமித்தால் தினசரி AI உதவி உடனே செயல்படும்.',
  ],
};

// Ordered from fastest (~3s) to deepest reasoning (~9s); all support image_url vision on api.meta.ai/v1
const META_CHAT_MODELS = [
  'muse-ember-1.1',
  process.env.DEFAULT_CHAT_MODEL || 'muse-spark-1.3',
  process.env.REASONING_MODEL || 'muse-wonder-1.0',
];

const GEMINI_CANDIDATE_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.5-pro',
  'gemini-flash-latest',
];

function getEnvGeminiKeyPool() {
  const rawList = [];
  if (process.env.GEMINI_API_KEYS) {
    rawList.push(...String(process.env.GEMINI_API_KEYS).split(/[,;\s\n]+/));
  }
  if (process.env.GEMINI_API_KEY) {
    rawList.push(String(process.env.GEMINI_API_KEY));
  }
  for (let i = 1; i <= 12; i += 1) {
    const k = process.env[`GEMINI_API_KEY_${i}`];
    if (k) rawList.push(String(k));
  }
  return Array.from(new Set(rawList.map((s) => String(s || '').trim()).filter((s) => s.length >= 10)));
}

function isAdminAiCaller(phone = '', role = '', explicitAdmin = false) {
  if (explicitAdmin === true) return true;
  if (String(role || '').trim().toLowerCase() === 'admin') return true;
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) return false;
  const envAdmins = String(process.env.ADMIN_PHONES || '6381029380,9486335870')
    .split(',')
    .map((p) => p.replace(/\D/g, '').slice(-10))
    .filter(Boolean);
  return envAdmins.includes(clean10);
}

async function getUserGeminiKey(phone, explicitKey = '', { allowEnvFallback = true } = {}) {
  if (explicitKey && String(explicitKey).trim()) {
    return { key: String(explicitKey).trim(), isPersonal: true, source: 'explicit' };
  }
  const { clean10 } = normalizePhone(phone);
  if (clean10 && clean10.length === 10) {
    try {
      const variants = getPhoneVariants(phone);
      let r = await pool.query(
        `SELECT gemini_api_key FROM profiles
         WHERE (phone = ANY($1::text[]) OR whatsapp = ANY($1::text[]))
           AND gemini_api_key IS NOT NULL AND gemini_api_key != ''
         ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
        [variants]
      );
      if (r.rows.length === 0) {
        r = await pool.query(
          `SELECT gemini_api_key FROM profiles
           WHERE (phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2)
             AND gemini_api_key IS NOT NULL AND gemini_api_key != ''
           ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
          [`%${clean10}%`, `%91${clean10}%`]
        );
      }
      if (r.rows[0]?.gemini_api_key) {
        return { key: String(r.rows[0].gemini_api_key).trim(), isPersonal: true, source: 'user_profile' };
      }
    } catch (_) {}
  }
  if (!allowEnvFallback) {
    return { key: '', isPersonal: false, source: 'none' };
  }
  const poolKeys = getEnvGeminiKeyPool();
  const serverKey = poolKeys[0] || (process.env.GEMINI_API_KEY || '').trim();
  return { key: serverKey, isPersonal: false, source: serverKey ? 'env' : 'none' };
}

function normalizeImageData(imageBase64, defaultMime = 'image/jpeg') {
  if (!imageBase64) return null;
  const s = String(imageBase64).trim();
  const match = s.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], data: match[2], dataUri: s };
  }
  return { mimeType: defaultMime, data: s, dataUri: `data:${defaultMime};base64,${s}` };
}

function normalizeBinaryData(rawBase64, defaultMime) {
  if (!rawBase64) return null;
  const s = String(rawBase64).trim();
  const match = s.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: defaultMime, data: s };
}

let _basetenAuthDisabledUntil = 0;

async function callMetaCompatibleProvider({ apiBase, apiKey, model, systemPrompt, userPrompt, imageData, reasoningEffort = 'low', timeoutMs = 18000 }) {
  if (!apiKey || !apiBase || !model) return null;
  const messages = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  if (imageData) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: userPrompt },
        { type: 'image_url', image_url: { url: imageData.dataUri } },
      ],
    });
  } else {
    messages.push({ role: 'user', content: userPrompt });
  }

  const res = await axios.post(
    `${apiBase.replace(/\/$/, '')}/chat/completions`,
    {
      model,
      messages,
      temperature: 0.3,
      reasoning_effort: reasoningEffort,
      max_tokens: 4096,
    },
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      timeout: timeoutMs,
    }
  );
  const text = res.data?.choices?.[0]?.message?.content;
  return text ? String(text).trim() : null;
}

async function transcribeMetaAudio(audioData) {
  const apiKey = process.env.META_MODEL_API_KEY || '';
  const apiBase = (process.env.META_API_BASE || 'https://api.meta.ai/v1').replace(/\/$/, '');
  const model = process.env.AUDIO_TRANSCRIBE_MODEL || 'muse-voice-transcribe-1.0';
  if (!apiKey || !audioData?.data) return null;

  try {
    const buffer = Buffer.from(audioData.data, 'base64');
    const boundary = `----SuprOBoundary${Date.now()}`;
    const ext = audioData.mimeType.includes('mp3') ? 'mp3' : audioData.mimeType.includes('wav') ? 'wav' : 'ogg';
    const header =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="model"\r\n\r\n${model}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="voice.${ext}"\r\n` +
      `Content-Type: ${audioData.mimeType}\r\n\r\n`;
    const footer = `\r\n--${boundary}--\r\n`;
    const body = Buffer.concat([Buffer.from(header, 'utf8'), buffer, Buffer.from(footer, 'utf8')]);

    const res = await axios.post(`${apiBase}/audio/transcriptions`, body, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      timeout: 12000,
    });
    if (res.data?.text) return String(res.data.text).trim();
  } catch (err) {
    console.warn('[META AUDIO TRANSCRIBE FALLBACK]', err.response?.status || err.message);
  }
  return null;
}

async function callGemini({ apiKey, systemPrompt, userPrompt, imageData, audioData, docData, timeoutMs = 18000, maxOutputTokens = 1600, responseMimeType = '' }) {
  if (!apiKey) return null;
  const parts = [{ text: systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt }];
  if (imageData?.data) {
    parts.push({ inlineData: { mimeType: imageData.mimeType, data: imageData.data } });
  }
  if (audioData?.data) {
    parts.push({ inlineData: { mimeType: audioData.mimeType, data: audioData.data } });
  }
  if (docData?.data) {
    parts.push({ inlineData: { mimeType: docData.mimeType, data: docData.data } });
  }

  for (const model of GEMINI_CANDIDATE_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = { temperature: 0.3, maxOutputTokens };
      if (responseMimeType) generationConfig.responseMimeType = responseMimeType;
      const res = await axios.post(
        url,
        {
          contents: [{ parts }],
          generationConfig,
        },
        { headers: { 'Content-Type': 'application/json' }, timeout: timeoutMs }
      );
      const reply = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (reply) {
        return { model, reply: String(reply).trim() };
      }
    } catch (err) {
      const status = err.response?.status;
      if (status === 400 || status === 403) {
        console.warn('[GEMINI KEY/AUTH WARN]', status, err.response?.data?.error?.message || err.message);
        break;
      }
    }
  }
  return null;
}

async function logSiaQuery({
  phone = '',
  channel = 'whatsapp',
  activeHub = 'family',
  inputType = 'text',
  prompt = '',
  reply = '',
  provider = '',
  model = '',
  mediaUrl = null,
  voiceUrl = null,
  pincode = null,
  district = null,
  metadata = {},
}) {
  const { clean10 } = normalizePhone(phone);
  try {
    await pool.query(
      `INSERT INTO sia_query_logs (phone, channel, active_hub, input_type, prompt, ai_reply, provider, model, media_url, voice_url, pincode, district, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)`,
      [
        clean10 || null,
        channel,
        activeHub || 'family',
        inputType || 'text',
        String(prompt || '').slice(0, 1200),
        String(reply || '').slice(0, 4000),
        provider || null,
        model || null,
        mediaUrl || null,
        voiceUrl || null,
        pincode || null,
        district || null,
        JSON.stringify(metadata || {}),
      ]
    );
  } catch (err) {
    console.warn('[SIA QUERY LOG WARN]', err.message);
  }
}

/**
 * Unified Multi-Model Cascade Router for BOTH WhatsApp Bot & Web/Mobile Apps:
 * - Text & Photo Vision: Meta AI (muse-ember-1.1 -> muse-spark-1.3 -> muse-wonder-1.0) <-> Gemini BYOK -> SIA Bridge -> Statutory Fallback
 * - Voice Audio & PDF Forms: Gemini BYOK native multimodal first (Meta audio STT attempted if REST enabled) -> helpful Gemini Set-It-Now guidance if no key
 */
async function askAiCascade({
  prompt,
  systemPrompt = '',
  phone = '',
  role = '',
  isAdmin = false,
  strictUserGemini = false,
  userGeminiKey = '',
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  audioBase64 = '',
  audioMimeType = 'audio/ogg',
  docBase64 = '',
  docMimeType = 'application/pdf',
  prefer = 'meta',
  deepReasoning = false,
  fallbackBuilder = null,
}) {
  const attempts = [];
  const imageData = normalizeImageData(imageBase64, imageMimeType);
  const audioData = normalizeBinaryData(audioBase64, audioMimeType);
  const docData = normalizeBinaryData(docBase64, docMimeType);
  let effectivePrompt = String(prompt || '')
    .replace(/^\[(?:audio|image|document|video|sticker|message)\]$/i, '')
    .trim();

  const adminCaller = isAdminAiCaller(phone, role, isAdmin);

  if (audioData && !effectivePrompt) {
    const transcript = adminCaller ? await transcribeMetaAudio(audioData) : null;
    if (transcript) {
      effectivePrompt = `Citizen voice message transcript: "${transcript}". Reply helpfully and concisely in Tamil or English matching the user.`;
    } else {
      effectivePrompt = 'Listen carefully to this Tamil or English citizen voice note, summarize what they are asking, and give a clear, actionable answer.';
    }
  }
  if (docData && !effectivePrompt) {
    effectivePrompt = 'Read this document/PDF completely, summarize key takeaways clearly in Tamil + English, and list actionable points.';
  }

  const userGemInfo = await getUserGeminiKey(phone, userGeminiKey, { allowEnvFallback: false });
  const personalGeminiKey = userGemInfo?.key || '';
  const hasPersonalGeminiKey = Boolean(personalGeminiKey);
  const envGeminiPool = getEnvGeminiKeyPool();
  const legacyEnvKey = String(process.env.GEMINI_API_KEY || '').trim();
  const effectiveGeminiPool = adminCaller
    ? Array.from(new Set([personalGeminiKey, ...envGeminiPool].filter(Boolean)))
    : (personalGeminiKey ? [personalGeminiKey] : (!strictUserGemini && legacyEnvKey ? [legacyEnvKey] : []));

  // STRICT USER MODE (Non-Admin ToolBox): ONLY runs using User's saved Profile Gemini API Key
  if (strictUserGemini && !adminCaller && !hasPersonalGeminiKey) {
    return {
      source: 'gemini_key_prompt',
      provider: 'fallback',
      model: 'user_gemini_key_required',
      needs_gemini_key: true,
      gemini_key_url: GEMINI_KEY_ACCESS_URL,
      gemini_setup_guide: GEMINI_SETUP_GUIDE,
      reply:
        `🔑 *Please Add Your Free Google Gemini API Key in Profile*\n\n` +
        `SIA ToolBox runs on your personal Gemini API key saved in your AISOLOGY Profile.\n` +
        `1. Open ${GEMINI_KEY_ACCESS_URL} and tap "Create API Key".\n` +
        `2. Open AISOLOGY Profile / Settings -> paste your "AIza..." key and Save.\n` +
        `3. Come back here to solve doubts, summarize PDFs & links, explain daily news, and generate Official/Personal Letter PDFs instantly!`,
      attempts: ['strict_user_gemini_missing'],
    };
  }

  const metaKey = (process.env.META_MODEL_API_KEY || '').trim();
  const metaBase = (process.env.META_API_BASE || 'https://api.meta.ai/v1').trim();
  const basetenKey = (process.env.BASETEN_API_KEY || '').trim();
  const basetenBase = (process.env.BASETEN_API_BASE || 'https://inference.baseten.co/v1').trim();
  const basetenModels = Array.from(
    new Set(
      [
        ...(process.env.BASETEN_MODELS ? String(process.env.BASETEN_MODELS).split(/[,;\s]+/) : []),
        process.env.BASETEN_MODEL_ID || 'meta-models/muse-spark-open-1026',
      ]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );

  const envMetaModels = process.env.META_CHAT_MODELS
    ? String(process.env.META_CHAT_MODELS).split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean)
    : [];
  const metaQueue = Array.from(
    new Set([
      ...(deepReasoning
        ? [process.env.REASONING_MODEL || 'muse-wonder-1.0', process.env.DEFAULT_CHAT_MODEL || 'muse-spark-1.3', 'muse-ember-1.1']
        : META_CHAT_MODELS),
      ...envMetaModels,
    ])
  );

  const canUseAdminInfra = !strictUserGemini || adminCaller;

  const tryMetaChain = async () => {
    const hasAudioOnly = Boolean(audioData && effectivePrompt.startsWith('Listen carefully to this Tamil or English'));
    if (!canUseAdminInfra || !metaKey || hasAudioOnly || docData) return null;
    for (const model of metaQueue) {
      try {
        attempts.push(`meta:${model}`);
        const reply = await callMetaCompatibleProvider({
          apiBase: metaBase,
          apiKey: metaKey,
          model,
          systemPrompt,
          userPrompt: effectivePrompt,
          imageData,
          reasoningEffort: deepReasoning ? 'medium' : 'low',
          timeoutMs: imageData || deepReasoning ? 22000 : 18000,
        });
        if (reply) return { source: `meta_${model}`, provider: 'meta', model, reply, attempts, needs_gemini_key: false, ai_tier: adminCaller ? 'admin_stack' : 'meta' };
      } catch (err) {
        const msg = err.message || '';
        const status = err.response?.status;
        console.warn(`[AI ROUTER META WARN ${model}]`, status || '', msg);
        if (!status || status === 401 || status === 403 || msg.includes('timeout')) {
          break;
        }
      }
    }
    return null;
  };

  const tryBaseten = async () => {
    if (!canUseAdminInfra || !basetenKey || audioData || docData || Date.now() < _basetenAuthDisabledUntil) return null;
    for (const bModel of basetenModels) {
      if (imageData && !bModel.toLowerCase().includes('vision') && !bModel.toLowerCase().includes('muse')) continue;
      try {
        attempts.push(`baseten:${bModel}`);
        const reply = await callMetaCompatibleProvider({
          apiBase: basetenBase,
          apiKey: basetenKey,
          model: bModel,
          systemPrompt,
          userPrompt: effectivePrompt,
          imageData: imageData || undefined,
          timeoutMs: 12000,
        });
        if (reply) return { source: `baseten_${bModel}`, provider: 'baseten', model: bModel, reply, attempts, needs_gemini_key: false, ai_tier: adminCaller ? 'admin_stack' : 'baseten' };
      } catch (err) {
        if (err.response?.status === 401 || err.response?.status === 403) {
          _basetenAuthDisabledUntil = Date.now() + 30 * 60 * 1000;
          break;
        }
        console.warn(`[AI ROUTER BASETEN WARN ${bModel}]`, err.message);
      }
    }
    return null;
  };

  const tryGeminiChain = async () => {
    if (!effectiveGeminiPool.length) return null;
    for (let kIdx = 0; kIdx < effectiveGeminiPool.length; kIdx += 1) {
      const gKey = effectiveGeminiPool[kIdx];
      attempts.push(effectiveGeminiPool.length > 1 ? `gemini:k${kIdx + 1}` : 'gemini');
      const gem = await callGemini({
        apiKey: gKey,
        systemPrompt,
        userPrompt: effectivePrompt,
        imageData,
        audioData,
        docData,
        timeoutMs: 18000,
      });
      if (gem?.reply) {
        return {
          source: `gemini_${gem.model}`,
          provider: 'gemini',
          model: gem.model,
          reply: gem.reply,
          attempts,
          needs_gemini_key: false,
          ai_tier: adminCaller ? 'admin_env_gemini_pool' : (hasPersonalGeminiKey ? 'user_profile_gemini' : 'gemini'),
        };
      }
    }
    return null;
  };

  const cascadeBudgetMs = Math.max(8000, parseInt(process.env.AI_CASCADE_BUDGET_MS || '25000', 10));
  const cascadeStart = Date.now();
  const remainingBudget = () => cascadeBudgetMs - (Date.now() - cascadeStart);

  // Admin: Meta All Models -> Baseten Infra All Models -> All .env Gemini Keys Pool (Gemini first for Audio/PDF)
  // Regular User (when not strict fallback): User Profile Gemini Key first, then fallback
  const runners = strictUserGemini && !adminCaller
    ? [tryGeminiChain]
    : (adminCaller
        ? ((audioData || docData || prefer === 'gemini')
            ? [tryGeminiChain, tryMetaChain, tryBaseten]
            : [tryMetaChain, tryBaseten, tryGeminiChain])
        : ((hasPersonalGeminiKey || audioData || docData || prefer === 'gemini')
            ? [tryGeminiChain, tryMetaChain, tryBaseten]
            : [tryMetaChain, tryGeminiChain, tryBaseten]));

  for (const run of runners) {
    if (remainingBudget() < 2500) break;
    const hit = await run();
    if (hit) return hit;
  }

  // Optional external SIA bridge (never stalls >1s)
  const bridgeUrl = process.env.SIA_BRIDGE_URL || 'http://127.0.0.1:7788';
  if (canUseAdminInfra && bridgeUrl && bridgeUrl !== 'disabled' && remainingBudget() >= 1500 && !imageData && !audioData && !docData && effectivePrompt) {
    try {
      attempts.push('sia_bridge');
      const br = await axios.post(`${bridgeUrl}/sia/chat`, { message: effectivePrompt, phone: phone || '6381029380' }, { timeout: 1000 });
      if (br.data?.reply) {
        return {
          source: 'unified_ai',
          provider: 'bridge',
          model: 'sia_bridge',
          reply: br.data.reply,
          attempts,
          needs_gemini_key: !hasPersonalGeminiKey,
          gemini_key_url: GEMINI_KEY_ACCESS_URL,
          gemini_setup_guide: !hasPersonalGeminiKey ? GEMINI_SETUP_GUIDE : undefined,
        };
      }
    } catch (_) {}
  }

  attempts.push('supro_fallback');
  const needsGeminiForMedia = Boolean((strictUserGemini || audioData || docData) && !effectiveGeminiPool.length);
  if (needsGeminiForMedia) {
    return {
      source: 'gemini_key_prompt',
      provider: 'fallback',
      model: 'supro_byok_prompt',
      needs_gemini_key: true,
      gemini_key_url: GEMINI_KEY_ACCESS_URL,
      gemini_setup_guide: GEMINI_SETUP_GUIDE,
      reply:
        `🔑 *Free Personal Gemini API Key Setup (English & தமிழ்):*\n\n` +
        `🌐 *Online Link:* ${GEMINI_KEY_ACCESS_URL}\n\n` +
        `*English Steps:*\n` +
        `1. Open ${GEMINI_KEY_ACCESS_URL} & sign in with Google.\n` +
        `2. Tap *"Create API Key"* and copy the \`AIza...\` key.\n` +
        `3. Paste it in AISOLOGY Setup/Profile (or send here on WhatsApp) for instant voice, PDF & daily AI assistance.\n\n` +
        `*தமிழ் வழிமுறை:*\n` +
        `1. ${GEMINI_KEY_ACCESS_URL} இணைப்பைத் தொட்டு Google கணக்கில் உள்நுழையவும்.\n` +
        `2. *"Create API Key"* தட்டி \`AIza...\` Key-ஐ Copy செய்யவும்.\n` +
        `3. AISOLOGY Setup / Profile-ல் Paste செய்தால் குரல், PDF மற்றும் அன்றாட AI உதவிகள் உடனே செயல்படும்!`,
      attempts,
    };
  }

  const fb = typeof fallbackBuilder === 'function' ? fallbackBuilder(effectivePrompt) : null;
  return {
    source: fb?.source || 'sia_engine',
    provider: 'fallback',
    model: 'supro_statutory',
    needs_gemini_key: !hasPersonalGeminiKey,
    gemini_key_url: GEMINI_KEY_ACCESS_URL,
    gemini_setup_guide: !hasPersonalGeminiKey ? GEMINI_SETUP_GUIDE : undefined,
    reply: fb?.reply || 'வணக்கம்! நான் *SIA (மக்கள் AI)* — AISOLOGY உதவியாளர். உங்கள் கேள்விக்கு தமிழிலோ ஆங்கிலத்திலோ உதவ தயார்.',
    attempts,
  };
}

async function transcribeAudioMessage({
  audioBase64 = '',
  audioMimeType = 'audio/ogg',
  phone = '',
  userGeminiKey = '',
} = {}) {
  const audioData = normalizeBinaryData(audioBase64, audioMimeType);
  if (!audioData?.data) return null;

  const metaTranscript = await transcribeMetaAudio(audioData);
  if (metaTranscript) return metaTranscript;

  const { key: effectiveGeminiKey } = await getUserGeminiKey(phone, userGeminiKey);
  if (!effectiveGeminiKey) return null;

  const gem = await callGemini({
    apiKey: effectiveGeminiKey,
    systemPrompt: 'You are an accurate speech-to-text transcriber for Tamil and Indian English.',
    userPrompt:
      'Transcribe ONLY the exact spoken words from this audio note. Keep all produce names, quantities (kg/dozen/litre/bundle), prices/rupees (Rs/₹/ரூபாய்), and 6-digit pincodes verbatim. Return plain transcript text only.',
    audioData,
    timeoutMs: 15000,
  });
  return gem?.reply ? String(gem.reply).trim() : null;
}

module.exports = {
  GEMINI_KEY_ACCESS_URL,
  GEMINI_SETUP_GUIDE,
  GEMINI_CANDIDATE_MODELS,
  getEnvGeminiKeyPool,
  isAdminAiCaller,
  callGemini,
  getUserGeminiKey,
  transcribeAudioMessage,
  askAiCascade,
  logSiaQuery,
};
