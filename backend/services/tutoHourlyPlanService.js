const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { generateUniqueTenClassesForDay } = require('../curriculum365');
const { callGemini, getUserGeminiKey, askAiCascade } = require('./aiRouter');

let _hourlySchemaEnsured = false;

async function ensureHourlyPlanSchema() {
  if (_hourlySchemaEnsured) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.tuto_course_day_plans (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        course_id VARCHAR(64) NOT NULL,
        course_title VARCHAR(128) NOT NULL DEFAULT 'TutO Course',
        day_number INTEGER NOT NULL,
        week_number INTEGER NOT NULL DEFAULT 1,
        day_of_week VARCHAR(16) NOT NULL DEFAULT 'Monday',
        is_monday_holiday BOOLEAN NOT NULL DEFAULT false,
        subject VARCHAR(64) NOT NULL DEFAULT 'Core',
        subject_code VARCHAR(16) NOT NULL DEFAULT 'COR',
        chapter_title VARCHAR(128) NOT NULL DEFAULT 'Unit 1',
        topic_title VARCHAR(128) NOT NULL DEFAULT 'Daily Study Plan',
        topic_tamil_title VARCHAR(128),
        concept_code VARCHAR(32) NOT NULL DEFAULT 'C-1',
        estimated_minutes INTEGER NOT NULL DEFAULT 480,
        xp_reward INTEGER NOT NULL DEFAULT 160,
        videos JSONB NOT NULL DEFAULT '[]'::jsonb,
        notes JSONB NOT NULL DEFAULT '[]'::jsonb,
        daily_test JSONB NOT NULL DEFAULT '{}'::jsonb,
        yoga_task JSONB NOT NULL DEFAULT '{}'::jsonb,
        classes JSONB NOT NULL DEFAULT '[]'::jsonb,
        hourly_slots JSONB NOT NULL DEFAULT '[]'::jsonb,
        school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
        updated_by VARCHAR(64),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        admin_released BOOLEAN NOT NULL DEFAULT true,
        release_date DATE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(course_id, day_number)
      )
    `);
    await pool.query(`
      ALTER TABLE IF EXISTS public.tuto_course_day_plans
        ADD COLUMN IF NOT EXISTS hourly_slots JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS classes JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
        ADD COLUMN IF NOT EXISTS updated_by VARCHAR(64),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    `);
    _hourlySchemaEnsured = true;
  } catch {
    // Allow mock DB runs without DDL support
  }
}

function normalizeAdminBoard(board = 'ALL') {
  const s = String(board || 'ALL').trim().toUpperCase();
  if (!s || s === 'ALL' || s === 'ANY' || s === 'DEFAULT') return 'ALL';
  if (s.includes('CBSE') || s.includes('NCERT')) return 'CBSE';
  if (s.includes('INTL') || s.includes('ICSE') || s.includes('IB')) return 'INTL';
  if (s.includes('TNSB') || s.includes('STATE') || s.includes('SAMACHEER')) return 'TNSB';
  return 'ALL';
}

function resolvePlanStorageKeys({ trackInput = 'class_10', courseId = '', board = 'ALL' } = {}) {
  const { resolveExamTrack } = require('./waExamCoachingService');
  const normBoard = normalizeAdminBoard(board);
  const rawInput = String(trackInput || courseId || 'class_10').trim();
  const track = resolveExamTrack(rawInput, normBoard === 'ALL' ? '' : normBoard);
  const baseCourseId = track.course_id || track.resolved_course_id || 'school-std-10';
  const writeKey = normBoard === 'ALL' ? baseCourseId : `${baseCourseId}::${normBoard}`;

  const lookupKeys = [];
  if (normBoard !== 'ALL') lookupKeys.push(`${baseCourseId}::${normBoard}`);
  if (track.school_board) lookupKeys.push(`${baseCourseId}::${track.school_board}`);
  lookupKeys.push(baseCourseId);
  if (track.resolved_course_id) lookupKeys.push(track.resolved_course_id);
  if (Array.isArray(track.day_candidates)) lookupKeys.push(...track.day_candidates);
  if (rawInput) lookupKeys.push(rawInput);

  return {
    track,
    normBoard,
    baseCourseId,
    writeKey,
    lookupKeys: Array.from(new Set(lookupKeys.filter(Boolean))),
  };
}

/**
 * Resolves the mapped Gemini API key across explicit input, logged-in profile,
 * mapped Admin profile rows in PostgreSQL, or server env GEMINI_API_KEY.
 */
async function resolveAdminGeminiKey({ phone = '', explicitKey = '' } = {}) {
  if (explicitKey && String(explicitKey).trim()) {
    return { key: String(explicitKey).trim(), source: 'explicit' };
  }
  const { clean10 } = normalizePhone(phone || '');
  if (clean10) {
    const userRes = await getUserGeminiKey(clean10);
    if (userRes?.isPersonal && userRes?.key) {
      return { key: userRes.key, source: 'user_profile' };
    }
  }
  try {
    const adminRow = await pool.query(
      `SELECT gemini_api_key FROM public.profiles
       WHERE (role = 'admin' OR active_hub = 'admin')
         AND gemini_api_key IS NOT NULL AND gemini_api_key != ''
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`
    );
    if (adminRow.rows[0]?.gemini_api_key) {
      return { key: String(adminRow.rows[0].gemini_api_key).trim(), source: 'admin_profile' };
    }
  } catch {}
  try {
    const tutoRow = await pool.query(
      `SELECT gemini_api_key FROM public.tuto_student_profiles
       WHERE gemini_api_key IS NOT NULL AND gemini_api_key != ''
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`
    );
    if (tutoRow.rows[0]?.gemini_api_key) {
      return { key: String(tutoRow.rows[0].gemini_api_key).trim(), source: 'tuto_profile' };
    }
  } catch {}
  const { getEnvGeminiKeyPool } = require('./aiRouter');
  const poolKeys = getEnvGeminiKeyPool();
  if (poolKeys.length > 0) return { key: poolKeys[0], source: 'env', keyPool: poolKeys };
  return { key: '', source: 'none', keyPool: [] };
}

function sanitizeUrl(url = '') {
  const s = String(url || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(?:www\.)?(?:youtube\.com|youtu\.be)\//i.test(s)) return `https://${s}`;
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return `https://www.youtube.com/watch?v=${s}`;
  return s;
}

