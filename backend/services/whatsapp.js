const axios = require('axios');
const multer = require('multer');

const upload = multer({
  limits: { fileSize: 30 * 1024 * 1024 }, // 30 MB max
  storage: multer.memoryStorage()
});

function getMetaCreds() {
  return {
    token: process.env.META_ACCESS_TOKEN,
    phoneId: process.env.META_PHONE_NUMBER_ID || '1213113635214047',
  };
}

function cleanRecipient(to) {
  const digits = String(to || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

/**
 * Truncates by code points so UTF-16 surrogate pairs (emojis) are never split mid-character.
 * Counts UTF-16 code units because Meta Cloud API validates string length in UTF-16 / code units.
 */
function safeWaStr(str, maxLen) {
  const s = String(str || '').trim();
  if (s.length <= maxLen) return s;
  let out = '';
  for (const ch of s) {
    if (out.length + ch.length > maxLen) break;
    out += ch;
  }
  return out.trim();
}

async function postGraphMessage(payload, label = 'MESSAGE') {
  const { token, phoneId } = getMetaCreds();
  if (!token || !phoneId) {
    console.warn('[WHATSAPP] Meta API keys missing in environment!');
    return { success: false, error: 'Meta API keys missing in environment' };
  }

  try {
    const response = await axios({
      method: 'POST',
      url: `https://graph.facebook.com/v21.0/${phoneId}/messages`,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      data: payload,
      timeout: 12000,
    });
    const messageId = response.data?.messages?.[0]?.id || null;
    console.log(`[WHATSAPP ${label}] Sent to ${payload.to} (id: ${messageId})`);
    return { success: true, messageId, data: response.data };
  } catch (error) {
    const errorData = error.response?.data || error.message;
    console.error(`[WHATSAPP ${label} ERROR] To ${payload.to}:`, errorData);
    return { success: false, error: errorData };
  }
}

const sendWhatsAppMessage = async (to, message, options = {}) => {
  const cleanTo = cleanRecipient(to);
  const payload = {
    messaging_product: 'whatsapp',
    to: cleanTo,
  };

  if (options.templateName) {
    payload.type = 'template';
    payload.template = {
      name: options.templateName,
      language: { code: options.templateLang || 'en_US' },
    };
    if (options.components && Array.isArray(options.components)) {
      payload.template.components = options.components;
    }
  } else if (options.mediaKind && options.mediaUrl) {
    payload.type = options.mediaKind;
    const media = { link: options.mediaUrl };
    if (options.mediaKind !== 'audio' && message) media.caption = message;
    if (options.mediaKind === 'document' && options.filename) media.filename = options.filename;
    payload[options.mediaKind] = media;
  } else {
    payload.type = 'text';
    payload.text = { body: message || '' };
  }

  return postGraphMessage(payload, 'TEXT');
};

/**
 * Interactive Reply Buttons (1-3 buttons, title <= 20 chars)
 */
const sendInteractiveButtons = async (to, bodyText, buttons = [], { headerText, footerText } = {}) => {
  const cleanTo = cleanRecipient(to);
  const safeButtons = (buttons || []).slice(0, 3).map((b, idx) => ({
    type: 'reply',
    reply: {
      id: String(b.id || `btn_${idx}`).slice(0, 256),
      title: safeWaStr(b.title || `Option ${idx + 1}`, 20),
    },
  }));

  if (safeButtons.length === 0) {
    return sendWhatsAppMessage(cleanTo, bodyText);
  }

  const interactive = {
    type: 'button',
    body: { text: safeWaStr(bodyText, 1024) },
    action: { buttons: safeButtons },
  };
  if (headerText) interactive.header = { type: 'text', text: safeWaStr(headerText, 60) };
  if (footerText) interactive.footer = { text: safeWaStr(footerText, 60) };

  return postGraphMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'interactive',
      interactive,
    },
    'BUTTONS'
  );
};

/**
 * Interactive List Picker (up to 10 rows total, row title <= 24 chars, desc <= 72 chars)
 */
const sendInteractiveList = async (to, bodyText, buttonLabel, sections = [], { headerText, footerText } = {}) => {
  const cleanTo = cleanRecipient(to);
  let remaining = 10;
  const safeSections = [];

  for (const sec of sections || []) {
    if (remaining <= 0) break;
    const rows = (sec.rows || []).slice(0, remaining).map((r, idx) => ({
      id: String(r.id || `row_${idx}`).slice(0, 200),
      title: safeWaStr(r.title || 'Select', 24),
      ...(r.description ? { description: safeWaStr(r.description, 72) } : {}),
    }));
    remaining -= rows.length;
    if (rows.length > 0) {
      safeSections.push({
        ...(sec.title ? { title: safeWaStr(sec.title, 24) } : {}),
        rows,
      });
    }
  }

  if (safeSections.length === 0) {
    return sendWhatsAppMessage(cleanTo, bodyText);
  }

  const interactive = {
    type: 'list',
    body: { text: safeWaStr(bodyText, 1024) },
    action: {
      button: safeWaStr(buttonLabel || 'Choose', 20),
      sections: safeSections,
    },
  };
  if (headerText) interactive.header = { type: 'text', text: safeWaStr(headerText, 60) };
  if (footerText) interactive.footer = { text: safeWaStr(footerText, 60) };

  return postGraphMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'interactive',
      interactive,
    },
    'LIST'
  );
};

