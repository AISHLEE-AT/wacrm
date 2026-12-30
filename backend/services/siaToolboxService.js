const dns = require('dns').promises;
const net = require('net');
const axios = require('axios');
const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const {
  askAiCascade,
  getUserGeminiKey,
  getEnvGeminiKeyPool,
  isAdminAiCaller,
  GEMINI_KEY_ACCESS_URL,
  GEMINI_SETUP_GUIDE,
} = require('./aiRouter');
const { publishEvent } = require('./realtimeHub');
const { buildLetterPdfBuffer, buildCommodityBillPdfBuffer } = require('./studyPdfGenerator');

let _toolboxSchemaEnsured = false;

async function ensureSiaToolboxSchema() {
  if (_toolboxSchemaEnsured) return;
  await pool
    .query(`
      CREATE TABLE IF NOT EXISTS public.sia_letters (
        id SERIAL PRIMARY KEY,
        user_phone VARCHAR(24) NOT NULL DEFAULT '',
        category VARCHAR(24) NOT NULL DEFAULT 'official',
        letter_type VARCHAR(48) NOT NULL DEFAULT 'general',
        language VARCHAR(16) NOT NULL DEFAULT 'en',
        subject VARCHAR(240) NOT NULL DEFAULT '',
        recipient VARCHAR(200) NOT NULL DEFAULT '',
        sender_name VARCHAR(160) NOT NULL DEFAULT '',
        sender_address TEXT DEFAULT '',
        body_text TEXT NOT NULL,
        meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_sia_letters_phone
        ON public.sia_letters (user_phone, created_at DESC);

      CREATE TABLE IF NOT EXISTS public.sia_commodity_parties (
        id SERIAL PRIMARY KEY,
        vendor_phone VARCHAR(24) NOT NULL,
        commodity_type VARCHAR(16) NOT NULL DEFAULT 'milk',
        vendor_role VARCHAR(16) NOT NULL DEFAULT 'collector',
        party_name VARCHAR(120) NOT NULL,
        party_phone VARCHAR(24) DEFAULT '',
        unit_label VARCHAR(24) NOT NULL DEFAULT 'Litre',
        default_rate NUMERIC(10, 2),
        default_session VARCHAR(16) NOT NULL DEFAULT 'morning',
        notes TEXT DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_sia_comm_parties_vendor
        ON public.sia_commodity_parties (vendor_phone, commodity_type, is_active);
      CREATE INDEX IF NOT EXISTS idx_sia_comm_parties_phone
        ON public.sia_commodity_parties (party_phone, commodity_type);

      CREATE TABLE IF NOT EXISTS public.sia_commodity_daily_rates (
        id SERIAL PRIMARY KEY,
        vendor_phone VARCHAR(24) NOT NULL,
        commodity_type VARCHAR(16) NOT NULL DEFAULT 'milk',
        entry_date DATE NOT NULL,
        session VARCHAR(16) NOT NULL DEFAULT 'all',
        rate_per_unit NUMERIC(10, 2) NOT NULL DEFAULT 0,
        notes VARCHAR(200) DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (vendor_phone, commodity_type, entry_date, session)
      );

      CREATE TABLE IF NOT EXISTS public.sia_commodity_entries (
        id SERIAL PRIMARY KEY,
        vendor_phone VARCHAR(24) NOT NULL,
        party_id INTEGER NOT NULL,
        party_phone VARCHAR(24) DEFAULT '',
        commodity_type VARCHAR(16) NOT NULL DEFAULT 'milk',
        vendor_role VARCHAR(16) NOT NULL DEFAULT 'collector',
        entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
        session VARCHAR(16) NOT NULL DEFAULT 'morning',
        quantity NUMERIC(10, 3) NOT NULL DEFAULT 0,
        unit_label VARCHAR(24) NOT NULL DEFAULT 'Litre',
        rate_per_unit NUMERIC(10, 2),
        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        quality_note VARCHAR(160) DEFAULT '',
        source VARCHAR(16) NOT NULL DEFAULT 'vendor_live',
        is_rate_locked BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_sia_comm_entries_vendor_date
        ON public.sia_commodity_entries (vendor_phone, commodity_type, entry_date DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_sia_comm_entries_party_phone
        ON public.sia_commodity_entries (party_phone, commodity_type, entry_date DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_sia_comm_entries_party_id
        ON public.sia_commodity_entries (party_id, entry_date DESC, id DESC);

      CREATE TABLE IF NOT EXISTS public.sia_commodity_payments (
        id SERIAL PRIMARY KEY,
        vendor_phone VARCHAR(24) NOT NULL,
        party_id INTEGER NOT NULL,
        party_phone VARCHAR(24) DEFAULT '',
        commodity_type VARCHAR(16) NOT NULL DEFAULT 'milk',
        payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
        amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        mode VARCHAR(24) NOT NULL DEFAULT 'cash',
        note VARCHAR(200) DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_sia_comm_pay_party
        ON public.sia_commodity_payments (party_id, payment_date DESC);
    `)
    .catch(() => {});
  _toolboxSchemaEnsured = true;
}

function normCommodity(raw = 'milk') {
  return String(raw || '').trim().toLowerCase() === 'flower' ? 'flower' : 'milk';
}

function normSession(raw = 'morning') {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'evening' || s === 'pm' || s === 'e') return 'evening';
  if (s === 'all' || s === 'both') return 'all';
  return 'morning';
}

function todayIstDate() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

function cleanDateStr(raw, fallback = '') {
  const s = String(raw || '').trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return fallback || todayIstDate();
}

function isPrivateIpAddress(ip = '') {
  const s = String(ip || '').trim().toLowerCase();
  if (!s) return true;
  if (s === '::1' || s === '0:0:0:0:0:0:0:1' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80:')) return true;
  if (net.isIPv4(s)) {
    const parts = s.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  return false;
}

function decodeHtmlEntities(str = '') {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code) || 32));
}