function buildBaselineEightHours({ track, baseCourseId, dayNumber, ambitionId = 'jr-ias' }) {
  const { getHourlySlotsForTrack } = require('./waExamCoachingService');
  const slotsMeta = getHourlySlotsForTrack(track?.key || baseCourseId);
  const gen = generateUniqueTenClassesForDay(baseCourseId, ambitionId, dayNumber);
  const rawClasses = Array.isArray(gen?.classes) ? gen.classes : [];

  const hours = slotsMeta.map(([timeWindow, mode], idx) => {
    const src = rawClasses[idx % Math.max(1, rawClasses.length)] || {};
    return {
      hour_number: idx + 1,
      session_number: idx + 1,
      time_window: timeWindow,
      slot_time: timeWindow,
      mode: mode || 'Academic Mastery',
      subject: src.subject || track?.label || 'Core Academic',
      topic_title: src.title || `Day ${dayNumber} • Hour ${idx + 1} (${mode})`,
      micro_note: src.micro || src.microTopic || `Structured study hour for ${track?.label || 'Course'}.`,
      youtube_url: sanitizeUrl(src.videoUrl || ''),
      content_url: '',
      ai_content_markdown: '',
      ai_content_json: null,
      has_ai_content: false,
      is_admin_customized: false,
      duration_minutes: 60,
    };
  });

  return { gen, hours };
}

