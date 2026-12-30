const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { sendWhatsAppMessage, sendInteractiveButtons } = require('./whatsapp');
const {
  HOURLY_FAMILY_BLUEPRINT,
  getIstNowParts,
  syncFamilyHourlyPlan,
  getFamilyHourlySchedule,
  updateHourlyMode,
  sendHourlyEventForPhone,
} = require('./hourlyEventEngine');
const { getStaffAuthority, normalizePincodeScope } = require('./pincodeAdminService');

const WINDOW_24H_SAFETY_MS = (23 * 60 + 40) * 60 * 1000;

const DAILY_PLAN_MODES = {
  smart_4slots: {
    key: 'smart_4slots',
    label: 'Peak Smart (4+ Role Slots)',
    description: '8 AM, 12 PM, 5 PM, 8 PM + role-specific hours for Students, Farmers & Shops',
  },
  morning_evening: {
    key: 'morning_evening',
    label: 'Light 2X (Morning & Evening)',
    description: '08:00 AM Kickoff + 08:00 PM Family Tally + custom reminders only',
  },
  hourly_all: {
    key: 'hourly_all',
    label: 'Full Hourly (6 AM–10 PM)',
    description: 'All 17 hourly checkpoints + custom family events',
  },
  paused: {
    key: 'paused',
    label: 'Paused / Manual Only',
    description: 'Automated daily dispatches paused; WhatsApp AI responds anytime you message',
  },
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQuietHour(istHour, quietStart = 22, quietEnd = 6) {
  const hr = Number(istHour);
  const qs = Number.isInteger(Number(quietStart)) ? Number(quietStart) : 22;
  const qe = Number.isInteger(Number(quietEnd)) ? Number(quietEnd) : 6;
  if (qs === qe) return false;
  if (qs > qe) {
    // Default qs=22, qe=6 -> hour 22 runs "Goodnight", so strictly >22 or <6 (23..5) are silent
    return hr > qs || hr < qe;
  }
  return hr >= qs && hr < qe;
}

function compute24hWindowState(lastInboundAt) {
  if (!lastInboundAt) {
    return { is_active_24h: false, seconds_remaining: 0, hours_since_inbound: null };
  }
  const ts = new Date(lastInboundAt).getTime();
  if (!Number.isFinite(ts)) {
    return { is_active_24h: false, seconds_remaining: 0, hours_since_inbound: null };
  }
  const ageMs = Math.max(0, Date.now() - ts);
  const remainingSec = Math.max(0, Math.round((WINDOW_24H_SAFETY_MS - ageMs) / 1000));
  return {
    is_active_24h: ageMs <= WINDOW_24H_SAFETY_MS,
    seconds_remaining: remainingSec,
    hours_since_inbound: Math.round((ageMs / 3600000) * 10) / 10,
  };
}

function getDefaultMetaErrorCode(errObj) {
  if (!errObj) return null;
  if (typeof errObj === 'object') {
    if (errObj?.error?.code) return String(errObj.error.code);
    if (errObj?.code) return String(errObj.code);
  }
  const s = String(errObj);
  const m = s.match(/\b(13\d{4})\b/);
  return m ? m[1] : null;
}

async function upsertExecutionLog({
  execDateIst,
  istHour,
  slotKey,
  phone,
  pincode,
  hubScope = 'family',
  planMode = 'smart_4slots',
  channel = 'interactive_24h',
  templateName = null,
  metaMessageId = null,
  deliveryStatus = 'sent',
  errorCode = null,
  errorDetail = null,
  overwriteOnConflict = true,
}) {
  if (!overwriteOnConflict) {
    await pool.query(
      `INSERT INTO public.wa_daily_executions (
         exec_date_ist, ist_hour, slot_key, phone, pincode, hub_scope, plan_mode,
         channel, template_name, meta_message_id, delivery_status, error_code, error_detail
       ) VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (phone, exec_date_ist, slot_key) DO NOTHING`,
      [
        execDateIst,
        Number(istHour),
        slotKey,
        phone,
        pincode || null,
        hubScope || 'family',
        planMode || 'smart_4slots',
        channel,
        templateName,
        metaMessageId,
        deliveryStatus,
        errorCode,
        errorDetail ? String(errorDetail).slice(0, 400) : null,
      ]
    ).catch(() => {});
    return;
  }

  await pool.query(
    `INSERT INTO public.wa_daily_executions (
       exec_date_ist, ist_hour, slot_key, phone, pincode, hub_scope, plan_mode,
       channel, template_name, meta_message_id, delivery_status, error_code, error_detail, dispatched_at
     ) VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
     ON CONFLICT (phone, exec_date_ist, slot_key) DO UPDATE SET
       ist_hour = EXCLUDED.ist_hour,
       pincode = COALESCE(EXCLUDED.pincode, wa_daily_executions.pincode),
       channel = EXCLUDED.channel,
       template_name = COALESCE(EXCLUDED.template_name, wa_daily_executions.template_name),
       meta_message_id = COALESCE(EXCLUDED.meta_message_id, wa_daily_executions.meta_message_id),
       delivery_status = EXCLUDED.delivery_status,
       error_code = EXCLUDED.error_code,
       error_detail = EXCLUDED.error_detail,
       dispatched_at = NOW()`,
    [
      execDateIst,
      Number(istHour),
      slotKey,
      phone,
      pincode || null,
      hubScope || 'family',
      planMode || 'smart_4slots',
      channel,
      templateName,
      metaMessageId,
      deliveryStatus,
      errorCode,
      errorDetail ? String(errorDetail).slice(0, 400) : null,
    ]
  ).catch(() => {});
}

/**
 * Syncs Meta WhatsApp webhook delivery receipts (`sent` | `delivered` | `read` | `failed`) into `wa_daily_executions`.
 */
async function trackMetaWebhookStatusUpdate({ metaMessageId, status, errorCode = null, errorDetail = null } = {}) {
  if (!metaMessageId || !status) return false;
  const st = String(status).toLowerCase();
  if (!['sent', 'delivered', 'read', 'failed'].includes(st)) return false;
  try {
    const res = await pool.query(
      `UPDATE public.wa_daily_executions
       SET delivery_status = CASE WHEN delivery_status = 'replied' THEN 'replied' ELSE $2 END,
           delivered_at = CASE WHEN $2 IN ('delivered', 'read') AND delivered_at IS NULL THEN NOW() ELSE delivered_at END,
           read_at = CASE WHEN $2 = 'read' AND read_at IS NULL THEN NOW() ELSE read_at END,
           error_code = COALESCE($3, error_code),
           error_detail = COALESCE($4, error_detail)
       WHERE meta_message_id = $1
       RETURNING id`,
      [metaMessageId, st, errorCode ? String(errorCode).slice(0, 40) : null, errorDetail ? String(errorDetail).slice(0, 400) : null]
    );
    return res.rowCount > 0;
  } catch (_) {
    return false;
  }
}

/**
 * Marks today's most recent un-replied daily execution row for a phone as `replied` on inbound user action.
 */
async function markDailyExecutionReplied(rawPhone, actionTag = 'reply') {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return false;
  const { eventDateIst } = getIstNowParts();
  try {
    const r = await pool.query(
      `WITH latest AS (
         SELECT id FROM public.wa_daily_executions
         WHERE phone = $1 AND exec_date_ist = $2::date AND replied_at IS NULL AND delivery_status IN ('sent', 'delivered', 'read')
         ORDER BY dispatched_at DESC LIMIT 1
       )
       UPDATE public.wa_daily_executions e
       SET delivery_status = 'replied',
           replied_action = $3,
           replied_at = NOW()
       FROM latest WHERE e.id = latest.id
       RETURNING e.id`,
      [clean10, eventDateIst, String(actionTag || 'reply').slice(0, 60)]
    );
    return r.rowCount > 0;
  } catch (_) {
    return false;
  }
}

/**
 * Sends a compliant Meta Approved Utility Template to re-open an expired 24-hour customer service window.
 */
async function sendSafeWakeupTemplate(targetWa, userRow = {}) {
  const customTpl = process.env.META_DAILY_WAKEUP_TEMPLATE || '';
  const pin = userRow.pincode && /^\d{6}$/.test(userRow.pincode) ? userRow.pincode : '606703';
  const topic = `${userRow.active_hub === 'student' ? 'Student TestO & Lesson' : userRow.active_hub === 'entrepreneur' ? 'Shop Khata & Orders' : userRow.active_hub === 'agriculture' ? 'Mandi & Farm Advisory' : 'Family Daily AISOLOGY Update'}`;

  if (customTpl) {
    const lang = process.env.META_DAILY_WAKEUP_TEMPLATE_LANG || 'en';
    const out = await sendWhatsAppMessage(targetWa, '', {
      templateName: customTpl,
      templateLang: lang,
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: String(userRow.full_name || 'Citizen').slice(0, 40) },
            { type: 'text', text: pin },
          ],
        },
      ],
    });
    return { ...out, templateName: customTpl };
  }

  // Fallback to WABA's already-APPROVED Utility template `service_request_alert` (en)
  const out = await sendWhatsAppMessage(targetWa, '', {
    templateName: 'service_request_alert',
    templateLang: 'en',
    components: [
      {
        type: 'body',
        parameters: [
          { type: 'text', text: topic.slice(0, 60) },
          { type: 'text', text: pin },
        ],
      },
    ],
  });
  return { ...out, templateName: 'service_request_alert' };
}

