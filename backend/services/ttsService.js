const fs = require('fs');
const path = require('path');
const axios = require('axios');

const BASE_CDN_DIR = fs.existsSync('/var/www/cdn')
  ? '/var/www/cdn'
  : path.join(__dirname, '..', 'public', 'cdn');
const VOICE_DIR = path.join(BASE_CDN_DIR, 'wa-voice');

function cleanTextForSpeech(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`~#>]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechChunks(text, maxChunk = 175, maxTotal = 680) {
  const clipped = text.slice(0, maxTotal);
  const words = clipped.split(' ');
  const chunks = [];
  let cur = '';
  for (const w of words) {
    if (!w) continue;
    if ((cur + ' ' + w).trim().length > maxChunk) {
      if (cur) chunks.push(cur.trim());
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.slice(0, 4);
}

function pruneOldVoiceFiles() {
  try {
    if (!fs.existsSync(VOICE_DIR)) return;
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const f of fs.readdirSync(VOICE_DIR)) {
      const fp = path.join(VOICE_DIR, f);
      try {
        const st = fs.statSync(fp);
        if (st.mtimeMs < cutoff) fs.unlinkSync(fp);
      } catch (_) {}
    }
  } catch (_) {}
}

/**
 * Generates a bilingual Tamil/English MP3 voiceover saved to OCI CDN (/var/www/cdn/wa-voice/)
 * Returns { voiceUrl, lang, bytes } or null on failure.
 */
async function synthesizeVoiceover(rawText, preferredLang = '') {
  const spoken = cleanTextForSpeech(rawText);
  if (!spoken) return null;

  const hasTamil = /[\u0B80-\u0BFF]/.test(spoken);
  const lang = hasTamil ? 'ta' : (preferredLang === 'ta' ? 'ta' : 'en');
  const chunks = splitSpeechChunks(spoken);
  if (chunks.length === 0) return null;

  try {
    if (!fs.existsSync(VOICE_DIR)) {
      fs.mkdirSync(VOICE_DIR, { recursive: true });
    }
    const buffers = [];
    for (const chunk of chunks) {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(chunk)}`;
      const r = await axios.get(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        responseType: 'arraybuffer',
        timeout: 7000,
      });
      if (r.data && r.data.byteLength > 0) {
        buffers.push(Buffer.from(r.data));
      }
    }
    if (buffers.length === 0) return null;

    const merged = Buffer.concat(buffers);
    const filename = `sia-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.mp3`;
    await fs.promises.writeFile(path.join(VOICE_DIR, filename), merged);
    setTimeout(pruneOldVoiceFiles, 100);

    const cdnBase = (process.env.CDN_PUBLIC_URL || 'https://cdn.aisology.win').replace(/\/+$/, '');
    return {
      voiceUrl: `${cdnBase}/wa-voice/${filename}`,
      lang,
      bytes: merged.byteLength,
    };
  } catch (err) {
    console.warn('[TTS VOICEOVER WARN]', err.message);
    return null;
  }
}

module.exports = {
  synthesizeVoiceover,
  cleanTextForSpeech,
};