function mergeCustomRowIntoHours(baselineHours, customRow, lookupKeys = []) {
  if (!customRow) return { isCustom: false, hours: baselineHours, matchedRow: null };

  const customSlots = Array.isArray(customRow.hourly_slots) && customRow.hourly_slots.length > 0
    ? customRow.hourly_slots
    : [];
  const customClasses = Array.isArray(customRow.classes) ? customRow.classes : [];

  const merged = baselineHours.map((base, idx) => {
    const hourNum = idx + 1;
    const hOverride = customSlots.find((s) => Number(s.hour_number || s.session_number) === hourNum) || customSlots[idx];
    const cOverride = customClasses[idx];
    const src = hOverride || (cOverride ? {
      subject: cOverride.subject,
      topic_title: cOverride.title,
      micro_note: cOverride.microTopic || cOverride.micro,
      youtube_url: cOverride.videoUrl || cOverride.youtubeUrl || cOverride.youtube_url,
      content_url: cOverride.contentUrl || cOverride.content_url,
      ai_content_markdown: cOverride.aiContent || cOverride.ai_content_markdown,
      ai_content_json: cOverride.aiContentJson || cOverride.ai_content_json,
      mode: cOverride.mode || cOverride.type,
    } : null);

    if (!src) return base;
    const aiMd = String(src.ai_content_markdown || '').trim();
    const aiJson = src.ai_content_json && typeof src.ai_content_json === 'object' ? src.ai_content_json : null;
    const yt = sanitizeUrl(src.youtube_url || src.videoUrl || '');
    const cUrl = sanitizeUrl(src.content_url || src.contentUrl || '');

    return {
      ...base,
      time_window: src.time_window || base.time_window,
      slot_time: src.time_window || base.slot_time,
      mode: src.mode || base.mode,
      subject: src.subject || base.subject,
      topic_title: src.topic_title || base.topic_title,
      micro_note: src.micro_note !== undefined ? String(src.micro_note) : base.micro_note,
      youtube_url: yt,
      content_url: cUrl,
      ai_content_markdown: aiMd,
      ai_content_json: aiJson,
      has_ai_content: Boolean(aiMd || aiJson),
      is_admin_customized: true,
    };
  });

  return { isCustom: true, hours: merged, matchedRow: customRow };
}

async function fetchMatchingDayPlanRow(lookupKeys, dayNumber) {
  if (!lookupKeys.length) return null;
  try {
    const res = await pool.query(
      `SELECT * FROM public.tuto_course_day_plans WHERE day_number = $1 AND course_id = ANY($2::text[])`,
      [dayNumber, lookupKeys]
    );
    const rows = res.rows || [];
    if (!rows.length) return null;
    // Choose highest-priority lookupKey match cleanly
    for (const key of lookupKeys) {
      const hit = rows.find((r) => r.course_id === key);
      if (hit && ((Array.isArray(hit.hourly_slots) && hit.hourly_slots.length > 0) || (Array.isArray(hit.classes) && hit.classes.length > 0))) {
        return hit;
      }
    }
    return rows[0];
  } catch {
    return null;
  }
}

async function buildMergedHourlySlots({ trackInput = 'class_10', courseId = '', board = 'ALL', dayNumber = 1, ambitionId = 'jr-ias' } = {}) {
  await ensureHourlyPlanSchema();
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const { track, normBoard, baseCourseId, writeKey, lookupKeys } = resolvePlanStorageKeys({ trackInput, courseId, board });
  const { gen, hours } = buildBaselineEightHours({ track, baseCourseId, dayNumber: cleanDay, ambitionId });

  const customRow = await fetchMatchingDayPlanRow(lookupKeys, cleanDay);
  const merged = mergeCustomRowIntoHours(hours, customRow, lookupKeys);

  return {
    track,
    board: normBoard,
    base_course_id: baseCourseId,
    write_course_id: writeKey,
    day_number: cleanDay,
    is_custom: merged.isCustom,
    admin_updated_at: customRow?.updated_at || customRow?.created_at || null,
    updated_by: customRow?.updated_by || null,
    topic_title: customRow?.topic_title || gen?.themeOfTheDay || track?.label || `Day ${cleanDay}`,
    chapter_title: customRow?.chapter_title || gen?.term || 'Term Mastery',
    yoga: customRow?.yoga_task || gen?.yoga || null,
    daily_test: customRow?.daily_test || gen?.dailyTest || null,
    slots: merged.hours,
    gen,
  };
}