async function getUserDailyExecutionPlan(rawPhone) {
  const { clean10 } = normalizePhone(rawPhone);
  if (!clean10) return null;

  const { istHour, eventDateIst, timeStr } = getIstNowParts();
  const [sched, profRes, execRes, remRes, stuRes] = await Promise.all([
    getFamilyHourlySchedule(clean10).catch(() => null),
    pool
      .query(
        `SELECT phone, whatsapp, full_name, pincode, district, village, active_hub,
                wa_hourly_mode, wa_pulse_enabled, wa_pulse_interval_hours,
                wa_quiet_start, wa_quiet_end, wa_preferred_lang,
                wa_template_wakeup_enabled, wa_last_template_wakeup_at,
                last_whatsapp_inbound_at, last_wa_checkin_sent_at, wa_last_daily_exec_at
         FROM public.profiles WHERE phone = $1 OR whatsapp = $1 LIMIT 1`,
        [clean10]
      )
      .catch(() => ({ rows: [] })),
    pool
      .query(
        `SELECT slot_key, ist_hour, hub_scope, channel, template_name, delivery_status, error_code, replied_action, dispatched_at, delivered_at, replied_at
         FROM public.wa_daily_executions
         WHERE phone = $1 AND exec_date_ist = $2::date
         ORDER BY ist_hour ASC, dispatched_at DESC`,
        [clean10, eventDateIst]
      )
      .catch(() => ({ rows: [] })),
    pool
      .query(
        `SELECT COUNT(*) FILTER (WHERE completed = FALSE) AS pending_reminders,
                COUNT(*) FILTER (WHERE completed = TRUE AND created_at >= CURRENT_DATE) AS done_today
         FROM public.family_reminders WHERE phone = $1`,
        [clean10]
      )
      .catch(() => ({ rows: [{ pending_reminders: 0, done_today: 0 }] })),
    pool
      .query(
        `SELECT academic_class, school_board, exam_target, tests_taken, lms_days_completed
         FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`,
        [clean10]
      )
      .catch(() => ({ rows: [] })),
  ]);

  const prof = profRes.rows[0] || {};
  const win = compute24hWindowState(prof.last_whatsapp_inbound_at);
  const mode = prof.wa_hourly_mode || sched?.mode || 'smart_4slots';
  const modeMeta = DAILY_PLAN_MODES[mode] || DAILY_PLAN_MODES.smart_4slots;
  const activeSlots = (sched?.events || []).filter((e) => e.enabled);
  const executedSlots = execRes.rows || [];

  return {
    phone: clean10,
    full_name: prof.full_name || clean10,
    pincode: prof.pincode || null,
    district: prof.district || null,
    village: prof.village || null,
    active_hub: prof.active_hub || 'family',
    event_date_ist: eventDateIst,
    current_ist_hour: istHour,
    current_ist_time: timeStr,
    mode,
    mode_meta: modeMeta,
    available_modes: Object.values(DAILY_PLAN_MODES),
    window_24h: win,
    quiet_hours: {
      start_ist: prof.wa_quiet_start ?? 22,
      end_ist: prof.wa_quiet_end ?? 6,
      currently_quiet: isQuietHour(istHour, prof.wa_quiet_start ?? 22, prof.wa_quiet_end ?? 6),
    },
    preferred_lang: prof.wa_preferred_lang || 'bi',
    template_wakeup_enabled: prof.wa_template_wakeup_enabled !== false,
    enabled_slots_count: activeSlots.length,
    total_slots_count: (sched?.events || []).length || HOURLY_FAMILY_BLUEPRINT.length,
    active_slots: activeSlots,
    today_executions: executedSlots,
    today_tasks: {
      pending_reminders: Number(remRes.rows[0]?.pending_reminders || 0),
      student_profile: stuRes.rows[0] || null,
      location_pinned: Boolean(prof.pincode && /^\d{6}$/.test(prof.pincode)),
    },
  };
}

