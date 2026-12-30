const { pool } = require('../db');
const { normalizePhone, resolvePincode } = require('./geo');
const {
  SERVICE_CATALOG,
  OFFICIAL_UPI_MOBILE,
  listSubscriptionsForPhone,
  subscribeSeparateService,
  applyTrialPromo,
  confirmSubscriptionPayment,
  buildOfficialUpiBundle,
} = require('./waSubscriptionService');
const {
  listMissedQueueForPhone,
  flushMissedQueueInOrder,
  triggerCallWakeupFallback,
} = require('./waMissedQueueService');
const {
  logFamilyDietMeal,
  getFamilyDietSummary,
} = require('./familyDietService');
const {
  get300x8DaySchedule,
  complete300x8Session,
} = require('./waExamCoachingService');
const {
  listPinServiceSlots,
  appointPinRoleSlot,
  allocatePamSlotForUser,
} = require('./pincodeAdminService');
const { registerOrUpdateBusiness } = require('./waBusinessDirectoryService');
const {
  getAllModulesCatalogResponse,
  handleRideBookingCommand,
  handleDrivoPartnerCommand,
  handleRentBookingCommand,
  handleGameoAndRewardsCommand,
  handleMoneyoAndWalletCommand,
  handleTaskoCommand,
  handleTradeoAndMandiCommand,
  handleCareerHubCommand,
  handleTooloCalculatorCommand,
} = require('./waModuleServices');

const PRODUCE_DICT = [
  { keys: ['tomato', 'thakkali', 'தக்காளி'], en: 'Tomato', ta: 'தக்காளி', cat: 'farm_produce' },
  { keys: ['small onion', 'chinna vengayam', 'சின்ன வெங்காயம்'], en: 'Small Onion', ta: 'சின்ன வெங்காயம்', cat: 'farm_produce' },
  { keys: ['onion', 'vengayam', 'வெங்காயம்'], en: 'Big Onion', ta: 'பெரிய வெங்காயம்', cat: 'farm_produce' },
  { keys: ['drumstick', 'murungakkai', 'முருங்கைக்காய்'], en: 'Drumstick', ta: 'முருங்கைக்காய்', cat: 'farm_produce' },
  { keys: ['tender coconut', 'elaneer', 'இளநீர்'], en: 'Tender Coconut', ta: 'இளநீர்', cat: 'farm_produce' },
  { keys: ['coconut', 'thengai', 'தேங்காய்'], en: 'Coconut', ta: 'தேங்காய்', cat: 'farm_produce' },
  { keys: ['keerai', 'spinach', 'greens', 'கீரை'], en: 'Fresh Greens (Keerai)', ta: 'கீரை வகைகள்', cat: 'farm_produce' },
  { keys: ['banana', 'vazhaipazham', 'வாழைப்பழம்'], en: 'Banana', ta: 'வாழைப்பழம்', cat: 'farm_produce' },
  { keys: ['millet', 'ragi', 'kambu', 'paddy', 'rice', 'நெல்'], en: 'Millets & Paddy', ta: 'சிறுதானியம் / நெல்', cat: 'cereals' },
  { keys: ['milk', 'egg', 'muttai', 'பால்', 'முட்டை'], en: 'Farm Milk & Country Eggs', ta: 'பால் / முட்டை', cat: 'dairy' },
];

function isFarmerProduceRateText(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return false;
  const hasRateToken =
    /(?:(?:\b|\d)(?:rs\.?|rupa|rupees|inr)(?:\b|\d)|₹|(?:^|[\s\d])(?:ரூபாய்|ரூ)(?=$|[\s\d.,]))/i.test(text);
  const hasProduceOrUnit =
    /(?:tomato|thakkali|onion|vengayam|drumstick|murungakkai|keerai|spinach|banana|coconut|elaneer|millet|paddy|egg|muttai|milk|தக்காளி|வெங்காயம்|முருங்கை|கீரை|வாழை|தேங்காய்|இளநீர்|நெல்|பால்|முட்டை|(?:\b|\d)(?:kg|kilo|dozen|kattu|bundle|litre|ltr)(?:\b|$)|கிலோ|கட்டு)/i.test(
      text
    );
  return hasRateToken && hasProduceOrUnit;
}

