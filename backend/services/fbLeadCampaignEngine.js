const axios = require('axios');
const { pool } = require('../db');
const { normalizePhone, resolvePincode } = require('./geo');
const {
  quickSetupUserAndFamily,
  addFamilyMember,
  switchActiveHub,
  HUB_CONFIG,
} = require('./familyService');
const { registerOrUpdateBusiness } = require('./waBusinessDirectoryService');
const { enrollStudentExamTrack } = require('./waExamCoachingService');
const { activateWhatsAppLogin } = require('./waAuthService');
const { getStaffAuthority, normalizePincodeScope } = require('./pincodeAdminService');
const { sendWhatsAppMessage, sendInteractiveButtons } = require('./whatsapp');
const { sendSafeWakeupTemplate, compute24hWindowState } = require('./dailyExecutionEngine');

const WABA_NUMBER = process.env.WABA_PUBLIC_NUMBER || '916381029380';
const ROOT_ALL_PINCODE_ADMIN = '9486335870';

function normalizeAdRole(raw = '') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (/biz|business|shop|store|entrepreneur|startup|kirana|udyam|vendor|merchant|வணிக|கடை|தொழில்/.test(s)) return 'business';
  if (/farm|agri|agriculture|crop|tractor|kisan|mandi|paddy|விவசாய|பயிர்|டிராக்டர்/.test(s)) return 'farmer';
  if (/stud|exam|school|college|neet|jee|nda|tnpsc|upsc|tuto|testo|10th|12th|class|மாணவ|படிப்பு|தேர்வு/.test(s)) return 'student';
  if (/fam|family|household|citizen|patta|ration|petition|home|குடும்ப/.test(s)) return 'family';
  return 'unknown';
}

function roleToHub(role = '') {
  if (role === 'business') return 'entrepreneur';
  if (role === 'farmer') return 'agriculture';
  if (role === 'student') return 'student';
  return 'family';
}

/**
 * Extracts Facebook / Instagram Ad referral metadata or prefill campaign tag (e.g. FB_BIZ_606703).
 */
function detectAdAttribution({ referral = null, rawText = '' } = {}) {
  const text = String(rawText || '').trim();
  const hasMetaReferral = Boolean(referral && (referral.source_id || referral.ctwa_clid || referral.source_type === 'ad' || referral.headline || referral.source_url));
  const fbTagMatch = text.match(/^(?:fb|ad|join|reg|start_?)[\s_-]*(biz|business|shop|farmer|agri|student|exam|family|all)(?:[\s_-]+(\d{6}))?(?:\s+(.*))?$/i);

  const combinedText = [
    referral?.headline || '',
    referral?.body || '',
    fbTagMatch ? fbTagMatch[1] : text,
  ]
    .filter(Boolean)
    .join(' ');

  const detectedRole = fbTagMatch ? normalizeAdRole(fbTagMatch[1]) : normalizeAdRole(combinedText);
  const inlinePinMatch = (fbTagMatch && fbTagMatch[2]) ? [fbTagMatch[2], fbTagMatch[2]] : text.match(/\b(6\d{5})\b/);

  if (!hasMetaReferral && !fbTagMatch) {
    return {
      is_ad_arrival: false,
      lead_source: 'organic',
      intended_role: detectedRole,
      inline_pincode: inlinePinMatch ? inlinePinMatch[1] : null,
      ad_id: null,
      campaign_name: null,
      headline: null,
      body: null,
      ctwa_clid: null,
      source_url: null,
    };
  }

  return {
    is_ad_arrival: true,
    lead_source: hasMetaReferral ? 'ctwa_ad' : 'wa_deeplink',
    intended_role: detectedRole !== 'unknown' ? detectedRole : 'unknown',
    inline_pincode: inlinePinMatch ? inlinePinMatch[1] : null,
    ad_id: referral?.source_id || null,
    campaign_name: referral?.headline || (fbTagMatch ? `WA_DEEPLINK_${fbTagMatch[1].toUpperCase()}` : 'Meta Click-to-WhatsApp Ad'),
    headline: referral?.headline || null,
    body: referral?.body || null,
    ctwa_clid: referral?.ctwa_clid || null,
    source_url: referral?.source_url || null,
  };
}