function normalizeIncomingHours({ hourlySlots, classes, fallbackHours }) {
  const srcList = Array.isArray(hourlySlots) && hourlySlots.length > 0 ? hourlySlots : null;
  const clsList = Array.isArray(classes) ? classes : null;

  return fallbackHours.map((base, idx) => {
    const hourNum = idx + 1;
    const raw = srcList
      ? (srcList.find((s) => Number(s.hour_number || s.session_number) === hourNum) || srcList[idx] || {})
      : (clsList && clsList[idx] ? {
          subject: clsList[idx].subject,
          topic_title: clsList[idx].title,
          micro_note: clsList[idx].microTopic || clsList[idx].micro,
          youtube_url: clsList[idx].videoUrl || clsList[idx].youtubeUrl || clsList[idx].youtube_url,
          content_url: clsList[idx].contentUrl || clsList[idx].content_url,
          ai_content_markdown: clsList[idx].aiContent || clsList[idx].ai_content_markdown,
          ai_content_json: clsList[idx].aiContentJson || clsList[idx].ai_content_json,
          mode: clsList[idx].mode || clsList[idx].type,
        } : {});

    const aiMd = String(raw.ai_content_markdown ?? raw.aiContent ?? base.ai_content_markdown ?? '').trim();
    const aiJson = raw.ai_content_json && typeof raw.ai_content_json === 'object' ? raw.ai_content_json : base.ai_content_json || null;
    const yt = sanitizeUrl(raw.youtube_url ?? raw.videoUrl ?? base.youtube_url ?? '');
    const cUrl = sanitizeUrl(raw.content_url ?? raw.contentUrl ?? base.content_url ?? '');

    return {
      hour_number: hourNum,
      session_number: hourNum,
      time_window: String(raw.time_window || base.time_window),
      slot_time: String(raw.time_window || base.slot_time),
      mode: String(raw.mode || base.mode),
      subject: String(raw.subject || base.subject),
      topic_title: String(raw.topic_title || raw.title || base.topic_title),
      micro_note: String(raw.micro_note !== undefined ? raw.micro_note : (raw.microTopic ?? base.micro_note)),
      youtube_url: yt,
      content_url: cUrl,
      ai_content_markdown: aiMd,
      ai_content_json: aiJson,
      has_ai_content: Boolean(aiMd || aiJson),
      is_admin_customized: true,
      duration_minutes: 60,
    };
  });
}

