const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const { pool } = require('../db');
const { getPhoneVariants } = require('../services/geo');
const { authenticateToken } = require('../middleware/auth');
const { upload, sendWhatsAppMessage, sendInteractiveButtons } = require('../services/whatsapp');
const { handleWhatsAppAssistant } = require('../services/suproAiHub');
const { quickSetupUserAndFamily } = require('../services/familyService');
const { activateWhatsAppLogin, revokeMagicSessions } = require('../services/waAuthService');

// 1. CRM Customers
router.get('/customers', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM customers ORDER BY created_at DESC');
    res.status(200).json(result.rows);
  } catch (error) {
    res.status(500).json({ error: 'Error fetching customers.' });
  }
});

router.post('/customers', authenticateToken, async (req, res) => {
  const { phone_number, name, status } = req.body;
  if (!phone_number) return res.status(400).json({ error: 'Customer phone number required.' });

  try {
    const result = await pool.query(
      'INSERT INTO customers (phone_number, name, status, assigned_to) VALUES ($1, $2, $3, $4) ON CONFLICT (phone_number) DO UPDATE SET name = EXCLUDED.name RETURNING *',
      [phone_number, name || 'Unknown', status || 'Lead', req.user?.id || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error creating customer.' });
  }
});

// 2. Messaging: Send WhatsApp Message (Agent CRM)
router.post('/messages/send', authenticateToken, async (req, res) => {
  const { customer_id, content } = req.body;
  if (!customer_id || !content) return res.status(400).json({ error: 'Customer ID and content required.' });

  try {
    const customerRes = await pool.query('SELECT phone_number FROM customers WHERE id = $1', [customer_id]);
    if (customerRes.rows.length === 0) return res.status(404).json({ error: 'Customer not found.' });

    await sendWhatsAppMessage(customerRes.rows[0].phone_number, content);

    const result = await pool.query(
      'INSERT INTO messages (customer_id, sender, content) VALUES ($1, $2, $3) RETURNING *',
      [customer_id, 'agent', content]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error sending message.' });
  }
});

// 3. Conversations Feed
router.get('/conversations', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        c.id, c.contact_id, c.last_message_text, c.last_message_at, c.unread_count, c.status, c.created_at, c.updated_at,
        json_build_object('id', ct.id, 'name', ct.name, 'phone', ct.phone, 'email', ct.email) as contact
      FROM conversations c
      LEFT JOIN contacts ct ON c.contact_id = ct.id
      ORDER BY c.last_message_at DESC NULLS LAST
    `);
    res.json({ conversations: result.rows, data: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/conversations/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      SELECT 
        c.id, c.contact_id, c.last_message_text, c.last_message_at, c.unread_count, c.status, c.created_at, c.updated_at,
        json_build_object('id', ct.id, 'name', ct.name, 'phone', ct.phone, 'email', ct.email) as contact
      FROM conversations c
      LEFT JOIN contacts ct ON c.contact_id = ct.id
      WHERE c.id = $1
    `, [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    res.json({ conversation: result.rows[0], data: result.rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/conversations/:id/messages', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      SELECT 
        id, conversation_id, sender_type, sender, content_type,
        COALESCE(content_text, content) as content_text,
        COALESCE(content_text, content) as content,
        media_url, template_name, message_id, status, created_at
      FROM messages
      WHERE conversation_id = $1
      ORDER BY created_at ASC
    `, [id]);
    res.json({ messages: result.rows, data: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. WhatsApp Configuration
router.get('/whatsapp/config', (req, res) => {
  const phoneId = process.env.META_PHONE_NUMBER_ID || '1213113635214047';
  const wabaId = process.env.META_WABA_ID || '1370739925032027';
  const verifyToken = process.env.META_VERIFY_TOKEN || 'Aishlee';

  res.json({
    connected: true,
    status: 'connected',
    phone_info: {
      id: phoneId,
      display_phone_number: '+91 63810 29380',
      verified_name: 'Aishlee Technology — AISOLOGY (aisology.win)',
      quality_rating: 'GREEN',
    },
    config: {
      phone_number_id: phoneId,
      waba_id: wabaId,
      verify_token: verifyToken,
      status: 'connected',
      connected_at: new Date().toISOString(),
    }
  });
});

// 5. Send Outbound WhatsApp Message
router.post('/whatsapp/send', async (req, res) => {
  const conversation_id = req.body.conversation_id || req.body.conversationId;
  const reqPhone = req.body.phone || req.body.to;
  const msgText = req.body.content_text || req.body.text || req.body.message || '';
  const message_type = req.body.message_type || 'text';
  const template_name = req.body.template_name || req.body.templateName;
  const template_lang = req.body.template_language || req.body.templateLang || 'en_US';
  const template_components = req.body.template_components || req.body.components;

  const media_url = req.body.media_url || req.body.mediaUrl || '';
  const filename = req.body.filename || '';
  const MEDIA_KINDS = ['image', 'video', 'document', 'audio'];
  const isMedia = MEDIA_KINDS.includes(message_type);

  if (!msgText && !template_name && !isMedia) {
    return res.status(400).json({ error: 'content_text, template_name, or media_url required' });
  }
  if (isMedia && !media_url) {
    return res.status(400).json({ error: 'media_url is required for ' + message_type + ' messages' });
  }

  try {
    let resolvedConvId = conversation_id;
    let recipientPhone = reqPhone;

    if (resolvedConvId) {
      const convRes = await pool.query(`
        SELECT c.id, ct.phone 
        FROM conversations c 
        JOIN contacts ct ON c.contact_id = ct.id 
        WHERE c.id = $1
      `, [resolvedConvId]);

      if (convRes.rows.length > 0) {
        recipientPhone = convRes.rows[0].phone;
      }
    }

    if (!recipientPhone && reqPhone) {
      recipientPhone = reqPhone;
    }

    if (!resolvedConvId && recipientPhone) {
      const clean10 = recipientPhone.replace(/\D/g, '').slice(-10);
      let ctRes = await pool.query('SELECT id FROM contacts WHERE phone LIKE $1 LIMIT 1', [`%${clean10}%`]);
      let contactId;
      if (ctRes.rows.length > 0) {
        contactId = ctRes.rows[0].id;
      } else {
        const newCt = await pool.query('INSERT INTO contacts (phone, name) VALUES ($1, $2) RETURNING id', [recipientPhone, 'WhatsApp User ' + clean10]);
        contactId = newCt.rows[0].id;
      }

      let cRes = await pool.query('SELECT id FROM conversations WHERE contact_id = $1 LIMIT 1', [contactId]);
      if (cRes.rows.length > 0) {
        resolvedConvId = cRes.rows[0].id;
      } else {
        const newConv = await pool.query('INSERT INTO conversations (contact_id, last_message_text, last_message_at, unread_count, status) VALUES ($1, $2, NOW(), 0, $3) RETURNING id', [contactId, msgText || template_name, 'open']);
        resolvedConvId = newConv.rows[0].id;
      }
    }

    if (!recipientPhone) {
      return res.status(400).json({ error: 'Recipient phone number could not be determined' });
    }

    // Call Meta API
    const sendRes = await sendWhatsAppMessage(recipientPhone, msgText, {
      templateName: template_name,
      templateLang: template_lang,
      components: template_components,
      mediaKind: isMedia ? message_type : undefined,
      mediaUrl: media_url || undefined,
      filename: filename || undefined,
    });

    const isMetaSuccess = sendRes.success;
    const metaMessageId = sendRes.messageId || null;
    const msgStatus = isMetaSuccess ? 'sent' : 'failed';

    const insertRes = await pool.query(`
      INSERT INTO messages (
        id, conversation_id, sender_type, sender,
        content_type, content_text, content, media_url, message_id, status, created_at
      ) VALUES (
        gen_random_uuid(), $1, 'agent', 'agent',
        $2, $3, $3, $4, $5, $6, NOW()
      ) RETURNING *
    `, [resolvedConvId, message_type || 'text', msgText || (isMedia ? `[${message_type}]` : `[Template: ${template_name}]`), media_url || null, metaMessageId, msgStatus]);

    if (resolvedConvId) {
      await pool.query(`
        UPDATE conversations 
        SET last_message_text = $1, last_message_at = NOW(), updated_at = NOW() 
        WHERE id = $2
      `, [msgText || `[Template: ${template_name}]`, resolvedConvId]);
    }

    if (!isMetaSuccess) {
      const errStr = JSON.stringify(sendRes.error || {});
      const isSessionExpired = errStr.includes('131047') || errStr.toLowerCase().includes('24 hour') || errStr.toLowerCase().includes('window');
      return res.status(isSessionExpired ? 400 : 502).json({
        success: false,
        error: isSessionExpired 
          ? '24-hour customer messaging window is closed. Meta requires sending an approved WhatsApp Template to re-open the conversation.' 
          : 'Meta WhatsApp delivery failed: ' + (sendRes.error?.error?.message || errStr),
        code: isSessionExpired ? 'SESSION_EXPIRED' : 'META_ERROR',
        isSessionExpired,
        message: insertRes.rows[0],
      });
    }

    res.json({ success: true, message: insertRes.rows[0], message_id: metaMessageId });
  } catch (err) {
    console.error('[WHATSAPP SEND ERROR]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// 6. Direct WhatsApp Media Upload Pipeline (100% OCI Static CDN)
router.post('/whatsapp/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const origName = req.file.originalname || 'upload.bin';
    const ext = origName.includes('.') ? origName.split('.').pop().toLowerCase() : 'bin';
    const safeBase = origName
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40) || 'file';
    const bucket = req.body.bucket || 'chat-media';
    const accountId = req.body.account_id || req.body.accountId || 'crm-default';
    const storageSubdir = `account-${accountId}`;
    const filename = `${Date.now()}-${safeBase}.${ext}`;
    const storagePath = `${storageSubdir}/${filename}`;

    // Target CDN directory (OCI /var/www/cdn or local fallback)
    const baseCdnDir = fs.existsSync('/var/www/cdn') 
      ? '/var/www/cdn' 
      : path.join(__dirname, '../public/cdn');
    
    const targetDir = path.join(baseCdnDir, bucket, storageSubdir);
    await fs.promises.mkdir(targetDir, { recursive: true });

    const targetFilePath = path.join(targetDir, filename);
    await fs.promises.writeFile(targetFilePath, req.file.buffer);

    const cdnBase = (process.env.CDN_PUBLIC_URL || 'https://cdn.aisology.win').replace(/\/+$/, '');
    const publicUrl = `${cdnBase}/${bucket}/${storagePath}`;
    console.log(`[OCI CDN MEDIA UPLOAD] Saved ${origName} (${req.file.size} bytes) -> ${publicUrl}`);

    res.json({
      success: true,
      publicUrl,
      path: storagePath,
      filename: origName,
      mimeType: req.file.mimetype,
      size: req.file.size
    });
  } catch (err) {
    console.error('[OCI CDN MEDIA UPLOAD ERROR]', err.message);
    res.status(500).json({
      error: 'Failed to upload media file to OCI CDN',
      details: err.message
    });
  }
});

// 6b. Dedicated Profile Photo Upload (Camera / Gallery Multipart OR JSON Base64 -> OCI CDN + users/profiles DB)
router.post('/profile/photo', upload.single('file'), async (req, res) => {
  try {
    const rawPhone = req.body?.phone || req.query?.phone || '';
    const cleanPhone = String(rawPhone).replace(/\D/g, '').slice(-10);
    let buffer = req.file?.buffer || null;
    let ext = 'jpg';

    if (req.file?.originalname && req.file.originalname.includes('.')) {
      ext = req.file.originalname.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    } else if (!buffer && req.body?.image_base64) {
      let b64 = String(req.body.image_base64);
      const match = b64.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.*)$/);
      if (match) {
        ext = match[1].toLowerCase().replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'jpg';
        b64 = match[2];
      }
      buffer = Buffer.from(b64, 'base64');
    }

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ success: false, error: 'Photo file or image_base64 is required' });
    }

    const baseCdnDir = fs.existsSync('/var/www/cdn')
      ? '/var/www/cdn'
      : path.join(__dirname, '../public/cdn');
    const subdir = cleanPhone ? `avatars/${cleanPhone}` : 'avatars/general';
    const targetDir = path.join(baseCdnDir, subdir);
    await fs.promises.mkdir(targetDir, { recursive: true });

    const filename = `avatar_${Date.now()}.${ext}`;
    await fs.promises.writeFile(path.join(targetDir, filename), buffer);

    const cdnBase = (process.env.CDN_PUBLIC_URL || 'https://cdn.aisology.win').replace(/\/+$/, '');
    const avatarUrl = `${cdnBase}/${subdir}/${filename}`;

    if (cleanPhone.length === 10) {
      await quickSetupUserAndFamily({
        phone: cleanPhone,
        avatar_url: avatarUrl,
      }).catch(() => {});
    }

    return res.json({
      success: true,
      avatar_url: avatarUrl,
      publicUrl: avatarUrl,
    });
  } catch (err) {
    console.error('[PROFILE PHOTO ERROR]', err.message);
    return res.status(500).json({ success: false, error: err.message || 'Failed to upload profile photo' });
  }
});

// 7. WhatsApp Media Proxy Route
router.get('/whatsapp/media/:mediaId', async (req, res) => {
  const { mediaId } = req.params;
  if (!mediaId) {
    return res.status(400).json({ error: 'Media ID is required' });
  }

  const token = process.env.META_ACCESS_TOKEN;
  if (!token) {
    return res.status(500).json({ error: 'META_ACCESS_TOKEN is missing' });
  }

  try {
    const metaRes = await axios.get(`https://graph.facebook.com/v21.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 12000
    });

    const downloadUrl = metaRes.data?.url;
    const mimeType = metaRes.data?.mime_type || 'application/octet-stream';
    const fileSize = metaRes.data?.file_size;

    if (!downloadUrl) {
      return res.status(404).json({ error: 'Media URL not found in Meta response' });
    }

    const mediaStream = await axios({
      method: 'GET',
      url: downloadUrl,
      headers: { Authorization: `Bearer ${token}` },
      responseType: 'stream',
      timeout: 30000
    });

    res.set('Content-Type', mimeType);
    res.set('Cache-Control', 'public, max-age=86400');
    if (fileSize) {
      res.set('Content-Length', fileSize);
    }

    mediaStream.data.pipe(res);
  } catch (err) {
    console.error(`[WHATSAPP MEDIA FETCH ERROR] Media ID ${mediaId}:`, err.response?.data || err.message);
    const status = err.response?.status || 500;
    res.status(status).json({
      error: 'Failed to fetch WhatsApp media',
      details: err.response?.data || err.message
    });
  }
});

// 8. WhatsApp Webhook Ingress (Verification + Incoming Messages/Statuses)
router.get(['/webhooks/whatsapp', '/whatsapp/webhook', '/whatsapp/webhooks'], (req, res) => {
  const verify_token = process.env.META_VERIFY_TOKEN;
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === verify_token) {
      console.log('[WEBHOOK] Meta Webhook Verified!');
      res.status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
  } else {
    res.sendStatus(400);
  }
});

// Bounded in-memory Meta wamid deduplication cache (prevents duplicate replies on webhook retries)
const SEEN_WAMIDS = new Map();
const MAX_SEEN_WAMIDS = 10000;
const WAMID_TTL_MS = 30 * 60 * 1000;

function isDuplicateWamidMemory(wamid) {
  if (!wamid) return false;
  const now = Date.now();
  const prevTs = SEEN_WAMIDS.get(wamid);
  if (prevTs && now - prevTs < WAMID_TTL_MS) {
    return true;
  }
  if (SEEN_WAMIDS.size >= MAX_SEEN_WAMIDS) {
    const oldestKey = SEEN_WAMIDS.keys().next().value;
    if (oldestKey !== undefined) SEEN_WAMIDS.delete(oldestKey);
  }
  SEEN_WAMIDS.set(wamid, now);
  return false;
}

function verifyMetaSignature(rawBody, signatureHeader) {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !signatureHeader || !rawBody) return false;
  if (!String(signatureHeader).startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleWebhookStatus(st) {
  const statusVal = st?.status;
  const wamid = st?.id;
  if (!wamid || !statusVal) return;
  try {
    await pool.query('UPDATE messages SET status = $1 WHERE message_id = $2', [statusVal, wamid]);
    const errObj = st.errors?.[0] || null;
    require('../services/dailyExecutionEngine')
      .trackMetaWebhookStatusUpdate({
        metaMessageId: wamid,
        status: statusVal,
        errorCode: errObj?.code ? String(errObj.code) : null,
        errorDetail: errObj?.title || errObj?.message || null,
      })
      .catch(() => {});
  } catch (stErr) {
    console.warn('[STATUS UPDATE WARN]', stErr.message);
  }
}

async function processInboundWebhookMessage(valueObj, msg) {
  const rawMessageId = msg.id || null;
  if (rawMessageId) {
    if (isDuplicateWamidMemory(rawMessageId)) {
      return;
    }
    const dupDb = await pool.query('SELECT 1 FROM messages WHERE message_id = $1 LIMIT 1', [rawMessageId]).catch(() => ({ rows: [] }));
    if (dupDb.rows.length > 0) {
      return;
    }
  }

  const waProfileName = valueObj.contacts?.[0]?.profile?.name || '';
  const from_number = msg.from;
  const clean10 = String(from_number || '').replace(/\D/g, '').slice(-10);
  const variants = getPhoneVariants(from_number);
  const messageId = rawMessageId || ('wamid.' + Date.now());
  const referral = msg.referral || null;

  const MEDIA_KINDS = ['image', 'video', 'document', 'audio', 'sticker'];
  const isMedia = MEDIA_KINDS.includes(msg.type);
  let mediaId = null;
  let mediaUrl = null;
  let contentType = 'text';
  let caption = '';
  let filename = '';
  let buttonId = '';
  let listId = '';
  let location = null;

  if (isMedia) {
    if (msg.type === 'image' && msg.image?.id) {
      mediaId = msg.image.id;
      caption = msg.image.caption || '';
      contentType = 'image';
    } else if (msg.type === 'video' && msg.video?.id) {
      mediaId = msg.video.id;
      caption = msg.video.caption || '';
      contentType = 'video';
    } else if (msg.type === 'document' && msg.document?.id) {
      mediaId = msg.document.id;
      caption = msg.document.caption || msg.document.filename || '';
      filename = msg.document.filename || '';
      contentType = 'document';
    } else if (msg.type === 'audio' && msg.audio?.id) {
      mediaId = msg.audio.id;
      contentType = 'audio';
    } else if (msg.type === 'sticker' && msg.sticker?.id) {
      mediaId = msg.sticker.id;
      contentType = 'image';
    }
    if (mediaId) {
      mediaUrl = `/api/whatsapp/media/${mediaId}`;
    }
  } else if (msg.type === 'interactive' && msg.interactive) {
    contentType = 'interactive';
    if (msg.interactive.type === 'button_reply' && msg.interactive.button_reply) {
      buttonId = msg.interactive.button_reply.id || '';
      caption = msg.interactive.button_reply.title || buttonId;
    } else if (msg.interactive.type === 'list_reply' && msg.interactive.list_reply) {
      listId = msg.interactive.list_reply.id || '';
      caption = msg.interactive.list_reply.title || listId;
    } else if (msg.interactive.type === 'nfm_reply' && msg.interactive.nfm_reply) {
      caption = msg.interactive.nfm_reply.response_json || '[flow]';
      try {
        const flowNorm = require('../services/waV2ParityHandlers').normalizeNfmFlowPayloadToCommand(
          msg.interactive.nfm_reply.response_json || '{}'
        );
        if (flowNorm.buttonId) buttonId = flowNorm.buttonId;
        if (flowNorm.text) caption = flowNorm.text;
      } catch (_) {}
    }
  } else if (msg.type === 'location' && msg.location) {
    contentType = 'location';
    location = {
      latitude: msg.location.latitude,
      longitude: msg.location.longitude,
      name: msg.location.name || '',
      address: msg.location.address || '',
    };
    caption = location.address || location.name || `📍 ${location.latitude}, ${location.longitude}`;
  }

  const text = caption || (filename ? filename : (msg.text ? msg.text.body : (msg.type ? `[${msg.type}]` : '[Message]')));
  const lastMsgPreview = text || (isMedia ? `[${contentType}]` : '[Message]');

  // A. Customers (indexed exact lookup first, LIKE fallback only for legacy rows)
  let customerRes = await pool.query('SELECT id FROM customers WHERE phone_number = ANY($1::text[]) LIMIT 1', [variants]);
  if (customerRes.rows.length === 0 && clean10) {
    customerRes = await pool.query('SELECT id FROM customers WHERE phone_number LIKE $1 LIMIT 1', [`%${clean10}`]);
  }
  let customerId;
  if (customerRes.rows.length === 0) {
    const newCust = await pool.query('INSERT INTO customers (phone_number, name, status) VALUES ($1, $2, $3) RETURNING id', [from_number, waProfileName || 'New WhatsApp Lead', 'Lead']);
    customerId = newCust.rows[0].id;
  } else {
    customerId = customerRes.rows[0].id;
  }

  // B. Contacts (indexed exact lookup first, LIKE fallback only for legacy rows)
  let contactRes = await pool.query('SELECT id, name FROM contacts WHERE phone = ANY($1::text[]) LIMIT 1', [variants]);
  if (contactRes.rows.length === 0 && clean10) {
    contactRes = await pool.query('SELECT id, name FROM contacts WHERE phone LIKE $1 LIMIT 1', [`%${clean10}`]);
  }
  let contactId;
  if (contactRes.rows.length === 0) {
    const newCt = await pool.query(
      'INSERT INTO contacts (phone, name) VALUES ($1, $2) RETURNING id',
      [from_number, waProfileName || ('WhatsApp User ' + clean10)]
    );
    contactId = newCt.rows[0].id;
  } else {
    contactId = contactRes.rows[0].id;
  }

  // C. Conversations
  let convRes = await pool.query('SELECT id FROM conversations WHERE contact_id = $1 LIMIT 1', [contactId]);
  let conversationId;
  if (convRes.rows.length === 0) {
    const newConv = await pool.query(
      'INSERT INTO conversations (contact_id, last_message_text, last_message_at, unread_count, status) VALUES ($1, $2, NOW(), 1, $3) RETURNING id',
      [contactId, lastMsgPreview, 'open']
    );
    conversationId = newConv.rows[0].id;
  } else {
    conversationId = convRes.rows[0].id;
    await pool.query(
      'UPDATE conversations SET last_message_text = $1, last_message_at = NOW(), updated_at = NOW(), unread_count = COALESCE(unread_count, 0) + 1 WHERE id = $2',
      [lastMsgPreview, conversationId]
    );
  }

  // D. Insert message
  const msgInsertSql = `
    INSERT INTO messages (
      id, conversation_id, customer_id, sender_type, sender,
      content_type, content_text, content, media_url, message_id, status, created_at
    ) VALUES (
      gen_random_uuid(), $1, $2, 'customer', 'customer',
      $3, $4, $4, $5, $6, 'delivered', NOW()
    ) RETURNING *
  `;
  await pool.query(msgInsertSql, [conversationId, customerId, contentType, text, mediaUrl, messageId]);

  // E. Touch profile for sender phone (indexed lookup first) & mark any 12h keepalive check-in as responded
  const lowerText = (text || '').toLowerCase().trim();
  const profUpd = await pool.query(
    'UPDATE profiles SET last_whatsapp_inbound_at = NOW(), updated_at = NOW() WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])',
    [variants]
  );
  if (profUpd.rowCount === 0 && clean10) {
    await pool.query(
      'UPDATE profiles SET last_whatsapp_inbound_at = NOW(), updated_at = NOW() WHERE phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2',
      [`%${clean10}%`, `%91${clean10}%`]
    ).catch(() => {});
  }
  try { require('../services/autoBotEngine').markPulseResponded(clean10, buttonId || listId || lowerText.slice(0, 40) || msg.type); } catch (_) {}
  try { require('../services/hourlyEventEngine').acknowledgeHourlyEvent(clean10, buttonId || listId || lowerText.slice(0, 40) || msg.type); } catch (_) {}
  try { require('../services/dailyExecutionEngine').markDailyExecutionReplied(clean10, buttonId || listId || lowerText.slice(0, 40) || msg.type); } catch (_) {}
  if (!/^(?:wakeup|wake\s+up)$/i.test(lowerText)) {
    require('../services/waMissedQueueService').flushMissedQueueInOrder(clean10, from_number).catch(() => {});
  }

  // F. Auto-Replies (1-Tap WA Token / OTP Hook / Session Renewal / Help)
  const winCodeMatch = (text || '').match(/\b(WIN[A-F0-9]{6})\b/i);
  if (
    winCodeMatch ||
    lowerText === 'login' ||
    lowerText === 'web' ||
    lowerText === 'magic' ||
    lowerText === 'unlock' ||
    lowerText.includes('requesting otp') ||
    lowerText.includes('request otp') ||
    lowerText.includes('login otp') ||
    lowerText.includes('otp for login') ||
    lowerText.includes('login verification') ||
    lowerText.includes('aisology login') ||
    lowerText.includes('supro login')
  ) {
    try {
      const mobileMatch = (text || '').match(/Mobile:\s*(\d{10,12})/i);
      const extractedPhone = mobileMatch ? mobileMatch[1].replace(/\D/g, '').slice(-10) : '';
      const loginCode = winCodeMatch ? winCodeMatch[1].toUpperCase() : '';

      const authSession = await activateWhatsAppLogin({
        fromNumber: from_number,
        extractedPhone,
        loginCode,
        contactName: waProfileName,
      });
      const otp = authSession.otp;
      const otpMsg =
        `🔐 *AISOLOGY (aisology.win) 1-Tap Login Verified!*\n` +
        `_The Study of Super-Intelligence · Aishlee Technology_\n\n` +
        `✅ *Return to your Aisology App or Browser* — it is now unlocked automatically!\n` +
        `🔢 *Backup 6-Digit OTP:* *${otp}*\n` +
        `🌐 *1-Tap Open Web App:*\n👉 ${authSession.magic_url}\n\n` +
        `_(Valid for 15 minutes. Reply CLOSE anytime to lock.)_`;

      if (extractedPhone && extractedPhone.length === 10) {
        const extractedVariants = getPhoneVariants(extractedPhone);
        await pool.query(
          `UPDATE conversations SET last_message_at = NOW(), updated_at = NOW()
           WHERE contact_id IN (SELECT id FROM contacts WHERE phone = ANY($1::text[]))`,
          [extractedVariants]
        ).catch(() => {});
      }

      await sendWhatsAppMessage(from_number, otpMsg);
      if (extractedPhone && `91${extractedPhone}` !== from_number && extractedPhone !== from_number) {
        await sendWhatsAppMessage(`91${extractedPhone}`, otpMsg);
      }

      await pool.query(
        'INSERT INTO messages (id, conversation_id, customer_id, sender_type, sender, content_type, content_text, content, status, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, NOW())',
        [conversationId, customerId, 'agent', 'agent', 'text', otpMsg, otpMsg, 'sent']
      );
      await pool.query(
        'UPDATE conversations SET last_message_text = $1, last_message_at = NOW(), updated_at = NOW() WHERE id = $2',
        [otpMsg, conversationId]
      );
    } catch (otpErr) {
      console.error('[OTP AUTO-REPLY ERROR]', otpErr.message);
    }
  } else if (lowerText === 'close' || lowerText === 'logout' || lowerText === 'lock' || lowerText === 'exit web') {
    try {
      await revokeMagicSessions(clean10);
      const lockMsg = `🔒 *AISOLOGY Web & Magic Sessions Closed Safely!*\n\nSend *LOGIN* anytime to unlock again.`;
      await sendWhatsAppMessage(from_number, lockMsg);
      await pool.query(
        'INSERT INTO messages (id, conversation_id, customer_id, sender_type, sender, content_type, content_text, content, status, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, NOW())',
        [conversationId, customerId, 'agent', 'agent', 'text', lockMsg, lockMsg, 'sent']
      );
    } catch (lockErr) {
      console.error('[SESSION LOCK ERROR]', lockErr.message);
    }
  } else if (lowerText.includes('keep-alive') || lowerText.includes('24h') || lowerText.includes('renew') || lowerText.includes('daily sync') || lowerText.includes('notification window')) {
    try {
      const renewalMsg = `✅ AISOLOGY 24-Hour Active Session is renewed! 🎉\n\nYou now have full real-time access to RideO, RentO, Agro, and DriveO updates for the next 24 hours.`;
      await sendWhatsAppMessage(from_number, renewalMsg);
      await pool.query(
        'INSERT INTO messages (id, conversation_id, customer_id, sender_type, sender, content_type, content_text, content, status, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, NOW())',
        [conversationId, customerId, 'agent', 'agent', 'text', renewalMsg, renewalMsg, 'sent']
      );
      await pool.query(
        'UPDATE conversations SET last_message_text = $1, last_message_at = NOW(), updated_at = NOW() WHERE id = $2',
        [renewalMsg, conversationId]
      );
    } catch (autoErr) {
      console.error('[AUTO-REPLY ERROR]', autoErr.message);
    }
  } else if (
    !isMedia &&
    (
      lowerText === 'app' ||
      lowerText === 'apk' ||
      lowerText === 'download' ||
      lowerText === 'get app' ||
      lowerText === 'download app' ||
      lowerText === 'supro app' ||
      lowerText === 'aisology app' ||
      lowerText === 'app link' ||
      lowerText === 'install' ||
      /\b(app|apps|apk|apks|flutter|react native|mobile app|download app)\b|ஆப்|செயலி/i.test(lowerText)
    )
  ) {
    try {
      const tgBot = (process.env.TELEGRAM_BOT_USERNAME || 'Aishleetech_bot').replace(/^@/, '');
      const webAppUrl = (process.env.SUPRO_WEB_APP_URL || 'https://aisology.win').replace(/\/+$/, '');
      const apkUrl = 'https://r2.aisology.win/supro-app.apk';
      const appReply =
        `🌟 *Welcome to AISOLOGY (aisology.win)!*\n` +
        `_The Study of Super-Intelligence · by Aishlee Technology_\n` +
        `வணக்கம்${waProfileName ? ' ' + waProfileName : ''}! Use the same WhatsApp login & 4-digit PIN across Mobile App & Web App:\n\n` +
        `📱 *Download Android App (APK):*\n👉 ${apkUrl}\n` +
        `🌐 *Web App & Instant Portal:*\n👉 ${webAppUrl}/\n` +
        `📥 *Download / Install Hub:*\n👉 ${webAppUrl}/download\n` +
        `🎓 *Student 365×8 ₹0 Bot (Telegram):*\n👉 https://t.me/${tgBot}\n\n` +
        `👇 Tap *Get Login OTP* after opening the Web or Android App, or tap *Setup Profile* below:`;

      await sendInteractiveButtons(from_number, appReply, [
        { id: 'act_wa_login_otp', title: '🔐 Get Login OTP' },
        { id: 'onb_start', title: '👤 Setup Profile' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ]);
      await pool.query(
        'INSERT INTO messages (id, conversation_id, customer_id, sender_type, sender, content_type, content_text, content, status, created_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, NOW())',
        [conversationId, customerId, 'agent', 'agent', 'text', appReply, appReply, 'sent']
      );
      await pool.query(
        'UPDATE conversations SET last_message_text = $1, last_message_at = NOW(), updated_at = NOW() WHERE id = $2',
        [appReply, conversationId]
      );
    } catch (autoErr) {
      console.error('[APP AUTO-REPLY ERROR]', autoErr.message);
    }
  } else {
    await handleWhatsAppAssistant({
      from_number,
      contactName: waProfileName,
      msgType: msg.type,
      mediaId,
      text,
      buttonId,
      listId,
      location,
      referral,
      conversationId,
      customerId,
    });
  }
}

async function processWhatsAppWebhookPayload(body) {
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const valueObj = change?.value || {};
      const statuses = Array.isArray(valueObj.statuses) ? valueObj.statuses : [];
      for (const st of statuses) {
        await handleWebhookStatus(st);
      }
      const messages = Array.isArray(valueObj.messages) ? valueObj.messages : [];
      for (const msg of messages) {
        try {
          await processInboundWebhookMessage(valueObj, msg);
        } catch (msgErr) {
          console.error('[WEBHOOK MSG ERROR]', msgErr.message);
        }
      }
    }
  }
}

router.post(['/webhooks/whatsapp', '/whatsapp/webhook', '/whatsapp/webhooks'], (req, res) => {
  try {
    const body = req.body;
    if (!body || !body.object) {
      return res.sendStatus(404);
    }
    if (process.env.ENFORCE_META_SIGNATURE === 'true' && process.env.META_APP_SECRET) {
      const sig = req.headers['x-hub-signature-256'];
      if (!verifyMetaSignature(req.rawBody, sig)) {
        return res.sendStatus(401);
      }
    }
    // Acknowledge Meta immediately (<5ms) to prevent timeout retries at 10k-20k MAU
    res.status(200).send('EVENT_RECEIVED');
    setImmediate(() => {
      processWhatsAppWebhookPayload(body).catch((err) => {
        console.error('[WEBHOOK ASYNC ERROR]', err.message);
      });
    });
  } catch (error) {
    console.error('[WEBHOOK ERROR]', error);
    if (!res.headersSent) {
      res.status(500).send('Server Error');
    }
  }
});

// 8B. Facebook Lead Ads Instant Form Webhook Verification & Lead Ingestion
router.get('/webhooks/fb-leads', (req, res) => {
  const verifyToken = process.env.META_VERIFY_TOKEN || 'Aishlee';
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === verifyToken) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  return res.sendStatus(403);
});