async function fetchPublicUrlReadableContent(rawUrl = '') {
  const cleanUrl = String(rawUrl || '').trim();
  if (!cleanUrl) return null;
  let parsed;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    throw new Error('Invalid URL format. Please paste a full https:// link.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http/https web links are supported.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private/local URLs are not allowed.');
  }
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) throw new Error('Private IP addresses are not allowed.');
  } else {
    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (!resolved.length || resolved.some((r) => isPrivateIpAddress(r.address))) {
      throw new Error('Could not verify safe public host for that URL.');
    }
  }

  const resp = await axios.get(cleanUrl, {
    timeout: 9000,
    maxContentLength: 5 * 1024 * 1024,
    responseType: 'arraybuffer',
    headers: { 'User-Agent': 'AISOLOGY-SIA-Reader/1.0 (+https://aisology.win)' },
  });
  const ctype = String(resp.headers?.['content-type'] || '').toLowerCase();
  const buf = Buffer.from(resp.data || '');

  if (ctype.includes('application/pdf') || parsed.pathname.toLowerCase().endsWith('.pdf')) {
    if (buf.length > 4 * 1024 * 1024) {
      throw new Error('Linked PDF is larger than 4 MB. Please attach a shorter PDF directly.');
    }
    return {
      kind: 'pdf',
      url: cleanUrl,
      title: parsed.pathname.split('/').pop() || 'Linked PDF Document',
      docBase64: buf.toString('base64'),
      docMimeType: 'application/pdf',
    };
  }

  const html = buf.toString('utf8');
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch = html.match(/<meta[^>]+(?:name=["']description["']|property=["']og:description["'])[^>]+content=["']([\s\S]*?)["']/i);
  const title = decodeHtmlEntities((titleMatch?.[1] || host).replace(/\s+/g, ' ').trim()).slice(0, 180);
  const desc = decodeHtmlEntities((descMatch?.[1] || '').replace(/\s+/g, ' ').trim()).slice(0, 400);

  const stripped = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<(?:p|div|li|h[1-6]|tr|br|article|section)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
    .slice(0, 12000);

  return {
    kind: 'webpage',
    url: cleanUrl,
    title,
    description: desc,
    text: stripped,
  };
}

async function getToolboxAiStatus(rawPhone = '') {
  const { clean10 } = normalizePhone(rawPhone || '');
  const isAdmin = isAdminAiCaller(clean10);
  const gem = await getUserGeminiKey(clean10, '', { allowEnvFallback: false });
  const envPool = getEnvGeminiKeyPool();
  const hasMeta = Boolean((process.env.META_MODEL_API_KEY || '').trim());
  const hasBaseten = Boolean((process.env.BASETEN_API_KEY || '').trim());

  let modeLabel = 'Add Gemini API Key in Profile to activate';
  if (isAdmin) {
    modeLabel = `Admin Super AI Active (Meta + Baseten + ${envPool.length} Env Gemini Key${envPool.length === 1 ? '' : 's'})`;
  } else if (gem.isPersonal && gem.key) {
    modeLabel = 'Personal Profile Gemini API Key Active';
  }

  return {
    phone: clean10 || '',
    is_admin: isAdmin,
    has_personal_gemini_key: Boolean(gem.isPersonal && gem.key),
    env_gemini_pool_count: isAdmin ? envPool.length : 0,
    meta_configured: isAdmin && hasMeta,
    baseten_configured: isAdmin && hasBaseten,
    mode_label: modeLabel,
    gemini_key_url: GEMINI_KEY_ACCESS_URL,
  };
}