async function updateUserDailyPlanConfig({
  phone,
  mode,
  quiet_start,
  quiet_end,
  preferred_lang,
  template_wakeup_enabled,
} = {}) {
  const { clean10 } = normalizePhone(phone);
  if (!clean10) throw new Error('Valid 10-digit phone required');

  if (mode) {
    await updateHourlyMode(clean10, mode);
  } else {
    await syncFamilyHourlyPlan(clean10);
  }

  const qStart = quiet_start !== undefined ? Math.max(0, Math.min(23, Number(quiet_start))) : null;
  const qEnd = quiet_end !== undefined ? Math.max(0, Math.min(23, Number(quiet_end))) : null;
  const lang = preferred_lang && ['bi', 'en', 'ta'].includes(String(preferred_lang).toLowerCase()) ? String(preferred_lang).toLowerCase() : null;
  const tplEn = typeof template_wakeup_enabled === 'boolean' ? template_wakeup_enabled : null;

  await pool.query(
    `UPDATE public.profiles
     SET wa_quiet_start = COALESCE($2, wa_quiet_start),
         wa_quiet_end = COALESCE($3, wa_quiet_end),
         wa_preferred_lang = COALESCE($4, wa_preferred_lang),
         wa_template_wakeup_enabled = COALESCE($5, wa_template_wakeup_enabled),
         updated_at = NOW()
     WHERE phone = $1 OR whatsapp = $1`,
    [clean10, qStart, qEnd, lang, tplEn]
  );

  return getUserDailyExecutionPlan(clean10);
}

/**
 * Generates & optionally sends Daily Pincode Operations Digests to active Staff (9486335870 AdmRAJA & Pincode Admins).
 */
async function dispatchAdminDailyDigests({
  eventDateIst,
  istHour,
  pincodeScope = 'ALL',
  dryRun = false,
  forceResend = false,
} = {}) {
  const slotKey = `admin_digest_${String(istHour).padStart(2, '0')}`;
  const staffRes = await pool.query(
    `SELECT DISTINCT ON (sr.phone)
            sr.phone, sr.role, sr.pincode AS scope_pin, sr.display_name,
            COALESCE(NULLIF(p.whatsapp, ''), sr.phone) AS target_wa,
            p.last_whatsapp_inbound_at
     FROM public.pincode_staff_roles sr
     LEFT JOIN public.profiles p ON (p.phone = sr.phone OR p.whatsapp = sr.phone)
     WHERE sr.active = TRUE
       AND ($1::text = 'ALL' OR sr.pincode = 'ALL' OR sr.pincode = $1)
     ORDER BY sr.phone, CASE sr.role WHEN 'app_admin' THEN 1 WHEN 'pincode_admin' THEN 2 ELSE 3 END`,
    [pincodeScope]
  );

  let sent = 0;
  let skipped = 0;

  for (const st of staffRes.rows) {
    const win = compute24hWindowState(st.last_whatsapp_inbound_at);
    if (!forceResend) {
      const dup = await pool.query(
        `SELECT id FROM public.wa_daily_executions WHERE phone = $1 AND exec_date_ist = $2::date AND slot_key = $3 LIMIT 1`,
        [st.phone, eventDateIst, slotKey]
      );
      if (dup.rows.length > 0) {
        skipped += 1;
        continue;
      }
    }
    if (!win.is_active_24h) {
      skipped += 1;
      continue;
    }

    const pinClause = st.role === 'app_admin' || st.scope_pin === 'ALL' ? '' : `WHERE pincode = '${String(st.scope_pin).replace(/\D/g, '')}'`;
    const execPinClause =
      st.role === 'app_admin' || st.scope_pin === 'ALL'
        ? `WHERE exec_date_ist = $1::date`
        : `WHERE exec_date_ist = $1::date AND pincode = '${String(st.scope_pin).replace(/\D/g, '')}'`;

    const [uStats, eStats] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) AS total_users,
                COUNT(*) FILTER (WHERE last_whatsapp_inbound_at >= NOW() - INTERVAL '23 hours 40 minutes') AS active_24h,
                COUNT(*) FILTER (WHERE COALESCE(wa_hourly_mode, 'smart_4slots') = 'paused') AS paused_users
         FROM public.profiles ${pinClause}`
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE delivery_status IN ('sent','delivered','read','replied')) AS sent_ok,
                COUNT(*) FILTER (WHERE delivery_status = 'replied') AS replied_cnt,
                COUNT(*) FILTER (WHERE delivery_status = 'skipped_outside_24h') AS dormant_cnt
         FROM public.wa_daily_executions ${execPinClause}`,
        [eventDateIst]
      ),
    ]);

    const u = uStats.rows[0] || {};
    const e = eStats.rows[0] || {};
    const msg =
      `🛡️ *AISOLOGY Daily User-Base Digest (${String(istHour).padStart(2, '0')}:00 IST)*\n` +
      `👤 *${st.display_name || st.phone}* • Scope: *${st.scope_pin}*\n\n` +
      `👥 *User Base:* *${u.total_users || 0}* registered • *${u.active_24h || 0}* in 24h WA window • ${u.paused_users || 0} paused\n` +
      `⚡ *Today's Executions:* *${e.sent_ok || 0}* sent • *${e.replied_cnt || 0}* replied • *${e.dormant_cnt || 0}* outside 24h\n\n` +
      `_Reply *DAILY EXEC* for pincode scorecard or *RUN DAILY ALL* to dispatch due cards._`;

    if (dryRun) {
      sent += 1;
      continue;
    }

    const out = await sendInteractiveButtons(st.target_wa, msg, [
      { id: 'adm_daily_report', title: '📊 Daily Exec' },
      { id: 'adm_daily_run', title: '▶️ Run Batch Now' },
      { id: 'adm_summary', title: '🛡️ Admin Ops Desk' },
    ]).catch((err) => ({ success: false, error: err?.message }));

    await upsertExecutionLog({
      execDateIst,
      istHour,
      slotKey,
      phone: st.phone,
      pincode: st.scope_pin,
      hubScope: 'admin',
      planMode: 'admin_ops',
      channel: 'interactive_24h',
      metaMessageId: out?.messageId || null,
      deliveryStatus: out?.success ? 'sent' : 'failed',
      errorCode: out?.success ? null : getDefaultMetaErrorCode(out?.error),
      errorDetail: out?.success ? null : JSON.stringify(out?.error || 'send_failed'),
    });

    if (out?.success) sent += 1;
  }

  return { slot_key: slotKey, staff_scanned: staffRes.rows.length, sent, skipped };
}