router.post('/webhooks/fb-leads', async (req, res) => {
  try {
    const { ingestMetaLeadgenWebhook } = require('../services/fbLeadCampaignEngine');
    const results = await ingestMetaLeadgenWebhook(req.body || {});
    res.status(200).json({ status: 'success', processed: results.length, results });
  } catch (err) {
    console.error('[FB LEADS WEBHOOK ERROR]', err.message);
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 8C. Lightweight Presence Heartbeat Endpoint (/api/presence/ping)
router.post('/presence/ping', async (req, res) => {
  try {
    const body = req.body || {};
    const rawPhone = body.phone ? String(body.phone) : '';
    const { getPhoneVariants } = require('../services/geo');
    const variants = getPhoneVariants(rawPhone);
    const defaultModule = body.default_module || body.selected_module || null;
    if (variants.length === 0) {
      return res.json({ success: true, skipped: true });
    }
    await pool.query(
      `UPDATE profiles
       SET updated_at = NOW(),
           default_module = COALESCE($2, default_module)
       WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])`,
      [variants, defaultModule]
    );
    return res.json({ success: true, online: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Presence ping failed' });
  }
});

// 9. Profile Update Endpoint (/api/profile/update)
// Apple-simple: automatically links cell === whatsapp, resolves pincode/GPS geography, and syncs Family Hub
router.post('/profile/update', async (req, res) => {
  try {
    const body = req.body || {};
    const {
      userId,
      phone,
      full_name,
      upi_id,
      location,
      main_category,
      hub_category,
      gemini_api_key,
      city,
      district,
      taluk,
      village,
      state,
      country,
      pincode,
      latitude,
      longitude,
      avatar_url,
      academic_class,
      crop_or_trade,
    } = body;

    if (!userId && !phone) {
      return res.status(400).json({ error: 'User ID or Phone number is required' });
    }

    const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(-10) : null;

    // Fast path for heartbeat-only payloads from mobile apps (avoid full family/geo sync every 45s)
    const hasRichProfileUpdate =
      full_name !== undefined ||
      upi_id !== undefined ||
      location !== undefined ||
      main_category !== undefined ||
      hub_category !== undefined ||
      gemini_api_key !== undefined ||
      city !== undefined ||
      district !== undefined ||
      taluk !== undefined ||
      village !== undefined ||
      state !== undefined ||
      country !== undefined ||
      pincode !== undefined ||
      latitude !== undefined ||
      longitude !== undefined ||
      avatar_url !== undefined ||
      academic_class !== undefined ||
      crop_or_trade !== undefined;

    if (!hasRichProfileUpdate && cleanPhone && cleanPhone.length === 10) {
      const { getPhoneVariants } = require('../services/geo');
      const variants = getPhoneVariants(cleanPhone);
      const defaultModule = body.default_module || body.selected_module || null;
      const fastRes = await pool.query(
        `UPDATE profiles
         SET updated_at = NOW(),
             default_module = COALESCE($2, default_module)
         WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[])
         RETURNING id, phone, whatsapp, full_name, default_module, updated_at`,
        [variants, defaultModule]
      );
      if (fastRes.rows.length > 0) {
        return res.json({
          success: true,
          message: 'Presence heartbeat synced',
          profile: fastRes.rows[0],
        });
      }
    }

    // Always route 10-digit updates through unified Family & Citizen Registration pipeline (keeps users, profiles, families, family_members & contacts synced!)
    if (cleanPhone && cleanPhone.length === 10) {
      const setup = await quickSetupUserAndFamily({
        userId,
        phone: cleanPhone,
        full_name,
        pincode,
        latitude,
        longitude,
        full_address: body.full_address,
        pin_lock_enabled: body.pin_lock_enabled,
        hub_category: hub_category || main_category,
        main_category,
        upi_id,
        avatar_url,
        gemini_api_key,
        academic_class,
        crop_or_trade,
        default_module: body.default_module,
        selected_module: body.selected_module,
      });

      // Allow editing mode-specific details from Profile area without forcing onboarding
      const modeInputs = body.mode_inputs || body.onboarding_answers || null;
      const modeRoleHint = body.role_id || body.roleId || (modeInputs && modeInputs.role_id) || null;
      let modeSync = null;
      if ((modeInputs && typeof modeInputs === 'object') || modeRoleHint || body.shop_name || body.vehicle_type || body.vehicle_number) {
        try {
          const { switchRegisteredUserMode } = require('../services/onboardingFlowService');
          const combinedInputs = {
            ...(modeInputs && typeof modeInputs === 'object' ? modeInputs : {}),
            ...(body.shop_name ? { shop_name: body.shop_name } : {}),
            ...(body.biz_type ? { biz_type: body.biz_type } : {}),
            ...(body.vehicle_type ? { vehicle_type: body.vehicle_type } : {}),
            ...(body.vehicle_number ? { vehicle_number: body.vehicle_number } : {}),
            ...(body.primary_crop ? { primary_crop: body.primary_crop } : {}),
            ...(body.exam_goal ? { exam_goal: body.exam_goal } : {}),
            ...(academic_class ? { academic_class } : {}),
            ...(upi_id ? { upi_id } : {}),
          };
          modeSync = await switchRegisteredUserMode({
            phone: cleanPhone,
            role_id: modeRoleHint || setup?.effective_role_id || setup?.active_hub,
            hub_category: hub_category || main_category || setup?.active_hub,
            mode_inputs: combinedInputs,
            check_special_inputs: false,
          });
        } catch (_) {}
      }

      return res.json({
        success: true,
        message: 'Profile, geography & family hub synced successfully',
        ...setup,
        ...(modeSync ? { mode_sync: modeSync, onboarding_answers: modeSync.onboarding_answers } : {}),
      });
    }

    // Fallback partial update by userId or phone (always keep whatsapp = phone when missing)
    let existing = null;
    if (userId && !String(userId).startsWith('user_')) {
      const r = await pool.query('SELECT * FROM profiles WHERE id = $1 LIMIT 1', [userId]).catch(() => ({ rows: [] }));
      if (r.rows.length > 0) existing = r.rows[0];
    }
    if (!existing && cleanPhone) {
      const r = await pool.query(
        `SELECT * FROM profiles
         WHERE phone LIKE $1 OR whatsapp LIKE $1 OR phone LIKE $2 OR whatsapp LIKE $2
         ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
        [`%${cleanPhone}%`, `%91${cleanPhone}%`]
      );
      if (r.rows.length > 0) existing = r.rows[0];
    }

    if (existing) {
      const updatedRes = await pool.query(
        `UPDATE profiles
         SET full_name = COALESCE($1, full_name),
             whatsapp = COALESCE(NULLIF(whatsapp, ''), phone, $17),
             upi_id = COALESCE($2, upi_id),
             location = COALESCE($3, location),
             main_category = COALESCE($4, main_category),
             gemini_api_key = COALESCE($5, gemini_api_key),
             city = COALESCE($6, city),
             district = COALESCE($7, district),
             taluk = COALESCE($18, taluk),
             village = COALESCE($19, village),
             state = COALESCE($8, state),
             country = COALESCE($9, country),
             pincode = COALESCE($10, pincode),
             latitude = COALESCE($11, latitude),
             longitude = COALESCE($12, longitude),
             avatar_url = COALESCE($13, avatar_url),
             updated_at = NOW()
         WHERE id = $14
            OR ($15::text IS NOT NULL AND (phone LIKE $15 OR whatsapp LIKE $15 OR phone LIKE $16 OR whatsapp LIKE $16))
         RETURNING *`,
        [
          full_name !== undefined ? String(full_name).trim() : null,
          upi_id !== undefined ? String(upi_id).trim() : null,
          location !== undefined ? String(location).trim() : null,
          main_category !== undefined ? main_category : null,
          gemini_api_key !== undefined ? gemini_api_key : null,
          city !== undefined ? city : null,
          district !== undefined ? district : null,
          state !== undefined ? state : null,
          country !== undefined ? country : null,
          pincode !== undefined ? pincode : null,
          latitude !== undefined ? latitude : null,
          longitude !== undefined ? longitude : null,
          avatar_url !== undefined ? avatar_url : null,
          existing.id,
          cleanPhone ? `%${cleanPhone}%` : null,
          cleanPhone ? `%91${cleanPhone}%` : null,
          cleanPhone || null,
          taluk !== undefined ? taluk : null,
          village !== undefined ? village : null,
        ]
      );
      return res.json({
        success: true,
        message: 'Profile updated successfully',
        profile: updatedRes.rows[0] || existing,
      });
    }

    const insertRes = await pool.query(
      `INSERT INTO profiles (id, phone, whatsapp, full_name, upi_id, location, main_category, gemini_api_key, city, district, taluk, village, state, country, pincode, latitude, longitude, avatar_url, updated_at, last_whatsapp_inbound_at)
       VALUES (gen_random_uuid()::text, $1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW())
       RETURNING *`,
      [
        cleanPhone,
        full_name ? String(full_name).trim() : `User ${cleanPhone ? cleanPhone.slice(-4) : ''}`,
        upi_id || null,
        location || null,
        main_category || 'Family',
        gemini_api_key || null,
        city || null,
        district || null,
        taluk || null,
        village || null,
        state || 'Tamil Nadu',
        country || 'India',
        pincode || null,
        latitude || null,
        longitude || null,
        avatar_url || null,
      ]
    );

    return res.json({
      success: true,
      message: 'Profile created and updated successfully',
      profile: insertRes.rows[0],
    });
  } catch (err) {
    console.error('[PROFILE UPDATE ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to update profile' });
  }
});

module.exports = router;