async function verifyPersonalGeminiKey(rawKey = '') {
  const cleanKey = String(rawKey || '').trim();
  if (!cleanKey || cleanKey.length < 20) {
    return { valid: false, error: 'Please paste a valid Google Gemini API key (starts with AIza...).' };
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`,
      { method: 'GET', signal: AbortSignal.timeout(7000) }
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(data?.models)) {
      return {
        valid: true,
        model_count: data.models.length,
        message: `Verified! Gemini API key is active (${data.models.length} models ready).`,
      };
    }
    return {
      valid: false,
      error: data?.error?.message || `Gemini key check returned HTTP ${res.status}.`,
    };
  } catch (err) {
    return { valid: false, error: err?.message || 'Could not reach Gemini API right now.' };
  }
}

async function askToolboxAssistant({
  phone = '',
  query = '',
  mode = 'doubt',
  url = '',
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  docBase64 = '',
  docMimeType = 'application/pdf',
  geminiApiKey = '',
  language = 'en',
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  const cleanMode = String(mode || 'doubt').toLowerCase();
  const isAdmin = isAdminAiCaller(clean10);

  let fetchedWeb = null;
  if (url && String(url).trim()) {
    fetchedWeb = await fetchPublicUrlReadableContent(String(url).trim());
  }

  const effectiveDocB64 = docBase64 || (fetchedWeb?.kind === 'pdf' ? fetchedWeb.docBase64 : '');
  const effectiveDocMime = docBase64 ? docMimeType : (fetchedWeb?.docMimeType || 'application/pdf');
  const langHint = language === 'ta'
    ? 'Reply in clear, easy Tamil with key English technical terms in brackets.'
    : 'Reply clearly in English (include key Tamil summary points when helpful for students/daily users).';

  let taskInstr = 'Answer the user question accurately and concisely with clear step-by-step points.';
  if (cleanMode === 'summary' || cleanMode === 'link') {
    taskInstr = 'Create a crisp, high-value SUMMARY: 1) Headline takeaway, 2) 5-7 bullet points, 3) Actionable next steps / key facts.';
  } else if (cleanMode === 'detailed') {
    taskInstr = 'Provide a DETAILED EXPLANATION: break down core concepts, formulas/facts, step-by-step reasoning, examples, and key points to remember.';
  }

  let composedPrompt = String(query || '').trim();
  if (fetchedWeb?.kind === 'webpage') {
    composedPrompt =
      `WEB LINK TO ANALYZE:\nTitle: ${fetchedWeb.title}\nURL: ${fetchedWeb.url}\n` +
      (fetchedWeb.description ? `Meta Description: ${fetchedWeb.description}\n` : '') +
      `\nExtracted Article / Page Content:\n${fetchedWeb.text}\n\n` +
      `User Request: ${composedPrompt || 'Summarize and explain the main points cleanly.'}`;
  } else if (fetchedWeb?.kind === 'pdf') {
    composedPrompt = composedPrompt || `Read the attached PDF (${fetchedWeb.title}) and provide a ${cleanMode === 'detailed' ? 'detailed explanation' : 'clear structured summary'}.`;
  } else if (!composedPrompt && (imageBase64 || effectiveDocB64)) {
    composedPrompt = `Analyze this attached ${effectiveDocB64 ? 'PDF document' : 'image'} and provide a ${cleanMode === 'detailed' ? 'detailed step-by-step explanation' : 'clear structured summary & solution'}.`;
  }

  if (!composedPrompt && !imageBase64 && !effectiveDocB64) {
    throw new Error('Please enter a question/doubt, paste a link, or attach a photo/PDF.');
  }

  const systemPrompt =
    `You are SIA (Super Intelligent Agent) — Daily AI ToolBox inside AISOLOGY.\n` +
    `${taskInstr}\n${langHint}`;

  const out = await askAiCascade({
    prompt: composedPrompt,
    systemPrompt,
    phone: clean10,
    isAdmin,
    strictUserGemini: !isAdmin,
    userGeminiKey: geminiApiKey,
    imageBase64,
    imageMimeType,
    docBase64: effectiveDocB64,
    docMimeType: effectiveDocMime,
    prefer: isAdmin ? 'meta' : 'gemini',
    deepReasoning: cleanMode === 'detailed',
  });

  if (clean10 && out.reply && !out.needs_gemini_key) {
    pool
      .query(
        `INSERT INTO public.edu_doubt_threads (user_phone, track_key, subject, question_text, ai_answer, provider, created_at)
         VALUES ($1, 'sia_toolbox', $2, $3, $4, $5, NOW())`,
        [clean10, `SIA · ${cleanMode.toUpperCase()}`, String(query || fetchedWeb?.title || 'Attachment').slice(0, 500), String(out.reply).slice(0, 4000), out.source || out.provider || 'sia']
      )
      .catch(() => {});
  }

  return {
    success: !out.needs_gemini_key,
    mode: cleanMode,
    source: out.source,
    provider: out.provider,
    model: out.model,
    ai_tier: out.ai_tier || (isAdmin ? 'admin_stack' : 'user_profile_gemini'),
    needs_gemini_key: Boolean(out.needs_gemini_key),
    gemini_key_url: GEMINI_KEY_ACCESS_URL,
    gemini_setup_guide: out.needs_gemini_key ? GEMINI_SETUP_GUIDE : undefined,
    fetched_url_meta: fetchedWeb ? { kind: fetchedWeb.kind, url: fetchedWeb.url, title: fetchedWeb.title } : null,
    reply: out.reply,
  };
}

// ─── News of the Day Aggregator (Fast 15-Min In-Memory Cache) ───
let _newsCache = { ts: 0, items: [] };

function parseRssItems(xml = '', category = 'india', feedSource = 'News') {
  const items = [];
  const blocks = String(xml || '').match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const blk of blocks.slice(0, 8)) {
    const title = decodeHtmlEntities(((blk.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) || [])[1] || '').trim());
    const link = decodeHtmlEntities(((blk.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || '').trim());
    const pubDate = ((blk.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1] || '').trim();
    const rawDesc = ((blk.match(/<description[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i) || [])[1] || '');
    const snippet = decodeHtmlEntities(rawDesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 220);
    if (title) {
      items.push({ title, link, published_at: pubDate || new Date().toISOString(), snippet, category, source: feedSource });
    }
  }
  return items;
}

async function getDailyNewsDigest({ category = 'all', refresh = false } = {}) {
  const cleanCat = String(category || 'all').toLowerCase();
  const now = Date.now();

  if (refresh || now - _newsCache.ts > 15 * 60 * 1000 || _newsCache.items.length === 0) {
    const feeds = [
      { category: 'education', source: 'Education & Exams', url: 'https://news.google.com/rss/search?q=NEET+OR+JEE+OR+TNPSC+OR+CBSE+exam+India&hl=en-IN&gl=IN&ceid=IN:en' },
      { category: 'tn', source: 'Tamil Nadu Headlines', url: 'https://news.google.com/rss/search?q=Tamil+Nadu+education+OR+Chennai+government&hl=en-IN&gl=IN&ceid=IN:en' },
      { category: 'india', source: 'India Top News', url: 'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en' },
      { category: 'tech', source: 'Science & AI', url: 'https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRGRqTVhZU0FtVnVHZ0pKVGlnQVAB?hl=en-IN&gl=IN&ceid=IN:en' },
    ];

    const settled = await Promise.allSettled(
      feeds.map(async (f) => {
        const res = await axios.get(f.url, { timeout: 3500, headers: { 'User-Agent': 'AISOLOGY-News/1.0' } });
        return parseRssItems(res.data, f.category, f.source);
      })
    );

    let liveItems = [];
    for (const r of settled) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) liveItems.push(...r.value);
    }

    // Merge with curated DB Current Affairs bullets so offline/restricted sandboxes still get rich daily items
    try {
      const dbCa = await pool.query(
        `SELECT feed_date, scope, category_tag, title_en, title_ta, summary_en, book_ref
         FROM public.edu_current_affairs_feed
         ORDER BY feed_date DESC LIMIT 8`
      );
      for (const row of dbCa.rows || []) {
        liveItems.push({
          title: row.title_en,
          title_ta: row.title_ta || '',
          link: '',
          published_at: String(row.feed_date || todayIstDate()),
          snippet: row.summary_en || row.book_ref || '',
          category: row.scope === 'upsc' || row.scope === 'tnpsc' ? 'education' : 'india',
          source: `AISOLOGY Current Affairs (${row.category_tag || 'GK'})`,
        });
      }
    } catch {}

    if (liveItems.length === 0) {
      liveItems = [
        {
          title: 'Daily Exam & Knowledge Readiness: Review Science, Polity & Economy Takeaways',
          link: '',
          published_at: todayIstDate(),
          snippet: 'Tap "AI News Digest" to generate today’s study & GK summary using your Gemini key or Admin AI cluster.',
          category: 'education',
          source: 'AISOLOGY Daily Digest',
        },
      ];
    }
    _newsCache = { ts: now, items: liveItems };
  }

  const filtered = cleanCat === 'all'
    ? _newsCache.items
    : _newsCache.items.filter((x) => x.category === cleanCat);
  return {
    updated_at: new Date(_newsCache.ts).toISOString(),
    category: cleanCat,
    total: filtered.length,
    articles: filtered.slice(0, 24),
  };
}

// ─── Official & Personal Letter Generator + PDF ───
function buildDeterministicLetterFallback({ category = 'official', letterType = 'application', senderName = 'Citizen', senderAddress = '', recipientName = 'The Concerned Authority', subject = 'Request Application', keyPoints = '', dateStr = '' }) {
  const dt = dateStr || todayIstDate();
  if (category === 'personal') {
    return (
      `Date: ${dt}\n\n` +
      `Dear ${recipientName || 'Friend'},\n\n` +
      `I hope this letter finds you in good health and high spirits.\n\n` +
      `Regarding ${subject || 'our recent update'}: ${keyPoints || 'I wanted to share a warm note and stay connected with you.'}\n\n` +
      `Looking forward to hearing from you soon.\n\n` +
      `Warm regards,\n` +
      `${senderName || 'Yours affectionately'}` +
      (senderAddress ? `\n${senderAddress}` : '')
    );
  }
  return (
    `Date: ${dt}\n\n` +
    `From:\n${senderName || 'Applicant Name'}\n${senderAddress || 'Address / City'}\n\n` +
    `To:\n${recipientName || 'The Principal / Manager / Authority'}\n\n` +
    `Subject: ${subject || `Request regarding ${letterType}`}\n\n` +
    `Respected Sir/Madam,\n\n` +
    `I am writing to respectfully bring to your kind attention the matter regarding ${subject || letterType}. ` +
    `${keyPoints || 'Kindly review this request and grant necessary approval at the earliest convenience.'}\n\n` +
    `Thanking you,\n\n` +
    `Yours faithfully,\n` +
    `${senderName || 'Applicant Signature'}`
  );
}

async function generateAndSaveLetter({
  phone = '',
  category = 'official',
  letterType = 'general',
  senderName = '',
  senderAddress = '',
  recipientName = '',
  subject = '',
  keyPoints = '',
  dateStr = '',
  language = 'en',
  tone = 'formal',
  geminiApiKey = '',
  allowTemplateFallback = false,
} = {}) {
  await ensureSiaToolboxSchema();
  const { clean10 } = normalizePhone(phone || '');
  const isAdmin = isAdminAiCaller(clean10);
  const cleanCat = String(category || 'official').toLowerCase() === 'personal' ? 'personal' : 'official';
  const cleanDate = dateStr || todayIstDate();

  const prompt =
    `Draft a crisp, complete, ready-to-print ${cleanCat.toUpperCase()} LETTER (${letterType}, Tone: ${tone}, Language: ${language === 'ta' ? 'Tamil' : 'English'}).\n` +
    `Date: ${cleanDate}\n` +
    `Sender: ${senderName || 'User'}${senderAddress ? `, ${senderAddress}` : ''}\n` +
    `Recipient: ${recipientName || (cleanCat === 'official' ? 'The Head / Officer Concerned' : 'Dear Friend / Family')}\n` +
    `Subject / Purpose: ${subject || letterType}\n` +
    `Key Details from User: ${keyPoints || 'Write complete professional details appropriate for this letter type.'}\n\n` +
    `Return ONLY the formatted letter text cleanly without markdown asterisks or preamble.`;

  const aiOut = await askAiCascade({
    prompt,
    systemPrompt: 'You are an expert Official & Personal Letter drafting assistant for India / Tamil Nadu.',
    phone: clean10,
    isAdmin,
    strictUserGemini: !isAdmin && !allowTemplateFallback,
    userGeminiKey: geminiApiKey,
    prefer: isAdmin ? 'meta' : 'gemini',
  });

  if (aiOut.needs_gemini_key && !allowTemplateFallback) {
    return {
      success: false,
      needs_gemini_key: true,
      gemini_key_url: GEMINI_KEY_ACCESS_URL,
      gemini_setup_guide: GEMINI_SETUP_GUIDE,
      reply: aiOut.reply,
    };
  }

  const finalBody = (aiOut.reply && !aiOut.needs_gemini_key && aiOut.provider !== 'fallback')
    ? aiOut.reply
    : buildDeterministicLetterFallback({ category: cleanCat, letterType, senderName, senderAddress, recipientName, subject, keyPoints, dateStr: cleanDate });

  const cleanSubj = String(subject || `${cleanCat === 'personal' ? 'Personal' : 'Official'} Letter - ${letterType}`).slice(0, 240);
  const ins = await pool.query(
    `INSERT INTO public.sia_letters (
       user_phone, category, letter_type, language, subject, recipient, sender_name, sender_address, body_text, meta_json, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, NOW(), NOW())
     RETURNING *`,
    [
      clean10 || 'guest',
      cleanCat,
      String(letterType || 'general').slice(0, 48),
      String(language || 'en').slice(0, 16),
      cleanSubj,
      String(recipientName || '').slice(0, 200),
      String(senderName || '').slice(0, 160),
      String(senderAddress || '').slice(0, 400),
      finalBody,
      JSON.stringify({ tone, source: aiOut.source || 'template', dateStr: cleanDate }),
    ]
  );

  const row = ins.rows[0];
  return {
    success: true,
    letter: row,
    source: aiOut.source || 'template',
    pdf_url: `/api/sia/toolbox/letters/${row.id}/pdf`,
  };
}

async function updateLetter(letterId, { subject, body_text, sender_name, recipient } = {}) {
  await ensureSiaToolboxSchema();
  const r = await pool.query(
    `UPDATE public.sia_letters
     SET subject = COALESCE(NULLIF($2, ''), subject),
         body_text = COALESCE($3, body_text),
         sender_name = COALESCE($4, sender_name),
         recipient = COALESCE($5, recipient),
         updated_at = NOW()
     WHERE id::text = $1
     RETURNING *`,
    [String(letterId), subject || '', body_text, sender_name, recipient]
  );
  return r.rows[0] || null;
}

async function getLetterPdf(letterId) {
  await ensureSiaToolboxSchema();
  const r = await pool.query(`SELECT * FROM public.sia_letters WHERE id::text = $1 LIMIT 1`, [String(letterId)]);
  const row = r.rows[0];
  if (!row) return null;
  const pdf = buildLetterPdfBuffer({
    category: row.category,
    subject: row.subject,
    senderName: row.sender_name,
    senderAddress: row.sender_address,
    recipientName: row.recipient,
    dateStr: row.meta_json?.dateStr || String(row.created_at || '').slice(0, 10),
    bodyText: row.body_text,
  });
  return { row, pdf };
}

async function listUserLetters(phone, limit = 15) {
  await ensureSiaToolboxSchema();
  const { clean10 } = normalizePhone(phone || '');
  const r = await pool.query(
    `SELECT id, category, letter_type, language, subject, recipient, sender_name, body_text, created_at, updated_at
     FROM public.sia_letters
     WHERE user_phone = $1
     ORDER BY created_at DESC LIMIT $2`,
    [clean10 || 'guest', Math.max(1, Math.min(40, Number(limit) || 15))]
  );
  return r.rows || [];
}

// ─── Milk & Flower Vendor + Real-Time Customer Ledger Engine ───
async function pushLiveCommodityEvent({ vendorPhone, partyPhone, commodityType, action, entry }) {
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  const { clean10: pPhone } = normalizePhone(partyPhone || '');
  const channels = [];
  if (vPhone) channels.push(`vendor:${vPhone}`, `ledger:${vPhone}`);
  if (pPhone) channels.push(`ledger:${pPhone}`, `user:${pPhone}`);
  if (channels.length > 0) {
    publishEvent(channels, 'commodity_sync', {
      action,
      commodity_type: commodityType,
      vendor_phone: vPhone,
      party_phone: pPhone,
      entry,
    });
  }
}

async function sendTelegramSyncAlertIfLinked({ partyPhone, vendorName, commodityType, entryDate, session, quantity, unitLabel, ratePerUnit, amount }) {
  const { clean10: pPhone } = normalizePhone(partyPhone || '');
  if (!pPhone || !process.env.TELEGRAM_BOT_TOKEN) return false;
  try {
    const profRes = await pool
      .query(
        `SELECT telegram_chat_id FROM public.profiles
         WHERE (phone LIKE $1 OR whatsapp LIKE $1) AND telegram_chat_id IS NOT NULL AND telegram_chat_id <> ''
         LIMIT 1`,
        [`%${pPhone}%`]
      )
      .catch(() => ({ rows: [] }));
    const chatId = profRes.rows[0]?.telegram_chat_id;
    if (!chatId) return false;
    const { sendTelegramMessage } = require('./telegramBotService');
    const icon = commodityType === 'flower' ? '🌸' : '🥛';
    const rateLine = ratePerUnit != null && Number(ratePerUnit) > 0
      ? `Rate: ₹${Number(ratePerUnit).toFixed(2)}/${unitLabel} · Amount: <b>₹${Number(amount).toFixed(2)}</b>`
      : `Rate: <i>Pending vendor rate update</i>`;
    await sendTelegramMessage(
      chatId,
      `${icon} <b>AISOLOGY ${commodityType === 'flower' ? 'Flower' : 'Milk'} Live Entry</b>\n` +
      `From: <b>${String(vendorName || 'Vendor').replace(/[<>&]/g, '')}</b>\n` +
      `📅 ${entryDate} (${session}) · Qty: <b>${Number(quantity).toFixed(2)} ${unitLabel}</b>\n` +
      `${rateLine}`,
      { parse_mode: 'HTML' }
    ).catch(() => null);
    return true;
  } catch {
    return false;
  }
}

async function upsertCommodityParty({
  id = null,
  vendorPhone = '',
  commodityType = 'milk',
  vendorRole = 'collector',
  partyName = '',
  partyPhone = '',
  unitLabel = '',
  defaultRate = null,
  defaultSession = 'morning',
  notes = '',
} = {}) {
  await ensureSiaToolboxSchema();
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  if (!vPhone) throw new Error('Valid 10-digit vendor phone required');
  const cleanName = String(partyName || '').trim();
  if (!cleanName) throw new Error('Party / customer / supplier name required');

  const cType = normCommodity(commodityType);
  const vRole = String(vendorRole || '').toLowerCase() === 'seller' ? 'seller' : 'collector';
  const { clean10: pPhone } = normalizePhone(partyPhone || '');
  const uLabel = String(unitLabel || (cType === 'flower' ? 'Kg' : 'Litre')).trim().slice(0, 24);
  const dRate = defaultRate !== undefined && defaultRate !== null && defaultRate !== '' && Number(defaultRate) > 0
    ? Number(defaultRate)
    : null;
  const dSess = normSession(defaultSession);

  if (id) {
    const upd = await pool.query(
      `UPDATE public.sia_commodity_parties
       SET party_name = $3, party_phone = $4, vendor_role = $5, unit_label = $6,
           default_rate = $7, default_session = $8, notes = $9, updated_at = NOW()
       WHERE id::text = $1 AND vendor_phone = $2
       RETURNING *`,
      [String(id), vPhone, cleanName.slice(0, 120), pPhone || '', vRole, uLabel, dRate, dSess, String(notes || '').slice(0, 240)]
    );
    if (upd.rows[0]) return upd.rows[0];
  }

  const ins = await pool.query(
    `INSERT INTO public.sia_commodity_parties (
       vendor_phone, commodity_type, vendor_role, party_name, party_phone, unit_label, default_rate, default_session, notes, is_active, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, NOW(), NOW())
     RETURNING *`,
    [vPhone, cType, vRole, cleanName.slice(0, 120), pPhone || '', uLabel, dRate, dSess, String(notes || '').slice(0, 240)]
  );
  return ins.rows[0];
}

async function deleteCommodityParty(vendorPhone, partyId) {
  await ensureSiaToolboxSchema();
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  await pool.query(
    `UPDATE public.sia_commodity_parties SET is_active = FALSE, updated_at = NOW()
     WHERE id::text = $1 AND vendor_phone = $2`,
    [String(partyId), vPhone]
  );
  return { deleted: true, id: partyId };
}

async function resolveApplicableRate({ vendorPhone, commodityType, entryDate, session, explicitRate, partyDefaultRate }) {
  if (explicitRate !== undefined && explicitRate !== null && explicitRate !== '' && Number(explicitRate) > 0) {
    return { rate: Number(explicitRate), locked: true };
  }
  const rateRes = await pool
    .query(
      `SELECT rate_per_unit, session FROM public.sia_commodity_daily_rates
       WHERE vendor_phone = $1 AND commodity_type = $2 AND entry_date = $3::date
         AND session IN ($4, 'all')
       ORDER BY CASE WHEN session = $4 THEN 0 ELSE 1 END LIMIT 1`,
      [vendorPhone, commodityType, entryDate, session]
    )
    .catch(() => ({ rows: [] }));
  if (rateRes.rows[0]?.rate_per_unit != null && Number(rateRes.rows[0].rate_per_unit) > 0) {
    return { rate: Number(rateRes.rows[0].rate_per_unit), locked: false };
  }
  if (partyDefaultRate != null && Number(partyDefaultRate) > 0) {
    return { rate: Number(partyDefaultRate), locked: false };
  }
  return { rate: null, locked: false };
}

async function recordCommodityEntry({
  vendorPhone = '',
  partyId = null,
  partyName = '',
  partyPhone = '',
  commodityType = 'milk',
  vendorRole = '',
  entryDate = '',
  session = 'morning',
  quantity = 0,
  unitLabel = '',
  ratePerUnit = null,
  qualityNote = '',
  source = 'vendor_live',
} = {}) {
  await ensureSiaToolboxSchema();
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  if (!vPhone) throw new Error('Valid 10-digit vendor/user phone required');
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('Quantity must be greater than 0');

  const cType = normCommodity(commodityType);
  const cDate = cleanDateStr(entryDate);
  const cSess = normSession(session);
  const cleanSrc = source === 'self' ? 'self' : 'vendor_live';

  let partyRow = null;
  if (partyId) {
    const pRes = await pool
      .query(`SELECT * FROM public.sia_commodity_parties WHERE id::text = $1 AND vendor_phone = $2 LIMIT 1`, [String(partyId), vPhone])
      .catch(() => ({ rows: [] }));
    partyRow = pRes.rows[0] || null;
  }
  if (!partyRow && partyName) {
    partyRow = await upsertCommodityParty({
      vendorPhone: vPhone,
      commodityType: cType,
      vendorRole: vendorRole || 'collector',
      partyName,
      partyPhone,
      unitLabel,
    });
  }
  if (!partyRow && cleanSrc === 'self') {
    partyRow = await upsertCommodityParty({
      vendorPhone: vPhone,
      commodityType: cType,
      vendorRole: 'seller',
      partyName: partyName || `My ${cType === 'flower' ? 'Flower' : 'Milk'} Vendor`,
      partyPhone: partyPhone || '',
      unitLabel: unitLabel || (cType === 'flower' ? 'Kg' : 'Litre'),
    });
  }
  if (!partyRow) throw new Error('Please select or add a party first');

  const finalPartyPhone = partyRow.party_phone || normalizePhone(partyPhone || '').clean10 || '';
  const finalUnit = unitLabel || partyRow.unit_label || (cType === 'flower' ? 'Kg' : 'Litre');
  const finalRole = vendorRole || partyRow.vendor_role || 'collector';
  const { rate, locked } = await resolveApplicableRate({
    vendorPhone: vPhone,
    commodityType: cType,
    entryDate: cDate,
    session: cSess,
    explicitRate: ratePerUnit,
    partyDefaultRate: partyRow.default_rate,
  });
  const amount = rate != null && rate > 0 ? Number((qty * rate).toFixed(2)) : 0;

  const ins = await pool.query(
    `INSERT INTO public.sia_commodity_entries (
       vendor_phone, party_id, party_phone, commodity_type, vendor_role, entry_date, session,
       quantity, unit_label, rate_per_unit, amount, quality_note, source, is_rate_locked, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
     RETURNING *`,
    [
      vPhone,
      Number(partyRow.id),
      finalPartyPhone,
      cType,
      finalRole,
      cDate,
      cSess,
      qty,
      finalUnit,
      rate,
      amount,
      String(qualityNote || '').slice(0, 160),
      cleanSrc,
      Boolean(locked),
    ]
  );

  const entry = {
    ...ins.rows[0],
    party_name: partyRow.party_name,
  };

  if (cleanSrc === 'vendor_live') {
    let vendorName = vPhone;
    try {
      const vProf = await pool
        .query(`SELECT full_name FROM public.profiles WHERE phone LIKE $1 LIMIT 1`, [`%${vPhone}%`])
        .catch(() => ({ rows: [] }));
      if (vProf.rows[0]?.full_name) vendorName = vProf.rows[0].full_name;
    } catch {}
    await pushLiveCommodityEvent({
      vendorPhone: vPhone,
      partyPhone: finalPartyPhone,
      commodityType: cType,
      action: 'entry_added',
      entry: { ...entry, vendor_name: vendorName },
    });
    if (finalPartyPhone && finalPartyPhone !== vPhone) {
      sendTelegramSyncAlertIfLinked({
        partyPhone: finalPartyPhone,
        vendorName,
        commodityType: cType,
        entryDate: cDate,
        session: cSess,
        quantity: qty,
        unitLabel: finalUnit,
        ratePerUnit: rate,
        amount,
      }).catch(() => {});
    }
  }

  return entry;
}

async function recordBatchCommodityEntries({ vendorPhone, commodityType = 'milk', entryDate = '', session = 'morning', items = [] } = {}) {
  const results = [];
  for (const it of Array.isArray(items) ? items : []) {
    if (!Number(it?.quantity || 0)) continue;
    const saved = await recordCommodityEntry({
      vendorPhone,
      partyId: it.partyId || it.party_id,
      partyName: it.partyName || it.party_name,
      partyPhone: it.partyPhone || it.party_phone,
      commodityType,
      entryDate,
      session,
      quantity: it.quantity,
      unitLabel: it.unitLabel || it.unit_label,
      ratePerUnit: it.ratePerUnit ?? it.rate_per_unit ?? null,
      qualityNote: it.qualityNote || it.quality_note || '',
    });
    results.push(saved);
  }
  return { count: results.length, entries: results };
}

async function deleteCommodityEntry(vendorPhone, entryId) {
  await ensureSiaToolboxSchema();
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  await pool.query(
    `DELETE FROM public.sia_commodity_entries WHERE id::text = $1 AND vendor_phone = $2`,
    [String(entryId), vPhone]
  );
  return { deleted: true, id: entryId };
}

function enumerateDateRange(fromStr, toStr, maxDays = 62) {
  const start = new Date(`${fromStr}T00:00:00Z`);
  const end = new Date(`${toStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [fromStr];
  const dates = [];
  for (let d = new Date(start); d <= end && dates.length < maxDays; d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates.length ? dates : [fromStr];
}

async function setDailyRateAndRecalculate({
  vendorPhone = '',
  commodityType = 'milk',
  entryDate = '',
  dateFrom = '',
  dateTo = '',
  session = 'all',
  ratePerUnit = 0,
  notes = '',
} = {}) {
  await ensureSiaToolboxSchema();
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  if (!vPhone) throw new Error('Valid 10-digit vendor phone required');
  const rate = Number(ratePerUnit);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('Rate per unit must be greater than 0');

  const cType = normCommodity(commodityType);
  const cSess = normSession(session);
  const dFrom = cleanDateStr(dateFrom || entryDate);
  const dTo = cleanDateStr(dateTo || dFrom, dFrom);
  const dates = enumerateDateRange(dFrom, dTo);

  for (const dt of dates) {
    await pool.query(
      `INSERT INTO public.sia_commodity_daily_rates (vendor_phone, commodity_type, entry_date, session, rate_per_unit, notes, updated_at)
       VALUES ($1, $2, $3::date, $4, $5, $6, NOW())
       ON CONFLICT (vendor_phone, commodity_type, entry_date, session) DO UPDATE SET
         rate_per_unit = EXCLUDED.rate_per_unit,
         notes = COALESCE(NULLIF(EXCLUDED.notes, ''), sia_commodity_daily_rates.notes),
         updated_at = NOW()`,
      [vPhone, cType, dt, cSess, rate, String(notes || '').slice(0, 200)]
    );
  }

  const updRes = await pool.query(
    `UPDATE public.sia_commodity_entries
     SET rate_per_unit = $3,
         amount = ROUND((quantity * $3)::numeric, 2),
         updated_at = NOW()
     WHERE vendor_phone = $1
       AND commodity_type = $2
       AND entry_date >= $4::date
       AND entry_date <= $5::date
       AND ($6 = 'all' OR session = $6)
       AND COALESCE(is_rate_locked, FALSE) = FALSE
     RETURNING id, party_id, party_phone, entry_date, session, quantity, rate_per_unit, amount`,
    [vPhone, cType, rate, dFrom, dTo, cSess]
  );

  const affectedPhones = Array.from(new Set((updRes.rows || []).map((r) => r.party_phone).filter(Boolean)));
  for (const pPhone of affectedPhones) {
    await pushLiveCommodityEvent({
      vendorPhone: vPhone,
      partyPhone: pPhone,
      commodityType: cType,
      action: 'rate_updated',
      entry: { date_from: dFrom, date_to: dTo, session: cSess, rate_per_unit: rate },
    });
  }

  return {
    success: true,
    commodity_type: cType,
    date_from: dFrom,
    date_to: dTo,
    session: cSess,
    rate_per_unit: rate,
    dates_configured: dates.length,
    recalculated_entries: (updRes.rows || []).length,
    affected_customers: affectedPhones.length,
  };
}

async function addCommodityPayment({ vendorPhone = '', partyId, commodityType = 'milk', paymentDate = '', amount = 0, mode = 'cash', note = '' } = {}) {
  await ensureSiaToolboxSchema();
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  const amt = Number(amount);
  if (!vPhone || !partyId || !Number.isFinite(amt) || amt <= 0) {
    throw new Error('vendorPhone, partyId, and positive amount are required');
  }
  const pRes = await pool
    .query(`SELECT party_phone FROM public.sia_commodity_parties WHERE id::text = $1 AND vendor_phone = $2 LIMIT 1`, [String(partyId), vPhone])
    .catch(() => ({ rows: [] }));
  const pPhone = pRes.rows[0]?.party_phone || '';
  const ins = await pool.query(
    `INSERT INTO public.sia_commodity_payments (vendor_phone, party_id, party_phone, commodity_type, payment_date, amount, mode, note, created_at)
     VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, NOW()) RETURNING *`,
    [vPhone, Number(partyId), pPhone, normCommodity(commodityType), cleanDateStr(paymentDate), amt, String(mode || 'cash').slice(0, 24), String(note || '').slice(0, 200)]
  );
  if (pPhone) {
    await pushLiveCommodityEvent({
      vendorPhone: vPhone,
      partyPhone: pPhone,
      commodityType: normCommodity(commodityType),
      action: 'payment_recorded',
      entry: ins.rows[0],
    });
  }
  return ins.rows[0];
}

async function listVendorWorkspace({ vendorPhone = '', commodityType = 'milk', from = '', to = '' } = {}) {
  await ensureSiaToolboxSchema();
  const { clean10: vPhone } = normalizePhone(vendorPhone || '');
  if (!vPhone) return { parties: [], entries: [], daily_rates: [], summary: {} };

  const cType = normCommodity(commodityType);
  const dTo = cleanDateStr(to);
  const dFrom = from ? cleanDateStr(from) : `${dTo.slice(0, 7)}-01`;

  const [partiesRes, entriesRes, ratesRes, paysRes] = await Promise.all([
    pool.query(
      `SELECT * FROM public.sia_commodity_parties
       WHERE vendor_phone = $1 AND commodity_type = $2 AND is_active = TRUE
       ORDER BY party_name ASC`,
      [vPhone, cType]
    ),
    pool.query(
      `SELECT e.*, p.party_name
       FROM public.sia_commodity_entries e
       LEFT JOIN public.sia_commodity_parties p ON p.id = e.party_id
       WHERE e.vendor_phone = $1 AND e.commodity_type = $2
         AND e.entry_date >= $3::date AND e.entry_date <= $4::date
       ORDER BY e.entry_date DESC, e.id DESC
       LIMIT 400`,
      [vPhone, cType, dFrom, dTo]
    ),
    pool.query(
      `SELECT * FROM public.sia_commodity_daily_rates
       WHERE vendor_phone = $1 AND commodity_type = $2
         AND entry_date >= $3::date AND entry_date <= $4::date
       ORDER BY entry_date DESC`,
      [vPhone, cType, dFrom, dTo]
    ),
    pool.query(
      `SELECT * FROM public.sia_commodity_payments
       WHERE vendor_phone = $1 AND commodity_type = $2
         AND payment_date >= $3::date AND payment_date <= $4::date
       ORDER BY payment_date DESC`,
      [vPhone, cType, dFrom, dTo]
    ),
  ]);

  const parties = (partiesRes.rows || []).map((p) => {
    const pEntries = (entriesRes.rows || []).filter((e) => Number(e.party_id) === Number(p.id));
    const pPays = (paysRes.rows || []).filter((pay) => Number(pay.party_id) === Number(p.id));
    const totalQty = pEntries.reduce((acc, e) => acc + Number(e.quantity || 0), 0);
    const grossAmt = pEntries.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const paidAmt = pPays.reduce((acc, pay) => acc + Number(pay.amount || 0), 0);
    const pendingRateCnt = pEntries.filter((e) => e.rate_per_unit == null || Number(e.rate_per_unit) <= 0).length;
    return {
      ...p,
      entry_count: pEntries.length,
      pending_rate_count: pendingRateCnt,
      total_quantity: Number(totalQty.toFixed(2)),
      gross_amount: Number(grossAmt.toFixed(2)),
      paid_amount: Number(paidAmt.toFixed(2)),
      balance_amount: Number((grossAmt - paidAmt).toFixed(2)),
    };
  });

  const totQty = parties.reduce((a, b) => a + b.total_quantity, 0);
  const totGross = parties.reduce((a, b) => a + b.gross_amount, 0);
  const totPaid = parties.reduce((a, b) => a + b.paid_amount, 0);

  return {
    commodity_type: cType,
    period_from: dFrom,
    period_to: dTo,
    parties,
    entries: entriesRes.rows || [],
    daily_rates: ratesRes.rows || [],
    summary: {
      party_count: parties.length,
      total_quantity: Number(totQty.toFixed(2)),
      gross_amount: Number(totGross.toFixed(2)),
      paid_amount: Number(totPaid.toFixed(2)),
      balance_amount: Number((totGross - totPaid).toFixed(2)),
    },
  };
}

async function getPartyStatement({ partyId, from = '', to = '' } = {}) {
  await ensureSiaToolboxSchema();
  const pRes = await pool.query(`SELECT * FROM public.sia_commodity_parties WHERE id::text = $1 LIMIT 1`, [String(partyId)]);
  const party = pRes.rows[0];
  if (!party) throw new Error('Party / bill account not found');

  const dTo = cleanDateStr(to);
  const dFrom = from ? cleanDateStr(from) : `${dTo.slice(0, 7)}-01`;
  const [entriesRes, paysRes, vProf] = await Promise.all([
    pool.query(
      `SELECT * FROM public.sia_commodity_entries
       WHERE party_id = $1 AND entry_date >= $2::date AND entry_date <= $3::date
       ORDER BY entry_date ASC, session ASC, id ASC`,
      [Number(party.id), dFrom, dTo]
    ),
    pool.query(
      `SELECT * FROM public.sia_commodity_payments
       WHERE party_id = $1 AND payment_date >= $2::date AND payment_date <= $3::date
       ORDER BY payment_date ASC`,
      [Number(party.id), dFrom, dTo]
    ),
    pool.query(`SELECT full_name FROM public.profiles WHERE phone LIKE $1 LIMIT 1`, [`%${party.vendor_phone}%`]).catch(() => ({ rows: [] })),
  ]);

  const entries = entriesRes.rows || [];
  const payments = paysRes.rows || [];
  const totalQuantity = Number(entries.reduce((a, e) => a + Number(e.quantity || 0), 0).toFixed(2));
  const grossAmount = Number(entries.reduce((a, e) => a + Number(e.amount || 0), 0).toFixed(2));
  const paidAmount = Number(payments.reduce((a, p) => a + Number(p.amount || 0), 0).toFixed(2));
  const balanceAmount = Number((grossAmount - paidAmount).toFixed(2));
  const avgRate = totalQuantity > 0 ? Number((grossAmount / totalQuantity).toFixed(2)) : 0;
  const vendorName = vProf.rows[0]?.full_name || 'AISOLOGY Vendor';

  const unit = party.unit_label || (party.commodity_type === 'flower' ? 'Kg' : 'Litre');
  const waText =
    `🧾 *AISOLOGY ${party.commodity_type === 'flower' ? 'Flower' : 'Milk'} Statement*\n` +
    `👤 *${party.party_name}* (${dFrom} to ${dTo})\n` +
    `• Total Qty: *${totalQuantity} ${unit}* (${entries.length} entries)\n` +
    `• Avg Rate: ₹${avgRate}/${unit}\n` +
    `• Total Bill: *₹${grossAmount.toFixed(2)}*\n` +
    `• Paid: ₹${paidAmount.toFixed(2)} | *Balance: ₹${balanceAmount.toFixed(2)}*\n` +
    `📄 PDF Bill: https://api.aisology.win/api/sia/toolbox/ledger/bill/${party.id}/pdf?from=${dFrom}&to=${dTo}`;

  const pdfBuffer = buildCommodityBillPdfBuffer({
    commodityType: party.commodity_type,
    vendorName,
    vendorPhone: party.vendor_phone,
    partyName: party.party_name,
    partyPhone: party.party_phone,
    vendorRole: party.vendor_role,
    unitLabel: unit,
    periodFrom: dFrom,
    periodTo: dTo,
    entries,
    payments,
    totalQuantity,
    avgRate,
    grossAmount,
    paidAmount,
    balanceAmount,
  });

  return {
    party,
    vendor_name: vendorName,
    period_from: dFrom,
    period_to: dTo,
    entries,
    payments,
    totals: {
      entry_count: entries.length,
      total_quantity: totalQuantity,
      avg_rate: avgRate,
      gross_amount: grossAmount,
      paid_amount: paidAmount,
      balance_amount: balanceAmount,
    },
    whatsapp_share_text: waText,
    pdf_url: `/api/sia/toolbox/ledger/bill/${party.id}/pdf?from=${dFrom}&to=${dTo}`,
    pdfBuffer,
  };
}

async function getCustomerLiveAccount({ customerPhone = '', commodityType = 'milk', from = '', to = '' } = {}) {
  await ensureSiaToolboxSchema();
  const { clean10 } = normalizePhone(customerPhone || '');
  if (!clean10) return { entries: [], summary: {} };

  const cType = normCommodity(commodityType);
  const dTo = cleanDateStr(to);
  const dFrom = from ? cleanDateStr(from) : `${dTo.slice(0, 7)}-01`;

  const [entriesRes, paysRes] = await Promise.all([
    pool.query(
      `SELECT e.*, p.party_name, pr.full_name AS vendor_name
       FROM public.sia_commodity_entries e
       LEFT JOIN public.sia_commodity_parties p ON p.id = e.party_id
       LEFT JOIN public.profiles pr ON RIGHT(REGEXP_REPLACE(COALESCE(pr.phone, pr.whatsapp, ''), '\\D', '', 'g'), 10) = e.vendor_phone
       WHERE e.commodity_type = $2
         AND e.entry_date >= $3::date AND e.entry_date <= $4::date
         AND (e.party_phone = $1 OR (e.vendor_phone = $1 AND e.source = 'self'))
       ORDER BY e.entry_date DESC, e.id DESC
       LIMIT 300`,
      [clean10, cType, dFrom, dTo]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric AS paid_total
       FROM public.sia_commodity_payments
       WHERE commodity_type = $2 AND payment_date >= $3::date AND payment_date <= $4::date
         AND (party_phone = $1 OR vendor_phone = $1)`,
      [clean10, cType, dFrom, dTo]
    ).catch(() => ({ rows: [{ paid_total: 0 }] })),
  ]);

  const entries = entriesRes.rows || [];
  const totalQty = entries.reduce((a, e) => a + Number(e.quantity || 0), 0);
  const grossAmt = entries.reduce((a, e) => a + Number(e.amount || 0), 0);
  const paidAmt = Number(paysRes.rows[0]?.paid_total || 0);
  const vendorSyncedCount = entries.filter((e) => e.source === 'vendor_live').length;

  return {
    phone: clean10,
    commodity_type: cType,
    period_from: dFrom,
    period_to: dTo,
    entries,
    summary: {
      entry_count: entries.length,
      vendor_synced_count: vendorSyncedCount,
      total_quantity: Number(totalQty.toFixed(2)),
      gross_amount: Number(grossAmt.toFixed(2)),
      paid_amount: Number(paidAmt.toFixed(2)),
      balance_amount: Number((grossAmt - paidAmt).toFixed(2)),
      pending_rate_entries: entries.filter((e) => e.rate_per_unit == null || Number(e.rate_per_unit) <= 0).length,
    },
  };
}

module.exports = {
  ensureSiaToolboxSchema,
  getToolboxAiStatus,
  verifyPersonalGeminiKey,
  fetchPublicUrlReadableContent,
  askToolboxAssistant,
  getDailyNewsDigest,
  generateAndSaveLetter,
  updateLetter,
  getLetterPdf,
  listUserLetters,
  upsertCommodityParty,
  deleteCommodityParty,
  recordCommodityEntry,
  recordBatchCommodityEntries,
  deleteCommodityEntry,
  setDailyRateAndRecalculate,
  addCommodityPayment,
  listVendorWorkspace,
  getPartyStatement,
  getCustomerLiveAccount,
};