async function saveAdminHourlyPlan({
  trackInput = '',
  courseId = '',
  board = 'ALL',
  dayNumber = 1,
  hourlySlots = null,
  classes = null,
  yoga = null,
  dailyTest = null,
  topicTitle = '',
  chapterTitle = '',
  updatedBy = 'admin',
} = {}) {
  await ensureHourlyPlanSchema();
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const { track, normBoard, baseCourseId, writeKey } = resolvePlanStorageKeys({ trackInput: trackInput || courseId, courseId, board });
  const { gen, hours } = buildBaselineEightHours({ track, baseCourseId, dayNumber: cleanDay });
  const finalHours = normalizeIncomingHours({ hourlySlots, classes, fallbackHours: hours });

  // Keep classes JSON synced cleanly for /api/tuto/planner/today & legacy Cockpit players
  const syncedClasses = finalHours.map((h, i) => ({
    id: i + 1,
    type: i === 0 ? 'academic' : 'masterclass',
    title: h.topic_title,
    subject: h.subject,
    duration: '60 Min',
    xp: 20,
    icon: '📘',
    microTopic: h.micro_note,
    videoUrl: h.youtube_url,
    contentUrl: h.content_url,
    aiContent: h.ai_content_markdown,
  }));
  if (Array.isArray(classes) && classes.length > 8) {
    syncedClasses.push(...classes.slice(8));
  }

  const week = Math.ceil(cleanDay / 7);
  const daysOfWeek = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const dayOfWeek = daysOfWeek[(cleanDay - 1) % 7];
  const firstHour = finalHours[0] || {};
  const finalTopic = String(topicTitle || firstHour.topic_title || `Day ${cleanDay} ${track.label}`).slice(0, 128);
  const finalChapter = String(chapterTitle || firstHour.subject || 'Core Curriculum').slice(0, 128);
  const subject = String(firstHour.subject || 'General').slice(0, 64);
  const subjectCode = (subject.replace(/[^A-Za-z]/g, '').slice(0, 3) || 'GEN').toUpperCase();
  const conceptCode = `${subjectCode}-D${cleanDay}`.slice(0, 32);

  await pool.query(
    `INSERT INTO public.tuto_course_day_plans (
       course_id, course_title, day_number, week_number, day_of_week,
       subject, subject_code, chapter_title, topic_title, concept_code,
       classes, hourly_slots, school_board, yoga_task, daily_test,
       admin_released, release_date, updated_by, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14::jsonb, $15::jsonb, true, CURRENT_DATE, $16, NOW())
     ON CONFLICT (course_id, day_number) DO UPDATE SET
       course_title = EXCLUDED.course_title,
       classes = EXCLUDED.classes,
       hourly_slots = EXCLUDED.hourly_slots,
       school_board = EXCLUDED.school_board,
       yoga_task = EXCLUDED.yoga_task,
       daily_test = EXCLUDED.daily_test,
       topic_title = EXCLUDED.topic_title,
       chapter_title = EXCLUDED.chapter_title,
       updated_by = EXCLUDED.updated_by,
       admin_released = true,
       release_date = CURRENT_DATE,
       updated_at = NOW()`,
    [
      writeKey,
      String(track.label || 'TutO Course').slice(0, 128),
      cleanDay,
      week,
      dayOfWeek,
      subject,
      subjectCode,
      finalChapter,
      finalTopic,
      conceptCode,
      JSON.stringify(syncedClasses),
      JSON.stringify(finalHours),
      normBoard,
      JSON.stringify(yoga || gen?.yoga || {}),
      JSON.stringify(dailyTest || gen?.dailyTest || {}),
      String(updatedBy || 'admin').slice(0, 64),
    ]
  );

  return {
    course_id: writeKey,
    base_course_id: baseCourseId,
    track_key: track.key,
    board: normBoard,
    day_number: cleanDay,
    is_custom: true,
    topic_title: finalTopic,
    chapter_title: finalChapter,
    hourly_slots: finalHours,
    classes: syncedClasses,
  };
}

async function resetAdminHourlyPlan({ trackInput = '', courseId = '', board = 'ALL', dayNumber = 1 } = {}) {
  await ensureHourlyPlanSchema();
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const { writeKey } = resolvePlanStorageKeys({ trackInput: trackInput || courseId, courseId, board });
  await pool.query(
    `DELETE FROM public.tuto_course_day_plans WHERE course_id = $1 AND day_number = $2`,
    [writeKey, cleanDay]
  ).catch(() => {});
  return { deleted: true, course_id: writeKey, day_number: cleanDay };
}

function formatAiJsonToMarkdown(aiJson, fallbackTitle = '') {
  if (!aiJson || typeof aiJson !== 'object') return '';
  const parts = [];
  if (aiJson.topicTitle || fallbackTitle) parts.push(`### ${aiJson.topicTitle || fallbackTitle}`);
  if (aiJson.overview) parts.push(`**Overview (English):**\n${aiJson.overview}`);
  if (aiJson.tamilExplanation) parts.push(`**தமிழ் விளக்கம்:**\n${aiJson.tamilExplanation}`);
  if (Array.isArray(aiJson.studyNotes) && aiJson.studyNotes.length) {
    parts.push('**Key Study Notes:**');
    aiJson.studyNotes.forEach((n) => {
      parts.push(`- **${n.sectionTitle || 'Unit Note'}:** ${n.content || ''}`);
    });
  }
  if (Array.isArray(aiJson.practiceQuiz) && aiJson.practiceQuiz.length) {
    parts.push('**Quick Practice Check:**');
    aiJson.practiceQuiz.forEach((q, idx) => {
      parts.push(`${idx + 1}. ${q.question}\n   *Answer:* ${q.options?.[q.correctIndex ?? 0] || ''} — ${q.explanation || ''}`);
    });
  }
  if (aiJson.bedtimeRecap) parts.push(`**Quick Revision Recap:**\n${aiJson.bedtimeRecap}`);
  return parts.join('\n\n').trim();
}