let _dailyBatchBusy = false;

/**
 * Unified User-Base Daily Execution Orchestrator:
 * Scans ALL registered WhatsApp users across Pincodes, respects modes & quiet hours,
 * dispatches due interactive cards in paced batches, logs outside-24h readiness or compliant template wakeups,
 * and triggers morning/evening Admin Pincode Digests.
 */
async function executeDailyBatchForUserBase({
  triggerSource = 'cron_tick',
  actorPhone = 'system',
  pincodeScope = 'ALL',
  istHour = null,
  includeTemplateWakeup = false,
  includeAdminDigest = true,
  batchSize = 10,
  maxPerRun = 120,
  forceResend = false,
  dryRun = false,
} = {}) {
  if (_dailyBatchBusy && triggerSource === 'cron_tick') {
    return { skipped: true, reason: 'batch_already_running' };
  }
  const startedAt = Date.now();
  if (triggerSource === 'cron_tick') _dailyBatchBusy = true;

  try {
    const { istHour: nowHr, eventDateIst, timeStr } = getIstNowParts();
    const targetHour = istHour !== null && istHour !== undefined ? Number(istHour) : nowHr;
    const normPin = pincodeScope && String(pincodeScope).toUpperCase() !== 'ALL' ? normalizePincodeScope(pincodeScope) : 'ALL';
    const allowAutoTpl = process.env.WA_AUTO_TEMPLATE_WAKEUP === 'true' && targetHour === 9 && triggerSource === 'cron_tick';
    const runTplWakeup = Boolean(includeTemplateWakeup || allowAutoTpl);

    // 1. Load canonical deduplicated registered WhatsApp user base (valid 10-digit phones)
    const usersRes = await pool.query(
      `WITH base_users AS (
         SELECT DISTINCT ON (RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp, ''), p.phone), '\\D', '', 'g'), 10))
                RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp, ''), p.phone), '\\D', '', 'g'), 10) AS clean_phone,
                COALESCE(NULLIF(p.whatsapp, ''), p.phone) AS raw_wa,
                p.full_name,
                p.pincode,
                p.district,
                COALESCE(p.active_hub, 'family') AS active_hub,
                COALESCE(p.wa_hourly_mode, 'smart_4slots') AS plan_mode,
                COALESCE(p.wa_quiet_start, 22) AS quiet_start,
                COALESCE(p.wa_quiet_end, 6) AS quiet_end,
                COALESCE(p.wa_template_wakeup_enabled, TRUE) AS tpl_enabled,
                p.wa_last_template_wakeup_at,
                p.last_whatsapp_inbound_at
         FROM public.profiles p
         WHERE LENGTH(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp, ''), p.phone, ''), '\\D', '', 'g')) >= 10
         ORDER BY RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp, ''), p.phone), '\\D', '', 'g'), 10),
                  p.last_whatsapp_inbound_at DESC NULLS LAST,
                  p.updated_at DESC NULLS LAST
       )
       SELECT b.*,
              e.id AS custom_slot_id,
              e.event_code AS slot_event_code,
              e.enabled AS slot_enabled,
              e.is_custom AS slot_is_custom
       FROM base_users b
       LEFT JOIN public.family_hourly_events e
         ON e.phone = b.clean_phone AND e.ist_hour = $1
       WHERE ($2::text = 'ALL' OR b.pincode = $2::text)
       ORDER BY b.last_whatsapp_inbound_at DESC NULLS LAST, b.clean_phone ASC
       LIMIT $3`,
      [targetHour, normPin, Math.max(10, Math.min(5000, Number(maxPerRun) * 3))]
    );

    // Deduplicate rows if a phone has both standard & custom event at targetHour (prefer custom)
    const byPhone = new Map();
    for (const row of usersRes.rows) {
      if (!/^[6-9]\d{9}$/.test(row.clean_phone)) continue;
      const prev = byPhone.get(row.clean_phone);
      if (!prev || (!prev.slot_is_custom && row.slot_is_custom)) {
        byPhone.set(row.clean_phone, row);
      }
    }

    const allUsers = Array.from(byPhone.values());
    let eligible24hCount = 0;
    let skippedPaused = 0;
    let skippedOutside24h = 0;
    let dispatchedInteractive = 0;
    let dispatchedTemplate = 0;
    let failedCount = 0;

    const interactiveQueue = [];
    const templateQueue = [];
    const outsideTelemetryQueue = [];
    const waitQueueFallbacks = [];
    const seenTodayRes = await pool.query(
      `SELECT phone, slot_key FROM public.wa_daily_executions WHERE exec_date_ist = $1::date`,
      [eventDateIst]
    );
    const seenSet = new Set(seenTodayRes.rows.map((r) => `${r.phone}|${r.slot_key}`));

    for (const u of allUsers) {
      const win = compute24hWindowState(u.last_whatsapp_inbound_at);
      if (win.is_active_24h) eligible24hCount += 1;

      if (u.plan_mode === 'paused') {
        skippedPaused += 1;
        continue;
      }

      if (isQuietHour(targetHour, u.quiet_start, u.quiet_end) && !u.slot_is_custom) {
        continue;
      }

      // Check whether this hour is due for this user's plan_mode
      let isHourDue = false;
      if (u.custom_slot_id) {
        isHourDue = Boolean(u.slot_enabled);
      } else if (u.plan_mode === 'hourly_all') {
        isHourDue = targetHour >= 6 && targetHour <= 22;
      } else if (u.plan_mode === 'morning_evening') {
        isHourDue = targetHour === 8 || targetHour === 20;
      } else {
        // smart_4slots default
        isHourDue =
          [8, 12, 17, 20].includes(targetHour) ||
          (u.active_hub === 'student' && [16, 19].includes(targetHour)) ||
          (u.active_hub === 'agriculture' && [11, 15].includes(targetHour)) ||
          (u.active_hub === 'entrepreneur' && [9, 18].includes(targetHour));
      }

      const bp = HOURLY_FAMILY_BLUEPRINT.find((x) => x.ist_hour === targetHour);
      const slotKey = u.slot_event_code || bp?.event_code || `hour_${String(targetHour).padStart(2, '0')}`;

      if (win.is_active_24h) {
        if (!isHourDue) continue;
        if (!forceResend && seenSet.has(`${u.clean_phone}|${slotKey}`)) continue;
        if (interactiveQueue.length < maxPerRun) {
          interactiveQueue.push({ user: u, slotKey });
        }
      } else {
        skippedOutside24h += 1;
        // Check cooldown for template wakeup (72h for auto cron, 24h for explicit admin trigger)
        const cooldownMs = triggerSource === 'cron_tick' ? 72 * 3600000 : 24 * 3600000;
        const lastTplTs = u.wa_last_template_wakeup_at ? new Date(u.wa_last_template_wakeup_at).getTime() : 0;
        const cooldownOk = !lastTplTs || Date.now() - lastTplTs >= cooldownMs;

        const tplCap = Math.max(10, parseInt(process.env.WA_TEMPLATE_BATCH_CAP || '50', 10));
        const waitCap = Math.max(20, parseInt(process.env.WA_WAIT_QUEUE_CAP || '200', 10));
        if (runTplWakeup && u.tpl_enabled && cooldownOk && templateQueue.length < tplCap && !seenSet.has(`${u.clean_phone}|template_wakeup`)) {
          templateQueue.push({ user: u, slotKey: 'template_wakeup' });
        } else {
          if (isHourDue && !seenSet.has(`${u.clean_phone}|queued_${slotKey}`) && waitQueueFallbacks.length < waitCap) {
            waitQueueFallbacks.push({ user: u, slotKey: `queued_${slotKey}`, bp });
          }
          if (([8, 12, 17, 20].includes(targetHour) || triggerSource !== 'cron_tick') && !seenSet.has(`${u.clean_phone}|daily_window_check`)) {
            outsideTelemetryQueue.push(u);
          }
        }
      }
    }

    // 2. Persist lightweight outside-24h readiness telemetry + queue due alerts cleanly in ordered wait mode (zero template spam!)
    if (!dryRun) {
      for (const u of outsideTelemetryQueue.slice(0, 200)) {
        await upsertExecutionLog({
          execDateIst: eventDateIst,
          istHour: targetHour,
          slotKey: 'daily_window_check',
          phone: u.clean_phone,
          pincode: u.pincode,
          hubScope: u.active_hub,
          planMode: u.plan_mode,
          channel: 'skipped_outside_24h',
          deliveryStatus: 'skipped_outside_24h',
          overwriteOnConflict: false,
        });
      }
      const { enqueueOrSendWhatsApp } = require('./waMissedQueueService');
      for (const item of waitQueueFallbacks) {
        await enqueueOrSendWhatsApp({
          phone: item.user.clean_phone,
          toWa: item.user.raw_wa,
          category: String(item.user.active_hub || 'FAMILY').toUpperCase(),
          title: item.bp?.title || `Scheduled ${targetHour}:00 Check-In`,
          body: item.bp?.prompt_hint || 'AISOLOGY daily session checkpoint queued while paused. Reply WAKEUP to deliver in exact order.',
          forceQueue: true,
        }).catch(() => {});
        await upsertExecutionLog({
          execDateIst: eventDateIst,
          istHour: targetHour,
          slotKey: item.slotKey,
          phone: item.user.clean_phone,
          pincode: item.user.pincode,
          hubScope: item.user.active_hub,
          planMode: item.user.plan_mode,
          channel: 'wait_queue_fallback',
          deliveryStatus: 'queued_waiting_wakeup',
          overwriteOnConflict: false,
        });
      }
    }

    // 3. Dispatch Active-24h Interactive Cards in paced micro-batches
    for (let i = 0; i < interactiveQueue.length; i += batchSize) {
      const chunk = interactiveQueue.slice(i, i + batchSize);
      if (dryRun) {
        dispatchedInteractive += chunk.length;
        continue;
      }
      const results = await Promise.allSettled(
        chunk.map(async ({ user, slotKey }) => {
          const r = await sendHourlyEventForPhone(user.clean_phone, {
            toWhatsapp: user.raw_wa,
            istHour: targetHour,
            bypassDup: forceResend,
          });
          await upsertExecutionLog({
            execDateIst: eventDateIst,
            istHour: targetHour,
            slotKey,
            phone: user.clean_phone,
            pincode: user.pincode,
            hubScope: r?.hub_scope || user.active_hub,
            planMode: user.plan_mode,
            channel: 'interactive_24h',
            metaMessageId: r?.messageId || null,
            deliveryStatus: r?.sent ? 'sent' : 'failed',
            errorCode: r?.sent ? null : getDefaultMetaErrorCode(r?.error),
            errorDetail: r?.sent ? null : JSON.stringify(r?.error || 'send_failed'),
          });
          if (r?.sent) {
            await pool
              .query(`UPDATE public.profiles SET wa_last_daily_exec_at = NOW() WHERE phone = $1 OR whatsapp = $1`, [user.clean_phone])
              .catch(() => {});
          }
          return r;
        })
      );
      for (const item of results) {
        if (item.status === 'fulfilled' && item.value?.sent) dispatchedInteractive += 1;
        else failedCount += 1;
      }
      if (i + batchSize < interactiveQueue.length) await sleep(150);
    }

    // 4. Dispatch Controlled Utility Template Wakeups (only when requested or enabled)
    for (let i = 0; i < templateQueue.length; i += batchSize) {
      const chunk = templateQueue.slice(i, i + batchSize);
      if (dryRun) {
        dispatchedTemplate += chunk.length;
        continue;
      }
      const results = await Promise.allSettled(
        chunk.map(async ({ user, slotKey }) => {
          const r = await sendSafeWakeupTemplate(user.raw_wa, user);
          await upsertExecutionLog({
            execDateIst: eventDateIst,
            istHour: targetHour,
            slotKey,
            phone: user.clean_phone,
            pincode: user.pincode,
            hubScope: user.active_hub,
            planMode: user.plan_mode,
            channel: 'template_utility',
            templateName: r?.templateName || 'service_request_alert',
            metaMessageId: r?.messageId || null,
            deliveryStatus: r?.success ? 'sent' : 'failed',
            errorCode: r?.success ? null : getDefaultMetaErrorCode(r?.error),
            errorDetail: r?.success ? null : JSON.stringify(r?.error || 'template_failed'),
          });
          if (r?.success) {
            await pool
              .query(`UPDATE public.profiles SET wa_last_template_wakeup_at = NOW(), wa_last_daily_exec_at = NOW() WHERE phone = $1 OR whatsapp = $1`, [
                user.clean_phone,
              ])
              .catch(() => {});
          }
          return r;
        })
      );
      for (const item of results) {
        if (item.status === 'fulfilled' && item.value?.success) dispatchedTemplate += 1;
        else failedCount += 1;
      }
      if (i + batchSize < templateQueue.length) await sleep(150);
    }

    // 5. Run Daily Admin Pincode Digests automatically at 09:00 & 20:00 IST (or when manual admin triggers)
    let adminDigest = { skipped: true };
    if (includeAdminDigest && ([9, 20].includes(targetHour) || triggerSource === 'manual_admin')) {
      adminDigest = await dispatchAdminDailyDigests({
        eventDateIst,
        istHour: targetHour,
        pincodeScope: normPin,
        dryRun,
        forceResend: triggerSource === 'manual_admin' && forceResend,
      }).catch((e) => ({ error: e.message }));
    }

    const durationMs = Date.now() - startedAt;
    if (!dryRun) {
      await pool
        .query(
          `INSERT INTO public.wa_daily_campaign_runs (
             exec_date_ist, ist_hour, trigger_source, actor_phone, pincode_scope,
             total_users_scanned, eligible_24h_count, dispatched_interactive, dispatched_template,
             skipped_outside_24h, skipped_paused, failed_count, duration_ms, summary_json
           ) VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            eventDateIst,
            targetHour,
            triggerSource,
            normalizePhone(actorPhone).clean10 || actorPhone || 'system',
            normPin,
            allUsers.length,
            eligible24hCount,
            dispatchedInteractive,
            dispatchedTemplate,
            skippedOutside24h,
            skippedPaused,
            failedCount,
            durationMs,
            JSON.stringify({ admin_digest: adminDigest }),
          ]
        )
        .catch(() => {});
    }

    return {
      status: 'success',
      exec_date_ist: eventDateIst,
      ist_hour: targetHour,
      ist_time: timeStr,
      pincode_scope: normPin,
      trigger_source: triggerSource,
      dry_run: dryRun,
      total_users_scanned: allUsers.length,
      eligible_24h_count: eligible24hCount,
      dispatched_interactive: dispatchedInteractive,
      dispatched_template: dispatchedTemplate,
      skipped_outside_24h: skippedOutside24h,
      skipped_paused: skippedPaused,
      failed_count: failedCount,
      admin_digest: adminDigest,
      duration_ms: durationMs,
    };
  } finally {
    if (triggerSource === 'cron_tick') _dailyBatchBusy = false;
  }
}

/**
 * Role-enforced Daily Execution Monitoring & User-Base Scorecard for App Admin (9486335870) & Pincode Staff.
 */
async function getDailyExecutionReport({ actorPhone, pincode = '', dateIst = '' } = {}) {
  const authority = await getStaffAuthority(actorPhone);
  if (!authority.is_staff) throw new Error('Staff or Admin login required');

  const { eventDateIst, istHour, timeStr } = getIstNowParts();
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIst || '') ? dateIst : eventDateIst;
  const targetPin = pincode ? normalizePincodeScope(pincode) : authority.is_app_admin ? 'ALL' : authority.managed_pincodes[0];

  if (targetPin !== 'ALL' && !authority.is_app_admin && !authority.managed_pincodes.includes(targetPin)) {
    throw new Error(`Not authorized for pincode ${targetPin}`);
  }

  const scopeArray = authority.is_app_admin ? null : authority.managed_pincodes;
  const pinFilterClause = targetPin === 'ALL'
    ? `($1::text[] IS NULL OR pincode = ANY($1::text[]))`
    : `pincode = $2::text`;
  const params = targetPin === 'ALL' ? [scopeArray] : [scopeArray, targetPin];
  const dateParams = targetPin === 'ALL' ? [scopeArray, targetDate] : [scopeArray, targetDate, targetPin];
  const execFilterClause = targetPin === 'ALL'
    ? `($1::text[] IS NULL OR pincode = ANY($1::text[]))`
    : `pincode = $3::text`;

  const [cohortRes, execSummaryRes, pinMatrixRes, userQueueRes, campaignsRes] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE LENGTH(REGEXP_REPLACE(COALESCE(NULLIF(whatsapp,''), phone, ''), '\\D', '', 'g')) >= 10) AS total_registered_wa,
         COUNT(*) FILTER (WHERE last_whatsapp_inbound_at >= NOW() - INTERVAL '23 hours 40 minutes') AS active_24h_count,
         COUNT(*) FILTER (WHERE last_whatsapp_inbound_at IS NULL OR last_whatsapp_inbound_at < NOW() - INTERVAL '23 hours 40 minutes') AS outside_24h_count,
         COUNT(*) FILTER (WHERE COALESCE(wa_hourly_mode, 'smart_4slots') = 'paused') AS paused_count,
         COUNT(*) FILTER (WHERE COALESCE(wa_hourly_mode, 'smart_4slots') = 'smart_4slots') AS mode_smart,
         COUNT(*) FILTER (WHERE COALESCE(wa_hourly_mode, 'smart_4slots') = 'hourly_all') AS mode_hourly_all,
         COUNT(*) FILTER (WHERE COALESCE(wa_hourly_mode, 'smart_4slots') = 'morning_evening') AS mode_morning_evening,
         COUNT(*) FILTER (WHERE pincode IS NULL OR pincode !~ '^\\d{6}$') AS unpinned_count
       FROM public.profiles
       WHERE ${pinFilterClause}`,
      params
    ),
    pool.query(
      `SELECT
         COUNT(*) AS total_rows,
         COUNT(*) FILTER (WHERE delivery_status IN ('sent','delivered','read','replied')) AS sent_ok,
         COUNT(*) FILTER (WHERE delivery_status IN ('delivered','read','replied')) AS delivered_ok,
         COUNT(*) FILTER (WHERE delivery_status = 'replied') AS replied_ok,
         COUNT(*) FILTER (WHERE delivery_status = 'failed') AS failed_cnt,
         COUNT(*) FILTER (WHERE delivery_status = 'skipped_outside_24h') AS skipped_outside_24h,
         COUNT(*) FILTER (WHERE channel = 'template_utility') AS template_sent
       FROM public.wa_daily_executions
       WHERE exec_date_ist = $2::date AND ${execFilterClause}`,
      dateParams
    ),
    pool.query(
      `WITH pin_agg AS (
         SELECT
           COALESCE(NULLIF(p.pincode, ''), 'UNPINNED') AS pin_key,
           COUNT(*) FILTER (WHERE LENGTH(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp,''), p.phone, ''), '\\D', '', 'g')) >= 10) AS total_users,
           COUNT(*) FILTER (WHERE p.last_whatsapp_inbound_at >= NOW() - INTERVAL '23 hours 40 minutes') AS active_24h
         FROM public.profiles p
         WHERE ${targetPin === 'ALL' ? `($1::text[] IS NULL OR p.pincode = ANY($1::text[]))` : `p.pincode = $3::text`}
         GROUP BY COALESCE(NULLIF(p.pincode, ''), 'UNPINNED')
       ),
       exec_agg AS (
         SELECT
           COALESCE(NULLIF(e.pincode, ''), 'UNPINNED') AS pin_key,
           COUNT(*) FILTER (WHERE e.delivery_status IN ('sent','delivered','read','replied')) AS sent_today,
           COUNT(*) FILTER (WHERE e.delivery_status = 'replied') AS replied_today
         FROM public.wa_daily_executions e
         WHERE e.exec_date_ist = $2::date
         GROUP BY COALESCE(NULLIF(e.pincode, ''), 'UNPINNED')
       )
       SELECT
         pa.pin_key AS pincode,
         pa.total_users,
         pa.active_24h,
         COALESCE(ea.sent_today, 0) AS sent_today,
         COALESCE(ea.replied_today, 0) AS replied_today
       FROM pin_agg pa
       LEFT JOIN exec_agg ea ON ea.pin_key = pa.pin_key
       ORDER BY pa.active_24h DESC, pa.total_users DESC
       LIMIT 20`,
      dateParams
    ),
    pool.query(
      `SELECT DISTINCT ON (RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp,''), p.phone, ''), '\\D', '', 'g'), 10))
              RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp,''), p.phone, ''), '\\D', '', 'g'), 10) AS phone,
              p.full_name,
              p.pincode,
              p.district,
              COALESCE(p.active_hub, 'family') AS active_hub,
              COALESCE(p.wa_hourly_mode, 'smart_4slots') AS plan_mode,
              p.last_whatsapp_inbound_at,
              (p.last_whatsapp_inbound_at >= NOW() - INTERVAL '23 hours 40 minutes') AS active_24h,
              p.wa_last_template_wakeup_at,
              (SELECT e.delivery_status || ' (' || e.slot_key || ')' FROM public.wa_daily_executions e
               WHERE e.phone = RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp,''), p.phone, ''), '\\D', '', 'g'), 10)
                 AND e.exec_date_ist = $2::date
               ORDER BY e.dispatched_at DESC LIMIT 1) AS today_last_status
       FROM public.profiles p
       WHERE LENGTH(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp,''), p.phone, ''), '\\D', '', 'g')) >= 10
         AND ${targetPin === 'ALL' ? `($1::text[] IS NULL OR p.pincode = ANY($1::text[]))` : `p.pincode = $3::text`}
       ORDER BY RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(p.whatsapp,''), p.phone, ''), '\\D', '', 'g'), 10),
                p.last_whatsapp_inbound_at DESC NULLS LAST
       LIMIT 60`,
      dateParams
    ),
    pool.query(
      `SELECT id, exec_date_ist, ist_hour, trigger_source, actor_phone, pincode_scope,
              total_users_scanned, eligible_24h_count, dispatched_interactive, dispatched_template,
              skipped_outside_24h, skipped_paused, failed_count, duration_ms, created_at
       FROM public.wa_daily_campaign_runs
       WHERE ($1::text = 'ALL' OR pincode_scope = 'ALL' OR pincode_scope = $1::text)
       ORDER BY created_at DESC LIMIT 10`,
      [targetPin]
    ),
  ]);

  return {
    authority,
    exec_date_ist: targetDate,
    current_ist_hour: istHour,
    current_ist_time: timeStr,
    selected_pincode: targetPin,
    cohort: cohortRes.rows[0] || {},
    today_summary: execSummaryRes.rows[0] || {},
    pincode_scorecard: pinMatrixRes.rows || [],
    user_base_queue: userQueueRes.rows || [],
    recent_campaigns: campaignsRes.rows || [],
  };
}