function parseFarmerProduceInput(rawText = '') {
  const lower = String(rawText || '').toLowerCase();
  let matched = { en: 'Farm Fresh Produce', ta: 'விவசாய விளைபொருள்', cat: 'farm_produce' };
  for (const item of PRODUCE_DICT) {
    if (item.keys.some((k) => lower.includes(k))) {
      matched = item;
      break;
    }
  }

  let unit = 'per_kg';
  if (/\b(?:kg|kilo|kilograms?)\b|கிலோ/.test(lower)) unit = 'per_kg';
  else if (/\b(?:dozen)\b/.test(lower)) unit = 'per_dozen';
  else if (/\b(?:kattu|bundle|bundles|bunch)\b|கட்டு/.test(lower)) unit = 'per_bundle';
  else if (/\b(?:litre|liter|ltr)\b/.test(lower)) unit = 'per_litre';
  else if (/\b(?:piece|pieces|pcs|onnu|pc)\b/.test(lower)) unit = 'per_item';

  const pinM = rawText.match(/\b(6\d{5})\b/);
  const priceM =
    lower.match(/(\d+(?:\.\d+)?)\s*(?:rs\.?|rupa|rupees|inr|ரூபாய்|ரூ|₹)/) ||
    lower.match(/(?:rs\.?|inr|ரூபாய்|ரூ|₹)\s*(\d+(?:\.\d+)?)/);
  let rate = priceM ? Number(priceM[1]) : 40;
  if (!priceM) {
    const nums = (lower.match(/\b\d+(?:\.\d+)?\b/g) || []).filter((n) => !/^6\d{5}$/.test(n));
    if (nums.length > 0) rate = Number(nums[nums.length - 1]);
  }
  const qtyM = lower.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilo|piece|pcs|dozen|kattu|bundle|litre|ltr|stock|கிலோ|கட்டு)/);
  const qty = qtyM ? Number(qtyM[1]) : 50;

  return {
    title: `${matched.en} (${matched.ta})`,
    category: matched.cat,
    price: rate,
    unit,
    quantity: qty,
    pincode: pinM ? pinM[1] : null,
  };
}

async function publishFarmerProduceListing({ raw, clean10, contactName, hubData }) {
  const pincode = hubData?.geo?.pincode || '625001';
  const district = hubData?.geo?.district || 'Tamil Nadu';
  const parsed = parseFarmerProduceInput(raw);
  const targetPin = parsed.pincode || pincode;
  const geo = await resolvePincode(targetPin).catch(() => null);
  const farmerName = hubData?.profile?.full_name || contactName || `Farmer ${clean10.slice(-4)}`;
  const ins = await pool.query(
    `INSERT INTO public.market_listings (
       seller_name, seller_phone, seller_whatsapp, seller_upi, title, category,
       price, unit, quantity, description, pincode, district, location_name, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'approved')
     RETURNING id, title, price, unit, pincode`,
    [
      farmerName,
      clean10,
      clean10,
      `${clean10}@upi`,
      parsed.title,
      parsed.category,
      parsed.price,
      parsed.unit,
      parsed.quantity,
      String(raw || '').slice(0, 240),
      targetPin,
      geo?.district || district,
      geo?.village || district,
    ]
  );
  const item = ins.rows[0];
  return {
    action: 'wa_v2_farmer_listed',
    item,
    reply:
      `✅ *Farmer Produce Published in Pin Code ${item.pincode}!*\n` +
      `🥬 *${item.title}*\n` +
      `💰 Rate: *₹${item.price}* (${item.unit}) • Qty: *${parsed.quantity}*\n` +
      `📞 Buyer Contact: *${farmerName}* (+91 ${clean10})\n` +
      `View pin list anytime: \`FARMER LIST ${item.pincode}\``,
    buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
  };
}