async function generateAdminHourAiContent({
  trackInput = 'class_10',
  courseId = '',
  board = 'ALL',
  dayNumber = 1,
  hourNumber = 1,
  subject = '',
  mode = '',
  topicTitle = '',
  microNote = '',
  youtubeUrl = '',
  contentUrl = '',
  phone = '',
  explicitKey = '',
  saveImmediately = false,
} = {}) {
  const { track, normBoard, baseCourseId } = resolvePlanStorageKeys({ trackInput: trackInput || courseId, courseId, board });
  const cleanDay = Math.max(1, Math.min(365, Number(dayNumber) || 1));
  const cleanHour = Math.max(1, Math.min(8, Number(hourNumber) || 1));

  const merged = await buildMergedHourlySlots({ trackInput: track.key, board: normBoard, dayNumber: cleanDay });
  const targetSlot = merged.slots[cleanHour - 1] || {};
  const effSubject = subject || targetSlot.subject || track.label;
  const effMode = mode || targetSlot.mode || 'Focused Study Hour';
  const effTopic = topicTitle || targetSlot.topic_title || `Day ${cleanDay} Hour ${cleanHour} ${effSubject}`;

  const { key: geminiKey, source: keySource } = await resolveAdminGeminiKey({ phone, explicitKey });
  const prompt = `You are the AISOLOGY Senior Academic Architect creating an exam-ready hourly lesson package.
Course Level: ${track.label} (${normBoard === 'ALL' ? track.school_board : normBoard})
Day ${cleanDay} of 365 · Hour ${cleanHour}/8 (${targetSlot.time_window || '60 Min'})
Focus Mode: ${effMode}
Subject: ${effSubject}
Topic: ${effTopic}
Existing Micro-Note: ${microNote || targetSlot.micro_note || 'N/A'}

Respond ONLY with valid parseable JSON matching:
{
  "topicTitle": "Refined concise syllabus-aligned topic title",
  "microNote": "2-sentence crisp hourly objective + key formula/rule summary",
  "overview": "Clear structured English explanation with worked concept details (4-6 lines)",
  "tamilExplanation": "மாணவர்களுக்கு எளிதில் புரியும் தமிழ் விளக்கம் (4-6 வரிகள்)",
  "recommendedYoutubeQuery": "Best YouTube educational search phrase for this exact lesson",
  "recommendedContentHint": "Official syllabus chapter / textbook unit reference",
  "studyNotes": [
    {"sectionTitle": "Core Concepts & Formulas", "content": "Detailed rules, steps, and solved example"},
    {"sectionTitle": "Exam Strategy & Common Traps", "content": "High-yield tips and mistakes to avoid"}
  ],
  "practiceQuiz": [
    {
      "question": "Realistic exam question for this hour?",
      "options": ["A. Option 1", "B. Option 2", "C. Option 3", "D. Option 4"],
      "correctIndex": 0,
      "explanation": "Concise reasoning why option A is right"
    },
    {
      "question": "Second application MCQ for this hour?",
      "options": ["A. Option 1", "B. Option 2", "C. Option 3", "D. Option 4"],
      "correctIndex": 1,
      "explanation": "Concise reasoning"
    }
  ],
  "bedtimeRecap": "3 short bullet points for rapid 60-second revision"
}`;

  let rawReply = '';
  let aiSource = 'gemini_admin_key';

  if (geminiKey) {
    const gem = await callGemini({
      apiKey: geminiKey,
      userPrompt: prompt,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      timeoutMs: 22000,
    });
    if (gem?.reply) {
      rawReply = gem.reply;
      aiSource = `gemini:${gem.model}:${keySource}`;
    }
  }

  if (!rawReply) {
    const cascade = await askAiCascade({
      prompt,
      phone,
      userGeminiKey: geminiKey,
      prefer: geminiKey ? 'gemini' : 'meta',
      deepReasoning: true,
    });
    if (cascade?.reply && cascade.provider !== 'fallback') {
      rawReply = cascade.reply;
      aiSource = `${cascade.provider}:${cascade.model}`;
    }
  }

  if (!rawReply) {
    throw new Error('Gemini API key missing or unavailable. Map your Gemini API key in Admin Profile or Settings first.');
  }

  let aiJson;
  try {
    const cleaned = String(rawReply).replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    aiJson = JSON.parse(cleaned);
  } catch {
    aiJson = {
      topicTitle: effTopic,
      microNote: String(rawReply).slice(0, 240),
      overview: String(rawReply),
      tamilExplanation: '',
      studyNotes: [{ sectionTitle: 'AI Lesson Summary', content: String(rawReply) }],
      practiceQuiz: [],
      bedtimeRecap: '',
    };
  }

  const aiMarkdown = formatAiJsonToMarkdown(aiJson, effTopic);
  const cacheKey = `${baseCourseId}_${normBoard}_d${cleanDay}_h${cleanHour}`.toLowerCase().replace(/[^a-z0-9_]/g, '_');
  await pool.query(
    `INSERT INTO public.tuto_ai_content_cache (cache_key, course_id, topic_title, day_number, content)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (cache_key) DO UPDATE SET content = EXCLUDED.content, topic_title = EXCLUDED.topic_title`,
    [cacheKey, baseCourseId, aiJson.topicTitle || effTopic, cleanDay, JSON.stringify(aiJson)]
  ).catch(() => {});

  const suggestedYt = sanitizeUrl(youtubeUrl || targetSlot.youtube_url || '') ||
    (aiJson.recommendedYoutubeQuery
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(aiJson.recommendedYoutubeQuery)}`
      : '');
  const updatedHour = {
    ...targetSlot,
    hour_number: cleanHour,
    session_number: cleanHour,
    subject: effSubject,
    mode: effMode,
    topic_title: aiJson.topicTitle || effTopic,
    micro_note: aiJson.microNote || targetSlot.micro_note,
    youtube_url: sanitizeUrl(youtubeUrl || targetSlot.youtube_url || ''),
    suggested_youtube_url: suggestedYt,
    content_url: sanitizeUrl(contentUrl || targetSlot.content_url || ''),
    ai_content_markdown: aiMarkdown,
    ai_content_json: aiJson,
    has_ai_content: true,
  };

  if (saveImmediately) {
    const nextSlots = merged.slots.map((s) => (Number(s.hour_number) === cleanHour ? updatedHour : s));
    await saveAdminHourlyPlan({
      trackInput: track.key,
      courseId: baseCourseId,
      board: normBoard,
      dayNumber: cleanDay,
      hourlySlots: nextSlots,
      updatedBy: phone || 'admin_ai',
    });
  }

  return {
    source: aiSource,
    key_source: keySource,
    day_number: cleanDay,
    hour_number: cleanHour,
    hour: updatedHour,
    ai_content_json: aiJson,
    ai_content_markdown: aiMarkdown,
    recommended_youtube_query: aiJson.recommendedYoutubeQuery || '',
  };
}

module.exports = {
  ensureHourlyPlanSchema,
  normalizeAdminBoard,
  resolvePlanStorageKeys,
  resolveAdminGeminiKey,
  sanitizeUrl,
  buildMergedHourlySlots,
  saveAdminHourlyPlan,
  resetAdminHourlyPlan,
  generateAdminHourAiContent,
};