async function resolveAssignedPincodeAdmin(pincode = '') {
  const cleanPin = pincode && /^\d{6}$/.test(String(pincode).trim()) ? String(pincode).trim() : '';
  if (!cleanPin) return ROOT_ALL_PINCODE_ADMIN;
  const r = await pool
    .query(
      `SELECT phone FROM public.pincode_staff_roles
       WHERE active = TRUE AND (pincode = $1 OR pincode = 'ALL')
       ORDER BY CASE WHEN pincode = $1 AND role = 'pincode_admin' THEN 1
                     WHEN pincode = $1 AND role = 'pincode_manager' THEN 2
                     ELSE 3 END
       LIMIT 1`,
      [cleanPin]
    )
    .catch(() => ({ rows: [] }));
  return r.rows[0]?.phone || ROOT_ALL_PINCODE_ADMIN;
}

async function upsertFbAdLead({
  phone,
  fullName = '',
  pincode = '',
  leadSource = 'ctwa_ad',
  adId = null,
  campaignName = null,
  headline = null,
  body = null,
  ctwaClid = null,
  sourceUrl = null,
  metaLeadgenId = null,
  intendedRole = 'unknown',
  registeredRole = null,
  funnelStage = 'clicked_ad',
  roleDetails = null,
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone is required');

  let geo = null;
  const cleanPin = pincode && /^\d{6}$/.test(String(pincode).trim()) ? String(pincode).trim() : null;
  if (cleanPin) {
    geo = await resolvePincode(cleanPin).catch(() => null);
  }
  const assignedAdmin = await resolveAssignedPincodeAdmin(cleanPin);
  const cleanIntended = normalizeAdRole(intendedRole);
  const cleanRegistered = registeredRole ? (['business', 'farmer', 'student', 'family'].includes(registeredRole) ? registeredRole : 'pending') : null;
  const isCompleted = funnelStage === 'completed_registration';

  const ins = await pool.query(
    `INSERT INTO public.fb_ad_leads (
       phone, whatsapp, full_name, pincode, district, village,
       lead_source, ad_id, campaign_name, ad_headline, ad_body, ctwa_clid, source_url, meta_leadgen_id,
       intended_role, registered_role, funnel_stage, role_details, assigned_pincode_admin,
       registered_at, updated_at
     ) VALUES ($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18, CASE WHEN $19 THEN NOW() ELSE NULL END, NOW())
     ON CONFLICT (phone) DO UPDATE SET
       full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.fb_ad_leads.full_name),
       pincode = COALESCE(EXCLUDED.pincode, public.fb_ad_leads.pincode),
       district = COALESCE(EXCLUDED.district, public.fb_ad_leads.district),
       village = COALESCE(EXCLUDED.village, public.fb_ad_leads.village),
       lead_source = CASE WHEN EXCLUDED.lead_source <> 'organic' THEN EXCLUDED.lead_source ELSE public.fb_ad_leads.lead_source END,
       ad_id = COALESCE(EXCLUDED.ad_id, public.fb_ad_leads.ad_id),
       campaign_name = COALESCE(EXCLUDED.campaign_name, public.fb_ad_leads.campaign_name),
       ad_headline = COALESCE(EXCLUDED.ad_headline, public.fb_ad_leads.ad_headline),
       ad_body = COALESCE(EXCLUDED.ad_body, public.fb_ad_leads.ad_body),
       ctwa_clid = COALESCE(EXCLUDED.ctwa_clid, public.fb_ad_leads.ctwa_clid),
       source_url = COALESCE(EXCLUDED.source_url, public.fb_ad_leads.source_url),
       meta_leadgen_id = COALESCE(EXCLUDED.meta_leadgen_id, public.fb_ad_leads.meta_leadgen_id),
       intended_role = CASE WHEN EXCLUDED.intended_role <> 'unknown' THEN EXCLUDED.intended_role ELSE public.fb_ad_leads.intended_role END,
       registered_role = COALESCE(NULLIF($15, 'pending'), public.fb_ad_leads.registered_role),
       funnel_stage = CASE
         WHEN public.fb_ad_leads.funnel_stage = 'completed_registration' AND EXCLUDED.funnel_stage <> 'completed_registration'
         THEN 'completed_registration'
         ELSE EXCLUDED.funnel_stage
       END,
       role_details = CASE
         WHEN EXCLUDED.role_details IS NOT NULL AND EXCLUDED.role_details <> '{}'::jsonb
         THEN COALESCE(public.fb_ad_leads.role_details, '{}'::jsonb) || EXCLUDED.role_details
         ELSE public.fb_ad_leads.role_details
       END,
       assigned_pincode_admin = COALESCE(EXCLUDED.assigned_pincode_admin, public.fb_ad_leads.assigned_pincode_admin),
       registered_at = COALESCE(public.fb_ad_leads.registered_at, CASE WHEN $19 THEN NOW() ELSE NULL END),
       updated_at = NOW()
     RETURNING *`,
    [
      clean10,
      fullName && !String(fullName).startsWith('WhatsApp User') ? String(fullName).trim().slice(0, 80) : null,
      cleanPin,
      geo?.district || null,
      geo?.village || null,
      leadSource || 'ctwa_ad',
      adId,
      campaignName,
      headline ? String(headline).slice(0, 180) : null,
      body ? String(body).slice(0, 300) : null,
      ctwaClid,
      sourceUrl,
      metaLeadgenId,
      cleanIntended,
      cleanRegistered || 'pending',
      funnelStage,
      JSON.stringify(roleDetails || {}),
      assignedAdmin,
      isCompleted,
    ]
  );

  // Sync CRM customers status cleanly
  await pool
    .query(
      `INSERT INTO public.customers (phone_number, name, status)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone_number) DO UPDATE SET
         name = COALESCE(NULLIF(EXCLUDED.name, ''), public.customers.name),
         status = CASE WHEN $4 THEN 'Registered' ELSE public.customers.status END`,
      [
        `91${clean10}`,
        fullName && !String(fullName).startsWith('WhatsApp User') ? String(fullName).trim() : `Citizen ${clean10.slice(-4)}`,
        isCompleted ? 'Registered' : 'Ad Lead',
        isCompleted,
      ]
    )
    .catch(() => {});

  return ins.rows[0];
}

/**
 * Completes Role-Specific Registration from Facebook Lead / WhatsApp Onboarding (Business / Farmer / Student / Family),
 * classifies under Pincode, issues 1-Tap Magic Web Login, and notifies assigned Pincode Admin.
 */
async function completeRoleRegistrationFromLead({
  phone,
  fullName = '',
  contactName = '',
  pincode = '',
  role = 'family',
  detailsText = '',
  board = 'TNSB',
  extraFields = {},
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone required');

  const normRole = ['business', 'farmer', 'student', 'family'].includes(normalizeAdRole(role))
    ? normalizeAdRole(role)
    : 'family';
  const hubKey = roleToHub(normRole);
  const cleanPin = pincode && /^\d{6}$/.test(String(pincode).trim()) ? String(pincode).trim() : undefined;
  const displayName =
    fullName && !String(fullName).startsWith('WhatsApp User')
      ? String(fullName).trim()
      : contactName && !String(contactName).startsWith('WhatsApp User')
        ? String(contactName).trim()
        : `Citizen ${clean10.slice(-4)}`;

  let hubData = await quickSetupUserAndFamily({
    phone: clean10,
    full_name: displayName,
    pincode: cleanPin,
    hub_category: hubKey,
    markWhatsappInbound: true,
  });

  const finalPin = hubData?.geo?.pincode || cleanPin || null;
  let roleSummaryText = '';
  let storedDetails = { ...extraFields };

  if (normRole === 'business') {
    // Parse "Shop Name | Category/Items | UPI" or single text Shop Name
    const parts = String(detailsText || '').split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
    const shopName = extraFields.shop_name || parts[0] || `${displayName} Enterprises`;
    const upiCandidate = [extraFields.upi_id, parts[2], parts[1]].find((x) => x && x.includes('@')) || '';
    const services =
      extraFields.services_offered ||
      (parts[1] && !parts[1].includes('@') ? parts[1] : 'Local Store & Direct WhatsApp Orders');

    const biz = await registerOrUpdateBusiness({
      phone: clean10,
      owner_name: displayName,
      shop_name: shopName,
      category: services,
      services_offered: services,
      upi_id: upiCandidate || `${clean10}@upi`,
      pincode: finalPin || '',
    });
    storedDetails = { shop_name: biz.shop_name, services_offered: biz.services_offered, upi_id: biz.upi_id };
    roleSummaryText = `🏪 *Business Live:* *${biz.shop_name}*\n🛍️ ${biz.services_offered}\n💳 Shop UPI: \`${biz.upi_id}\``;
  } else if (normRole === 'farmer') {
    const cropInfo = String(detailsText || extraFields.crop || 'Paddy & Mixed Crops').trim().slice(0, 80);
    await addFamilyMember({
      head_phone: clean10,
      member_name: displayName,
      hub_category: 'agriculture',
      relation: 'head',
      crop_or_trade: cropInfo,
    }).catch(() => {});
    await switchActiveHub(clean10, 'agriculture').catch(() => {});
    storedDetails = { crop_or_trade: cropInfo };
    roleSummaryText = `🌾 *Farmer Profile Active:* ${cropInfo}\n🚜 Unlocked: Leaf Photo Doctor, Mandi Rates & Local RentO Tractors`;
  } else if (normRole === 'student') {
    const trackInput = String(detailsText || extraFields.academic_class || '10th TNSB').trim().slice(0, 60);
    const stuProfile = await enrollStudentExamTrack({
      phone: clean10,
      trackInput,
      board,
      full_name: displayName,
    });
    await addFamilyMember({
      head_phone: clean10,
      member_name: displayName,
      hub_category: 'student',
      relation: 'student',
      academic_class: `${stuProfile.academic_class} (${stuProfile.school_board})`,
    }).catch(() => {});
    await switchActiveHub(clean10, 'student').catch(() => {});
    storedDetails = {
      academic_class: stuProfile.academic_class,
      school_board: stuProfile.school_board,
      track_label: stuProfile.track?.label,
    };
    roleSummaryText = `🎓 *Student Enrolled:* *${stuProfile.track?.label || stuProfile.academic_class}* (${stuProfile.school_board})\n📚 Unlocked: 30,145+ TestO Mocks, Tuto Daily Lesson & Photo Math AI`;
  } else {
    await switchActiveHub(clean10, 'family').catch(() => {});
    roleSummaryText = `🏠 *Family & Civic Hub Active!*\n📜 Unlocked: 10 TNeGA Fee Shields, Collector/MLA Petitions, Budget Tracker & Local Shops`;
  }

  hubData = await quickSetupUserAndFamily({
    phone: clean10,
    pincode: finalPin,
    hub_category: hubKey,
  }).catch(() => hubData);

  const lead = await upsertFbAdLead({
    phone: clean10,
    fullName: displayName,
    pincode: finalPin || '',
    intendedRole: normRole,
    registeredRole: normRole,
    funnelStage: 'completed_registration',
    roleDetails: storedDetails,
  });

  const magicSession = await activateWhatsAppLogin({
    fromNumber: clean10,
    contactName: displayName,
  }).catch(() => null);

  return {
    lead,
    role: normRole,
    hub_key: hubKey,
    hub_data: hubData,
    role_summary_text: roleSummaryText,
    magic_url: magicSession?.magic_url || 'https://crm.aisology.win/',
    otp: magicSession?.otp || null,
  };
}

/**
 * Generates Ready-to-Use Click-to-WhatsApp Ad URLs & Lead Form Webhook details for Facebook Ads Manager.
 */
function buildFacebookCampaignLinks(defaultPincode = '606703') {
  const pin = /^\d{6}$/.test(String(defaultPincode || '').trim()) ? String(defaultPincode).trim() : '606703';
  return {
    waba_number: `+${WABA_NUMBER}`,
    ctwa_webhook_url: 'https://api.aisology.win/api/webhooks/whatsapp',
    fb_leadgen_webhook_url: 'https://api.aisology.win/api/webhooks/fb-leads',
    manual_ingest_endpoint: 'https://api.aisology.win/api/360/leads/fb-ingest',
    campaigns: [
      {
        id: 'fb_business',
        role: 'business',
        title: '🏪 Facebook Ad — Business / Shop Owners (0% Commission + UPI QR)',
        ad_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_BIZ`,
        pincode_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_BIZ_${pin}`,
        suggested_cta: 'Message on WhatsApp',
      },
      {
        id: 'fb_farmer',
        role: 'farmer',
        title: '🌾 Facebook Ad — Farmers (Leaf Photo AI + Mandi + RentO Tractor)',
        ad_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_FARMER`,
        pincode_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_FARMER_${pin}`,
        suggested_cta: 'Send Message',
      },
      {
        id: 'fb_student',
        role: 'student',
        title: '🎓 Facebook Ad — Students & Parents (KG–12th, NEET, TNPSC, UPSC)',
        ad_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_STUDENT`,
        pincode_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_STUDENT_${pin}`,
        suggested_cta: 'Start Learning',
      },
      {
        id: 'fb_family',
        role: 'family',
        title: '🏠 Facebook Ad — TN Families (Patta/Ration e-Sevai Shield & Budget)',
        ad_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_FAMILY`,
        pincode_deeplink: `https://wa.me/${WABA_NUMBER}?text=FB_FAMILY_${pin}`,
        suggested_cta: 'Join Pincode Hub',
      },
    ],
  };
}

/**
 * Ingests a structured Facebook Lead (from Instant Lead Form, CSV, CRM, or Meta Webhook) directly into DB + WhatsApp!
 */
async function ingestDirectFbLead({
  phone,
  full_name = '',
  pincode = '',
  role = 'unknown',
  ad_id = null,
  campaign_name = 'Facebook Lead Ad',
  meta_leadgen_id = null,
  details_text = '',
  send_whatsapp = true,
} = {}) {
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit phone number required');

  const normRole = normalizeAdRole(role);
  const cleanPin = pincode && /^\d{6}$/.test(String(pincode).trim()) ? String(pincode).trim() : '';

  const hubData = await quickSetupUserAndFamily({
    phone: clean10,
    full_name: full_name || undefined,
    pincode: cleanPin || undefined,
    hub_category: normRole !== 'unknown' ? roleToHub(normRole) : 'family',
    markWhatsappInbound: false,
  });

  const stage = cleanPin && normRole !== 'unknown' ? 'role_selected' : cleanPin ? 'pincode_pinned' : 'clicked_ad';
  const lead = await upsertFbAdLead({
    phone: clean10,
    fullName: full_name,
    pincode: cleanPin || hubData?.geo?.pincode || '',
    leadSource: 'fb_lead_form',
    adId: ad_id,
    campaignName: campaign_name,
    metaLeadgenId: meta_leadgen_id,
    intendedRole: normRole,
    funnelStage: stage,
    roleDetails: details_text ? { initial_note: details_text } : {},
  });

  // If complete details provided up-front, finalize immediately
  let completed = null;
  if (cleanPin && normRole !== 'unknown' && details_text) {
    completed = await completeRoleRegistrationFromLead({
      phone: clean10,
      fullName: full_name,
      pincode: cleanPin,
      role: normRole,
      detailsText: details_text,
    }).catch(() => null);
  }

  let waDispatch = { attempted: false, sent: false };
  if (send_whatsapp) {
    const win = compute24hWindowState(hubData?.profile?.last_whatsapp_inbound_at);
    const waTarget = hubData?.profile?.whatsapp || `91${clean10}`;
    if (win.is_active_24h) {
      const msg =
        `👋 *Welcome ${full_name || 'to AISOLOGY'}!*\n` +
        `Got your Facebook registration request${cleanPin ? ` for Pincode *${cleanPin}*` : ''}.\n\n` +
        `Tap your role below to activate all services + instant Web App login:`;
      const out = await sendInteractiveButtons(waTarget, msg, [
        { id: 'onb_role_business', title: '🏪 Business / Shop' },
        { id: 'onb_role_farmer', title: '🌾 Farmer / Agri' },
        { id: 'onb_role_student', title: '🎓 Student / Exam' },
      ]).catch(() => ({ success: false }));
      waDispatch = { attempted: true, channel: 'interactive_24h', sent: Boolean(out?.success) };
    } else {
      const out = await sendSafeWakeupTemplate(waTarget, {
        full_name,
        pincode: cleanPin || '606703',
        active_hub: normRole !== 'unknown' ? roleToHub(normRole) : 'family',
      }).catch(() => ({ success: false }));
      waDispatch = { attempted: true, channel: 'template_utility', template: out?.templateName, sent: Boolean(out?.success) };
    }
  }

  return {
    lead: completed?.lead || lead,
    completed_registration: Boolean(completed),
    wa_dispatch: waDispatch,
  };
}

/**
 * Processes raw Meta Page LeadGen Webhook (`entry[].changes[].field === 'leadgen'`) by pulling fields from Graph API
 * or handling already-flattened test payloads.
 */
async function ingestMetaLeadgenWebhook(payload = {}) {
  const results = [];
  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const ch of changes) {
      if (ch.field !== 'leadgen') continue;
      const val = ch.value || {};
      const leadgenId = val.leadgen_id;
      const pageToken = process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN;

      let parsedFields = {};
      if (leadgenId && pageToken) {
        try {
          const gRes = await axios.get(`https://graph.facebook.com/v21.0/${leadgenId}?fields=field_data,ad_id,ad_name,campaign_name,form_id`, {
            headers: { Authorization: `Bearer ${pageToken}` },
            timeout: 10000,
          });
          for (const fd of gRes.data?.field_data || []) {
            const k = String(fd.name || '').toLowerCase();
            const v = Array.isArray(fd.values) ? fd.values[0] : '';
            if (k.includes('phone') || k.includes('mobile') || k.includes('whatsapp')) parsedFields.phone = v;
            else if (k.includes('name')) parsedFields.full_name = v;
            else if (k.includes('pin') || k.includes('zip') || k.includes('postal')) parsedFields.pincode = v;
            else if (k.includes('role') || k.includes('category') || k.includes('interest') || k.includes('type')) parsedFields.role = v;
          }
          parsedFields.ad_id = gRes.data?.ad_id || val.ad_id || null;
          parsedFields.campaign_name = gRes.data?.campaign_name || gRes.data?.ad_name || 'Facebook Lead Form';
        } catch (err) {
          console.warn('[META LEADGEN FETCH WARN]', err.response?.data || err.message);
        }
      }

      const finalPhone = parsedFields.phone || val.phone || payload.phone;
      if (finalPhone) {
        const ingested = await ingestDirectFbLead({
          phone: finalPhone,
          full_name: parsedFields.full_name || val.full_name || '',
          pincode: parsedFields.pincode || val.pincode || '',
          role: parsedFields.role || val.role || 'unknown',
          ad_id: parsedFields.ad_id || val.ad_id || null,
          campaign_name: parsedFields.campaign_name || val.campaign_name || 'Facebook Lead Form',
          meta_leadgen_id: leadgenId ? String(leadgenId) : null,
          send_whatsapp: true,
        }).catch((e) => ({ error: e.message }));
        results.push(ingested);
      }
    }
  }

  // Fallback for direct flattened JSON webhooks
  if (entries.length === 0 && payload.phone) {
    const ingested = await ingestDirectFbLead(payload);
    results.push(ingested);
  }

  return results;
}