async function handleWaV2ParityQuery({ raw, lower, clean10, contactName, hubData }) {
  const pincode = hubData?.geo?.pincode || '625001';
  const district = hubData?.geo?.district || 'Tamil Nadu';

  // 1. Wakeup Status / Call Fallback / Explicit Wakeup Flush
  if (/^(?:wakeup\s+status|wake\s+status|missed\s+queue|missed)$/i.test(lower)) {
    const q = await listMissedQueueForPhone(clean10);
    return {
      action: 'wa_v2_wakeup_status',
      reply:
        `⏰ *AISOLOGY 12h Wakeup & Missed Queue (+91 ${clean10})*\n` +
        `• Pending Missed Alerts: *${q.pending.length}*\n` +
        `• Delivered Missed Alerts: *${q.delivered.length}*\n` +
        `• Call Wakeup Support: *${q.call_support_tel}*\n\n` +
        `Send *WAKEUP* anytime to keep your 24h window active & flush missed updates in exact order.`,
      buttons: [
        { id: 'act_pulse_checkin', title: '☀️ Wakeup Now' },
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:call\s+me|wakeup\s+call|request\s+call)$/i.test(lower)) {
    const c = await triggerCallWakeupFallback(clean10);
    return {
      action: 'wa_v2_call_fallback',
      reply: `📞 *Call Wakeup Option Activated!*\nCall *${c.official_call_number}* or tap below. Missed notifications remain queued in exact order until you send *WAKEUP*.`,
      buttons: [
        { id: 'act_pulse_checkin', title: '☀️ Wakeup Now' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:wakeup|wake\s+up)$/i.test(lower)) {
    const flushed = await flushMissedQueueInOrder(clean10, `91${clean10}`, { dispatchWhatsApp: false });
    return {
      action: 'wa_v2_wakeup_flush',
      reply:
        flushed.delivered_count > 0
          ? `${flushed.catchup_text}\n\n✅ *Session Active for next 12–24 hours!*`
          : `☀️ *Wakeup Active (+91 ${clean10})!* All 12-hour sessions, diet & pincode alerts are up to date (0 missed items).`,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 2. Separate ₹99/service Subscriptions, AISHLEE Promo & 9486335870 UPI QR / AutoPay
  if (/^(?:plans|subscriptions|my\s+plans|my\s+subscriptions|pricing)$/i.test(lower)) {
    const data = await listSubscriptionsForPhone(clean10);
    const catalogLines = Object.values(SERVICE_CATALOG).map((s) => `• *${s.code}* (₹${s.price_inr}/mo)`).join('\n');
    const myLines = data.subscriptions
      .map((s) => `• \`${String(s.id).slice(0, 8)}\` *${s.service_code}* — ${s.status.toUpperCase()}${s.promo_code_used ? ` (${s.promo_code_used})` : ''}${s.autopay_enabled ? ' • AutoPay ON' : ''}`)
      .join('\n');
    return {
      action: 'wa_v2_plans',
      reply:
        `💎 *AISOLOGY Fixed ₹99/mo Services (Promo: AISHLEE | UPI: ${OFFICIAL_UPI_MOBILE})*\n\n` +
        `${catalogLines}\n\n` +
        `*Your Family Account Subscriptions:*\n${myLines || '  None active yet.'}\n\n` +
        `Subscribe: \`SUBSCRIBE TUITION AISHLEE\`\nPay QR: \`UPI QR\``,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const subMatch = raw.match(/^subscribe\s+([a-zA-Z0-9_]+)(?:\s+(aishlee))?$/i);
  if (subMatch) {
    try {
      const out = await subscribeSeparateService({
        phone: clean10,
        serviceCode: subMatch[1],
        promoCode: subMatch[2] || '',
        enableAutopay: true,
      });
      const sub = out.subscription;
      const upi = out.upi_payment;
      return {
        action: 'wa_v2_subscribed',
        mediaImageUrl: upi.qr_url,
        mediaCaption: `Official ${OFFICIAL_UPI_MOBILE} UPI QR — ₹99/mo (${sub.service_code})`,
        reply:
          `✅ *Subscribed: ${sub.service_code}* (\`${String(sub.id).slice(0, 8)}\`)\n` +
          `Status: *${sub.status.toUpperCase()}* • ₹99/mo\n` +
          `📲 *Official ${OFFICIAL_UPI_MOBILE} UPI Pay:*\n${upi.upi_pay_link}\n` +
          `🔁 *UPI AutoPay Link:*\n${upi.autopay_mandate_link}\n` +
          `Confirm UTR: \`CONFIRM PAY ${String(sub.id).slice(0, 8)} <UTR> AUTOPAY\``,
        buttons: [
          { id: 'act_open_hubs', title: '🏠 Master Menu' },
          { id: 'act_360_digest', title: '🌅 360° Brief' },
        ],
      };
    } catch (err) {
      return { action: 'wa_v2_sub_err', reply: `❌ ${err.message}`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
  }

  const promoMatch = raw.match(/^promo\s+([a-zA-Z0-9]+)(?:\s+([a-zA-Z0-9-]+))?$/i);
  if (promoMatch) {
    const data = await listSubscriptionsForPhone(clean10);
    const key = promoMatch[2] || '';
    const target = key
      ? data.subscriptions.find((s) => String(s.id).startsWith(key) || s.service_code.includes(key.toUpperCase()))
      : data.subscriptions.find((s) => !s.promo_code_used && s.status !== 'active_paid') || data.subscriptions[0];
    if (!target) {
      return { action: 'wa_v2_promo_miss', reply: `No eligible subscription found. First send \`SUBSCRIBE TUITION AISHLEE\`.`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
    try {
      const updated = await applyTrialPromo(target.id, promoMatch[1], clean10);
      return {
        action: 'wa_v2_promo_applied',
        reply: `🎉 *1-Month Free Trial (${updated.promo_code_used}) Activated!* Service: *${updated.service_code}* (30 days free, then ₹99/mo via ${OFFICIAL_UPI_MOBILE}).`,
        buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    } catch (err) {
      return { action: 'wa_v2_promo_err', reply: `❌ ${err.message}`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
  }

  if (/^(?:upi\s+qr|pay\s+99|qr\s+99)(?:\s+([a-zA-Z0-9_-]+))?$/i.test(lower)) {
    const data = await listSubscriptionsForPhone(clean10);
    let sub = data.subscriptions[0];
    if (!sub) {
      const created = await subscribeSeparateService({ phone: clean10, serviceCode: 'FAMILY_PLANNER_DIET', enableAutopay: true });
      sub = created.subscription;
    }
    const upi = buildOfficialUpiBundle(sub, { enableAutopay: true });
    return {
      action: 'wa_v2_upi_qr',
      mediaImageUrl: upi.qr_url,
      mediaCaption: `AISOLOGY Official ${OFFICIAL_UPI_MOBILE} ₹99 UPI QR`,
      reply:
        `📲 *Official AISOLOGY ₹99 UPI QR & AutoPay (${OFFICIAL_UPI_MOBILE})*\n` +
        `Service: *${sub.service_code}* (\`${String(sub.id).slice(0, 8)}\`)\n` +
        `💳 *Pay Link:* ${upi.upi_pay_link}\n` +
        `🔁 *AutoPay Link:* ${upi.autopay_mandate_link}\n` +
        `Reply after payment: \`CONFIRM PAY ${String(sub.id).slice(0, 8)} <UTR> AUTOPAY\``,
      buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
    };
  }

  const confPayMatch = raw.match(/^confirm\s+pay\s+([a-zA-Z0-9-]+)\s+([a-zA-Z0-9_-]{4,40})(?:\s+(autopay))?$/i);
  if (confPayMatch) {
    const data = await listSubscriptionsForPhone(clean10);
    const key = confPayMatch[1];
    const sub = data.subscriptions.find((s) => String(s.id) === key || String(s.id).startsWith(key));
    if (!sub) {
      return { action: 'wa_v2_pay_miss', reply: `Subscription \`${key}\` not found on +91 ${clean10}.`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
    const res = await confirmSubscriptionPayment({
      subscriptionId: sub.id,
      utrOrRef: confPayMatch[2],
      enableAutopay: Boolean(confPayMatch[3]) || true,
    });
    return {
      action: 'wa_v2_pay_confirmed',
      reply: `✅ *₹99 Payment Confirmed (${res.subscription.service_code})!*\nUTR: \`${confPayMatch[2]}\` • Status: *ACTIVE_PAID* • AutoPay: *${res.subscription.autopay_enabled ? 'ON (' + res.subscription.autopay_mandate_ref + ')' : 'OFF'}*`,
      buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
    };
  }

  // 3. 300-Day x 8-Session Tuition & Coaching Commands
  const dayMatch = raw.match(/^(?:day|sessions)\s+(\d{1,3})(?:\s+([a-zA-Z0-9_-]+))?$/i);
  if (dayMatch) {
    const plan = await get300x8DaySchedule({ phone: clean10, trackInput: dayMatch[2] || '', dayNumber: Number(dayMatch[1]) });
    const lines = plan.sessions.map((s) => `• *Hr ${s.session_number}* (${s.time_window}): ${s.topic_title}`).join('\n');
    return {
      action: 'wa_v2_300x8_day',
      reply:
        `📚 *${plan.track_label} (${plan.school_board}) — Day ${plan.day_number}/300*\n${lines}\n\n` +
        `Mark complete: \`COMPLETE DAY ${plan.day_number} SESSION 1\``,
      buttons: [
        { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
        { id: 'act_mock_start', title: '📝 5-Q Online Mock' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const compSessMatch = raw.match(/^complete\s+day\s+(\d{1,3})\s+session\s+(\d)(?:\s+score\s+(\d{1,3}))?$/i);
  if (compSessMatch) {
    const out = await complete300x8Session({
      phone: clean10,
      dayNumber: Number(compSessMatch[1]),
      sessionNumber: Number(compSessMatch[2]),
      scorePct: compSessMatch[3] ? Number(compSessMatch[3]) : 90,
    });
    return {
      action: 'wa_v2_300x8_complete',
      reply: `✅ *Day ${out.day_number} • Session ${out.session_number}/8 Completed!* (+${out.xp_earned} XP • Total: *${out.completed_total}/2,400*)`,
      buttons: [
        { id: 'act_exam_report', title: '📊 Scorecard' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 4. Family Tamil Diet Maintenance & Local Farmer Produce Match
  const dietMatch = raw.match(/^(?:diet\s+log\s+|(breakfast|lunch|snack|dinner)\s*[:\-]\s*)(.+)$/i);
  if (dietMatch) {
    let mealType = dietMatch[1] || 'Lunch';
    let food = dietMatch[2].trim();
    const subMt = food.match(/^(breakfast|lunch|snack|dinner)\s*[:\-]\s*(.+)$/i);
    if (subMt) {
      mealType = subMt[1];
      food = subMt[2].trim();
    }
    const watM = food.match(/water\s+(\d+)/i);
    const hydration = watM ? Number(watM[1]) : 3;
    const cleanFood = food.replace(/water\s+\d+/i, '').trim() || '3 Idli, Sambar';
    const res = await logFamilyDietMeal({
      phone: clean10,
      meal_type: mealType,
      food_description: cleanFood,
      hydration_glasses: hydration,
    });
    const fMatch = res.local_farmer_diet_matches[0];
    return {
      action: 'wa_v2_diet_logged',
      reply:
        `🥗 *Tamil Diet Logged (${res.log.meal_type}):* ${res.log.food_description}\n` +
        `🔥 *${res.analysis.estimated_calories} kcal* • 💪 *${res.analysis.protein_g}g protein*\n` +
        `${res.analysis.ai_feedback}` +
        (fMatch ? `\n\n🌾 *Fresh in Pin ${fMatch.pincode}:* ${fMatch.title} — ₹${fMatch.price}/${fMatch.unit} (${fMatch.seller_name} 📞 ${fMatch.seller_phone})` : ''),
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:diet|diet\s+plan|diet\s+summary|family\s+diet|nutrition)$/i.test(lower)) {
    const sum = await getFamilyDietSummary(clean10);
    const logLines = (sum?.logs || []).slice(0, 3).map((l) => `• ${l.meal_type}: ${l.food_description} (${l.estimated_calories} kcal)`).join('\n');
    const farmLines = (sum?.local_farmer_diet_matches || []).slice(0, 3).map((m) => `• ${m.title} ₹${m.price}/${m.unit} — ${m.seller_name} 📞 ${m.seller_phone}`).join('\n');
    return {
      action: 'wa_v2_diet_summary',
      reply:
        `🥗 *Family Diet Maintenance (${sum?.pincode || district})*\n\n` +
        `*Recent Meals:*\n${logLines || '  No meals logged yet.'}\n\n` +
        `*Fresh Local Farmer Produce Matches:*\n${farmLines || '  Send farmer produce rate to populate pin list.'}\n\n` +
        `Log meal: \`DIET LOG Lunch: Rice, Drumstick Sambar, Keerai, Egg\``,
      buttons: [
        { id: 'act_360_digest', title: '🌅 360° Brief' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // 5. Farmer Produce List Lookup & Natural Voice/Photo + Rate Listing
  if (/^(?:farmer\s+list|farm\s+produce\s+list|produce\s+list|farmers\s+produce)(?:\s+(\d{6}))?$/i.test(lower)) {
    const pinM = raw.match(/\b(6\d{5})\b/);
    const targetPin = pinM ? pinM[1] : pincode;
    const rows = (await pool.query(
      `SELECT title, price, unit, quantity, seller_name, seller_phone, seller_whatsapp, pincode
       FROM public.market_listings
       WHERE status IN ('approved', 'active') AND pincode = $1
       ORDER BY created_at DESC LIMIT 6`,
      [targetPin]
    ).catch(() => ({ rows: [] }))).rows;
    const lines = rows.map((r, i) => `${i + 1}. *${r.title}* — ₹${r.price}/${r.unit} (${r.quantity}) • 👨‍🌾 ${r.seller_name} 📞 ${r.seller_whatsapp || r.seller_phone}`);
    return {
      action: 'wa_v2_farmer_list',
      reply:
        `🌾 *Live Farmer Produce in Pin Code ${targetPin}*\n\n` +
        (lines.length ? lines.join('\n') : `No active produce listed yet for ${targetPin}. Send voice/photo with rate!`),
      buttons: [
        { id: 'act_browse_shops', title: '🏪 Shop Vendors' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (isFarmerProduceRateText(raw)) {
    return publishFarmerProduceListing({ raw, clean10, contactName, hubData });
  }

  // 6. Unified Multi-Role Registration (Customer / Student / Shop Vendor / Farmer)
  if (/^register\s+(customer|student|vendor|farmer|partner)\s*\|/i.test(lower)) {
    const parts = raw.replace(/^register\s+/i, '').split('|').map((s) => s.trim());
    const roleTok = (parts[0] || 'CUSTOMER').toUpperCase();
    const name = parts[1] || contactName || 'Aisology User';
    const pin = parts.find((p) => /^6\d{5}$/.test(p)) || pincode;
    const hasPromo = parts.some((p) => p.toUpperCase() === 'AISHLEE');

    if (roleTok === 'VENDOR') {
      const biz = await registerOrUpdateBusiness({
        phone: clean10,
        owner_name: contactName,
        shop_name: name,
        category: parts[3] || 'kirana_grocery',
        services_offered: parts[4] || 'Local Goods & Services',
        pincode: pin,
      });
      await allocatePamSlotForUser(pin, clean10);
      const subOut = await subscribeSeparateService({ phone: clean10, serviceCode: 'SHOP_VENDOR_SUPPORT', promoCode: hasPromo ? 'AISHLEE' : '' });
      return {
        action: 'wa_v2_reg_vendor',
        reply: `🏪 *Shop Vendor Registered (${biz?.shop_name || name} • Pin ${pin})!*\nSubscription \`${subOut.subscription.service_code}\`: *${subOut.subscription.status.toUpperCase()}*`,
        buttons: [{ id: 'act_browse_shops', title: '🏪 Nearby Shops' }, { id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    }

    const svcCode = roleTok === 'STUDENT' ? 'COACHING_COMPETITIVE' : (roleTok === 'FARMER' ? 'FARMER_MARKETPLACE' : 'FAMILY_PLANNER_DIET');
    await allocatePamSlotForUser(pin, clean10);
    const subOut = await subscribeSeparateService({ phone: clean10, serviceCode: svcCode, promoCode: hasPromo ? 'AISHLEE' : '' });
    return {
      action: 'wa_v2_reg_role',
      reply: `✅ *Registered ${roleTok}: ${name} (Pin ${pin})!*\n1:100 PAM Slot assigned • Subscription *${subOut.subscription.service_code}*: *${subOut.subscription.status.toUpperCase()}*`,
      buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
    };
  }

  // 7. Virtual Pin Service Slots & 1 PAM per 100 Users Admin Actions
  if (/^(?:pin\s+slots|virtual\s+slots|pam\s+slots)(?:\s+(\d{6}))?$/i.test(lower)) {
    const pinM = raw.match(/\b(6\d{5})\b/);
    const targetPin = pinM ? pinM[1] : pincode;
    const out = await listPinServiceSlots({ actorPhone: clean10, pincode: targetPin });
    const lines = out.slots.slice(0, 8).map((s) =>
      `• *${s.service_person_code}* [${s.role_type}] ${s.person_name} (${s.is_virtual ? 'VIRTUAL' : 'APPOINTED'} • ${s.assigned_count}/${s.capacity_limit})`
    ).join('\n');
    return {
      action: 'wa_v2_pin_slots',
      reply: `📍 *Pin ${targetPin} Area Service Roles (${out.pam_rule})*\n\n${lines}\n\nHQ Admin appoint: \`APPOINT ROLE VPAM-${targetPin}-01 | Name | Phone\``,
      buttons: [{ id: 'adm_summary', title: '🛡️ Admin Ops Desk' }, { id: 'act_open_hubs', title: '🏠 Master Menu' }],
    };
  }

  const appRoleMatch = raw.match(/^appoint\s+role\s+([a-zA-Z0-9-]+)\s*\|\s*([^|]+)\|\s*(\+?\d{10,12})(?:\s*\|\s*(.+))?$/i);
  if (appRoleMatch) {
    try {
      const updated = await appointPinRoleSlot({
        actorPhone: clean10,
        slotIdOrCode: appRoleMatch[1].trim(),
        personName: appRoleMatch[2].trim(),
        targetPhone: appRoleMatch[3].trim(),
        notes: appRoleMatch[4]?.trim() || 'Appointed via WhatsApp',
      });
      return {
        action: 'wa_v2_role_appointed',
        reply: `✅ *Appointed ${updated.person_name}* (+91 ${updated.phone}) to *${updated.service_person_code}* (Pin ${updated.pincode})!`,
        buttons: [{ id: 'adm_summary', title: '🛡️ Admin Ops Desk' }],
      };
    } catch (err) {
      return { action: 'wa_v2_role_denied', reply: `⛔ ${err.message}`, buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }] };
    }
  }

  // 8. All Web & Mobile Super-App Module WhatsApp Services (ALL MODULES / RideO / DriveO / RentO / GameO / MoneyO / Wallet / TaskO / TradeO / Career / Book / TourO / ToolO / TVO)
  if (/^(?:all\s+modules|modules|apps|all\s+apps|services|features)$/i.test(lower)) {
    return getAllModulesCatalogResponse(pincode);
  }

  if (/^(?:ride\s+book|book\s+ride|my\s+rides|ride\s+status)/i.test(lower)) {
    return handleRideBookingCommand({ raw, clean10, contactName, hubData });
  }

  if (/^drivo(?:\s+|$)/i.test(lower)) {
    return handleDrivoPartnerCommand({ raw, lower, clean10, contactName });
  }

  if (/^(?:rent\s+book|book\s+rento|book\s+tractor)(?:\s+|$)/i.test(lower)) {
    return handleRentBookingCommand({ raw, clean10, contactName, hubData });
  }

  if (/^(?:gameo|games|rewards|play\s+(?:agri|vocab|jal|game)|redeem\s+(?:testo|farm))(?:\s+|$)/i.test(lower)) {
    return handleGameoAndRewardsCommand({ raw, lower, clean10 });
  }

  if (/^(?:moneyo|wallet|my\s+wallet|balance|coupons)$/i.test(lower)) {
    return handleMoneyoAndWalletCommand({ clean10, hubData });
  }

  if (/^tasko(?:\s+|$)/i.test(lower)) {
    return handleTaskoCommand({ raw, lower, clean10, hubData });
  }

  if (/^tradeo(?:\s+|$)/i.test(lower)) {
    return handleTradeoAndMandiCommand({ raw, clean10, hubData });
  }

  if (/^(?:career|careers|jobs)(?:\s+|$)/i.test(lower)) {
    return handleCareerHubCommand({ raw, hubData });
  }

  if (/^(?:book|booking|book\s+now)(?:\s+(.+))?$/i.test(lower)) {
    return {
      action: 'wa_v2_module_book',
      reply:
        `📅 *AISOLOGY Instant Booking (${pincode})*\n` +
        `Choose what to book right on WhatsApp:\n` +
        `• Auto/Cab Ride -> \`RIDE BOOK <from> to <to>\`\n` +
        `• Tractor / Harvester -> \`RENT BOOK tractor\`\n` +
        `• Shop Vendor Order -> \`SHOPS\` or \`ORDER <Item>\`\n` +
        `🌐 Web Booking Portal: https://crm.aisology.win/book`,
      buttons: [
        { id: 'mod_rideo', title: '🚗 RideO Book' },
        { id: 'act_agri_rento', title: '🚜 RentO Tractors' },
        { id: 'act_browse_shops', title: '🏪 Shop Vendors' },
      ],
    };
  }

  if (/^(?:touro|tour|tours|temple\s+tour|trip\s+plan)(?:\s+(.+))?$/i.test(lower)) {
    return {
      action: 'wa_v2_module_touro',
      reply:
        `🧳 *AISOLOGY TourO — Tamil Nadu Travel & Pilgrimage (${district})*\n` +
        `• Temple & Heritage Circuits (Madurai Meenakshi, Thanjavur, Rameswaram, Kanyakumari)\n` +
        `• Book verified Tour Cab directly: \`RIDE BOOK ${district} to Rameswaram\`\n` +
        `🌐 Plan Multi-Day Tour: https://crm.aisology.win/touro`,
      buttons: [
        { id: 'mod_rideo', title: '🚗 Book Tour Cab' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  if (/^(?:toolo|tools|calculator|emi\s+calc)(?:\s+(.+))?$/i.test(lower)) {
    return handleTooloCalculatorCommand({ raw, lower, district });
  }

  if (/^(?:tvo|video|videos|video\s+studio|watch|deepam)(?:\s+(.+))?$/i.test(lower)) {
    return {
      action: 'wa_v2_module_tvo_video',
      reply:
        `📺 *AISOLOGY TVO & Video Learning Studio*\n` +
        `• Daily 300×8 Samacheer / CBSE / Intl / NEET / TNPSC Video Lectures: send \`DAY 1\` or \`TUTO\`\n` +
        `• Watch Tamil Agri, MSME & Student explainer reels:\n` +
        `🌐 TVO: https://crm.aisology.win/tvo\n🎬 Studio: https://crm.aisology.win/video-studio`,
      buttons: [
        { id: 'act_tuto_lesson', title: '📚 Tuto Lesson' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  return null;
}

function normalizeNfmFlowPayloadToCommand(responseJson) {
  let obj = {};
  if (typeof responseJson === 'string') {
    try {
      obj = JSON.parse(responseJson);
    } catch (_) {
      return { buttonId: '', text: '' };
    }
  } else if (responseJson && typeof responseJson === 'object') {
    obj = responseJson;
  }

  const flowType = String(obj.flow_type || obj.screen_id || obj.action || '').trim().toLowerCase();
  const cleanPin = String(obj.pincode || '625001').replace(/\D/g, '').slice(0, 6) || '625001';
  const promo = String(obj.promo_code || obj.promo || '').trim().toUpperCase();

  if (flowType === 'supro_register' || obj.flow_type === 'register') {
    const role = String(obj.role || 'CUSTOMER').trim().toUpperCase();
    const name = String(obj.full_name || obj.shop_name || obj.name || 'Aisology User').trim();
    return {
      buttonId: '',
      text: `REGISTER ${role} | ${name} | ${cleanPin}${promo ? ` | ${promo}` : ''}`,
    };
  }
  if (flowType === 'supro_subscribe' || obj.flow_type === 'subscribe') {
    const svc = String(obj.service_code || obj.service || 'TUITION').trim().toUpperCase();
    return {
      buttonId: '',
      text: `SUBSCRIBE ${svc}${promo === 'AISHLEE' ? ' AISHLEE' : ''}`,
    };
  }
  if (flowType === 'supro_diet_log' || obj.flow_type === 'diet_log') {
    const meal = String(obj.meal_type || 'Lunch').trim();
    const food = String(obj.food_description || obj.food || 'Idli Sambar').trim();
    const water = Number(obj.hydration_glasses || obj.water || 3);
    return {
      buttonId: '',
      text: `DIET LOG ${meal}: ${food} water ${water}`,
    };
  }
  if (flowType === 'supro_farmer_post' || obj.flow_type === 'farmer_post') {
    const produce = String(obj.produce || obj.crop || 'Tomato').trim();
    const rate = Number(obj.rate || obj.price || 40);
    const qty = Number(obj.quantity || 50);
    const unit = String(obj.unit || 'kg').trim();
    return {
      buttonId: '',
      text: `${produce} ${rate}rs ${qty}${unit} ${cleanPin}`,
    };
  }
  if (flowType === 'supro_pin_appoint' || obj.flow_type === 'pin_appoint') {
    const slot = String(obj.slot_code || `VPAM-${cleanPin}-01`).trim();
    const person = String(obj.person_name || 'Area Staff').trim();
    const phone = String(obj.phone || '').replace(/\D/g, '').slice(-10);
    return {
      buttonId: '',
      text: `APPOINT ROLE ${slot} | ${person} | ${phone}`,
    };
  }

  return {
    buttonId: obj.screen_id ? String(obj.screen_id) : obj.action ? String(obj.action) : '',
    text: obj.command ? String(obj.command) : '',
  };
}

module.exports = {
  isFarmerProduceRateText,
  parseFarmerProduceInput,
  publishFarmerProduceListing,
  normalizeNfmFlowPayloadToCommand,
  handleWaV2ParityQuery,
};