function formatUserDailyPlanWhatsApp(plan) {
  if (!plan) return 'Send *MENU* to activate your AISOLOGY Daily Plan!';
  const loc = plan.pincode ? `${plan.village || plan.district || 'TN'} (${plan.pincode})` : '📍 Location Not Pinned';
  const winTxt = plan.window_24h?.is_active_24h
    ? `🟢 *24h Active* (${(plan.window_24h.seconds_remaining / 3600).toFixed(1)}h left)`
    : `🟡 *Renew Today* (Reply to unlock 24h alerts)`;
  const doneKeys = new Set((plan.today_executions || []).filter((x) => ['sent', 'delivered', 'read', 'replied'].includes(x.delivery_status)).map((x) => x.slot_key));

  const slotLines = (plan.active_slots || [])
    .slice(0, 7)
    .map((s) => {
      const tag = doneKeys.has(s.event_code) ? '✅' : Number(s.ist_hour) < Number(plan.current_ist_hour) ? '⏭️' : '🕒';
      return `${tag} *${String(s.ist_hour).padStart(2, '0')}:00* — ${s.title}`;
    })
    .join('\n');

  return (
    `📅 *AISOLOGY Daily Execution Plan (${plan.event_date_ist})*\n` +
    `👤 *${plan.full_name}* • ${loc}\n` +
    `⚙️ Mode: *${plan.mode_meta?.label || plan.mode}* • ${winTxt}\n\n` +
    `*Today's Schedule (${plan.enabled_slots_count}/${plan.total_slots_count} Active):*\n` +
    (slotLines || '• 08:00 AM Kickoff • 08:00 PM Family Tally') +
    `\n\n📌 Pending Reminders: *${plan.today_tasks?.pending_reminders || 0}*\n` +
    `_Shortcuts: \`2X PLAN\` • \`SMART PLAN\` • \`HOURLY ALL\` • \`PAUSE PLAN\`_`
  );
}