/**
 * Role-enforced Pincode & Campaign Funnel Analytics for App Admin (9486335870) and Pincode Admins.
 */
async function getAdminFbLeadsFunnel({ actorPhone, pincode = '' } = {}) {
  const authority = await getStaffAuthority(actorPhone);
  if (!authority.is_staff) throw new Error('Staff or Admin login required');

  const targetPin = pincode ? normalizePincodeScope(pincode) : authority.is_app_admin ? 'ALL' : authority.managed_pincodes[0];
  if (targetPin !== 'ALL' && !authority.is_app_admin && !authority.managed_pincodes.includes(targetPin)) {
    throw new Error(`Not authorized for pincode ${targetPin}`);
  }

  const scopeArray = authority.is_app_admin ? null : authority.managed_pincodes;
  const whereClause = targetPin === 'ALL' ? `($1::text[] IS NULL OR pincode = ANY($1::text[]))` : `pincode = $2::text`;
  const params = targetPin === 'ALL' ? [scopeArray] : [scopeArray, targetPin];

  const [totalsRes, byPinRes, byCampRes, leadsRes] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) AS total_leads,
         COUNT(*) FILTER (WHERE pincode ~ '^\\d{6}$') AS pincode_pinned_cnt,
         COUNT(*) FILTER (WHERE funnel_stage = 'completed_registration') AS completed_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'business' OR intended_role = 'business') AS business_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'farmer' OR intended_role = 'farmer') AS farmer_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'student' OR intended_role = 'student') AS student_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'family' OR intended_role = 'family') AS family_cnt
       FROM public.fb_ad_leads
       WHERE ${whereClause}`,
      params
    ),
    pool.query(
      `SELECT
         COALESCE(NULLIF(pincode, ''), 'UNPINNED') AS pincode,
         COALESCE(MAX(district), 'Tamil Nadu') AS district,
         COUNT(*) AS total_leads,
         COUNT(*) FILTER (WHERE funnel_stage = 'completed_registration') AS completed_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'business') AS business_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'farmer') AS farmer_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'student') AS student_cnt,
         COUNT(*) FILTER (WHERE registered_role = 'family') AS family_cnt
       FROM public.fb_ad_leads
       WHERE ${whereClause}
       GROUP BY COALESCE(NULLIF(pincode, ''), 'UNPINNED')
       ORDER BY total_leads DESC LIMIT 25`,
      params
    ),
    pool.query(
      `SELECT
         COALESCE(NULLIF(campaign_name, ''), lead_source) AS campaign_name,
         lead_source,
         COUNT(*) AS leads_cnt,
         COUNT(*) FILTER (WHERE funnel_stage = 'completed_registration') AS completed_cnt
       FROM public.fb_ad_leads
       WHERE ${whereClause}
       GROUP BY COALESCE(NULLIF(campaign_name, ''), lead_source), lead_source
       ORDER BY leads_cnt DESC LIMIT 15`,
      params
    ),
    pool.query(
      `SELECT id, phone, full_name, pincode, district, village, lead_source, campaign_name, ad_headline,
              intended_role, registered_role, funnel_stage, role_details, assigned_pincode_admin, created_at, registered_at
       FROM public.fb_ad_leads
       WHERE ${whereClause}
       ORDER BY updated_at DESC LIMIT 40`,
      params
    ),
  ]);

  return {
    authority,
    selected_pincode: targetPin,
    totals: totalsRes.rows[0] || {},
    by_pincode: byPinRes.rows || [],
    by_campaign: byCampRes.rows || [],
    recent_leads: leadsRes.rows || [],
  };
}

module.exports = {
  normalizeAdRole,
  detectAdAttribution,
  upsertFbAdLead,
  completeRoleRegistrationFromLead,
  buildFacebookCampaignLinks,
  ingestDirectFbLead,
  ingestMetaLeadgenWebhook,
  getAdminFbLeadsFunnel,
};