/**
 * Native Meta Interactive Call-To-Action URL Button (1 clickable external action button)
 */
const sendCtaUrlButton = async (to, bodyText, { displayText = 'Open Now', url, headerText, footerText } = {}) => {
  const cleanTo = cleanRecipient(to);
  if (!url) return sendWhatsAppMessage(cleanTo, bodyText);
  const interactive = {
    type: 'cta_url',
    body: { text: safeWaStr(bodyText, 1024) },
    action: {
      name: 'cta_url',
      parameters: {
        display_text: safeWaStr(displayText, 20),
        url: String(url),
      },
    },
  };
  if (headerText) interactive.header = { type: 'text', text: safeWaStr(headerText, 60) };
  if (footerText) interactive.footer = { text: safeWaStr(footerText, 60) };

  return postGraphMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'interactive',
      interactive,
    },
    'CTA_URL'
  );
};

/**
 * Native Meta WhatsApp Payments India (`order_details`) — used when META_WA_PAY_CONFIG is configured in WABA.
 */
const sendOrderDetailsPayment = async (to, { referenceId, itemTitle, qty = 1, amountInr = 0, bodyText, footerText } = {}) => {
  const payConfig = process.env.META_WA_PAY_CONFIG || '';
  if (!payConfig) return { success: false, skipped: 'META_WA_PAY_CONFIG not configured' };
  const cleanTo = cleanRecipient(to);
  const amtPaise = Math.max(100, Math.round(Number(amountInr || 1) * 100));
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: cleanTo,
    type: 'interactive',
    interactive: {
      type: 'order_details',
      body: { text: safeWaStr(bodyText || `Order ${referenceId}: ₹${amountInr}`, 1024) },
      ...(footerText ? { footer: { text: safeWaStr(footerText, 60) } } : {}),
      action: {
        name: 'review_and_pay',
        parameters: {
          reference_id: String(referenceId || `ORD-${Date.now()}`).slice(0, 35),
          type: 'physical-goods',
          payment_type: 'upi',
          payment_configuration: payConfig,
          currency: 'INR',
          total_amount: { value: amtPaise, offset: 100 },
          order: {
            status: 'pending',
            items: [
              {
                name: safeWaStr(itemTitle || 'AISOLOGY Shop Item', 60),
                amount: { value: Math.round(amtPaise / Math.max(1, Number(qty) || 1)), offset: 100 },
                quantity: Math.max(1, Number(qty) || 1),
              },
            ],
            subtotal: { value: amtPaise, offset: 100 },
          },
        },
      },
    },
  };
  return postGraphMessage(payload, 'WA_ORDER_DETAILS');
};

const sendLocationMessage = async (to, { latitude, longitude, name, address }) => {
  const cleanTo = cleanRecipient(to);
  return postGraphMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'location',
      location: {
        latitude: Number(latitude),
        longitude: Number(longitude),
        ...(name ? { name: String(name).slice(0, 120) } : {}),
        ...(address ? { address: String(address).slice(0, 240) } : {}),
      },
    },
    'LOCATION'
  );
};

const sendContactMessage = async (to, contacts) => {
  const cleanTo = cleanRecipient(to);
  return postGraphMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'contacts',
      contacts,
    },
    'CONTACT'
  );
};

const downloadMetaMedia = async (mediaId) => {
  const { token } = getMetaCreds();
  if (!token || !mediaId) return null;
  try {
    const meta = await axios.get(`https://graph.facebook.com/v21.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 8000,
    });
    const mediaUrl = meta.data?.url;
    const mimeType = meta.data?.mime_type || 'application/octet-stream';
    if (!mediaUrl) return null;

    const bin = await axios.get(mediaUrl, {
      headers: { Authorization: `Bearer ${token}` },
      responseType: 'arraybuffer',
      timeout: 15000,
    });
    return {
      mimeType,
      base64: Buffer.from(bin.data).toString('base64'),
      bytes: bin.data.byteLength,
    };
  } catch (err) {
    console.warn('[WHATSAPP MEDIA DOWNLOAD WARN]', err.message);
    return null;
  }
};

module.exports = {
  upload,
  safeWaStr,
  sendWhatsAppMessage,
  sendInteractiveButtons,
  sendInteractiveList,
  sendCtaUrlButton,
  sendOrderDetailsPayment,
  sendLocationMessage,
  sendContactMessage,
  downloadMetaMedia,
};