function formatAdminDailyExecReportWhatsApp(report) {
  const c = report.cohort || {};
  const s = report.today_summary || {};
  const pinLines = (report.pincode_scorecard || [])
    .slice(0, 6)
    .map((p) => `📍 *${p.pincode}*: ${p.total_users} Total | 🟢${p.active_24h} 24h | 📤${p.sent_today} Sent | 💬${p.replied_today} Reply`)
    .join('\n');

  return (
    `⚡ *AISOLOGY User-Base Daily Execution Monitor*\n` +
    `📅 *${report.exec_date_ist}* • 🕒 ${report.current_ist_time} • Scope: *${report.selected_pincode}*\n\n` +
    `👥 *User Base Coverage:*\n` +
    `• Registered WA Users: *${c.total_registered_wa || 0}*\n` +
    `• Active 24h Window: *${c.active_24h_count || 0}* 🟢 | Outside 24h: *${c.outside_24h_count || 0}* 🟡 | Paused: ${c.paused_count || 0}\n` +
    `• Plans: Smart=${c.mode_smart || 0} • All-Hr=${c.mode_hourly_all || 0} • 2X=${c.mode_morning_evening || 0}\n\n` +
    `📬 *Today Delivery Receipt Stats:*\n` +
    `• Sent OK: *${s.sent_ok || 0}* | Delivered: *${s.delivered_ok || 0}* | Replied: *${s.replied_ok || 0}* | Failed: ${s.failed_cnt || 0}\n\n` +
    (pinLines ? `*By Pincode:*\n${pinLines}\n\n` : '') +
    `💡 Admin Commands: \`RUN DAILY ALL\` • \`WAKEUP 606703\``
  );
}

module.exports = {
  DAILY_PLAN_MODES,
  isQuietHour,
  compute24hWindowState,
  trackMetaWebhookStatusUpdate,
  markDailyExecutionReplied,
  sendSafeWakeupTemplate,
  getUserDailyExecutionPlan,
  updateUserDailyPlanConfig,
  dispatchAdminDailyDigests,
  executeDailyBatchForUserBase,
  getDailyExecutionReport,
  formatUserDailyPlanWhatsApp,
  formatAdminDailyExecReportWhatsApp,
};
