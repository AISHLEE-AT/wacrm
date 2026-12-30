const assert = require('assert');
const path = require('path');
const fs = require('fs');

// Pre-populate require cache for '../db' and '../services/whatsapp' with deterministic in-memory fakes
const dbPath = path.resolve(__dirname, '../db.js');
const waPath = path.resolve(__dirname, '../services/whatsapp.js');

const memStore = {
  profiles: [
    { phone: '9486335870', whatsapp: '9486335870', full_name: 'HQ Super Admin', pincode: '625001', district: 'Madurai', last_whatsapp_inbound_at: new Date().toISOString(), wa_call_fallback_enabled: true },
    { phone: '6381029380', whatsapp: '6381029380', full_name: 'Madurai Family', pincode: '625001', district: 'Madurai', last_whatsapp_inbound_at: new Date(Date.now() - 30 * 3600 * 1000).toISOString(), wa_call_fallback_enabled: true },
  ],
  families: [],
  subscriptions: [],
  payments: [],
  missedQueue: [],
  pinSlots: [],
  dietLogs: [],
  tutoProgress: [],
  rides: [],
  drivers: [
    { id: 'drv-1', name: 'Muthu Driver', phone: '9888811111', phone_number: '9888811111', vehicle_type: 'auto', vehicle_registration: 'TN58AB1234', status: 'online', pincode: '625001', wallet_balance: 450, pending_commission: 0 },
  ],
  rentoMachinery: [
    { id: 'mach-1', name: 'John Deere 5310 Tractor', tamil_name: 'ஜான் டீர் டிராக்டர்', category: 'tractor', operator_name: 'Senthil Operator', phone: '9777722222', whatsapp_number: '9777722222', rate: 800, unit: 'hr', pincode: '625001', upi_id: '9777722222@upi' },
  ],
  rentoBookings: [],
  gameoBalances: [],
  gameoCoupons: [],
  reminders: [],
  businessProfiles: [],
  marketListings: [
    {
      id: 'mkt-1',
      title: 'Fresh Drumstick & Keerai (முருங்கை & கீரை)',
      category: 'farm_produce',
      price: 35,
      unit: 'per_bundle',
      quantity: 40,
      seller_name: 'Ramasamy Farmer',
      seller_phone: '9842100001',
      seller_whatsapp: '9842100001',
      pincode: '625001',
      district: 'Madurai',
      status: 'approved',
    },
  ],
  simProfileCountOverride: null,
};

let uuidSeq = 1;
const nextUuid = () => `00000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}`;

const fakePool = {
  async query(sql, params = []) {
    const q = String(sql).replace(/\s+/g, ' ').trim();

    if (/SELECT \* FROM public\.profiles/i.test(q) || /SELECT last_whatsapp_inbound_at/i.test(q) || /SELECT pincode, district/i.test(q) || /SELECT family_id, pincode/i.test(q)) {
      const p = String(params[0] || '');
      const found = memStore.profiles.filter((r) => r.phone === p || r.whatsapp === p);
      return { rows: found };
    }
    if (/SELECT COUNT\(\*\) AS cnt FROM public\.profiles WHERE pincode = \$1/i.test(q)) {
      const cnt = memStore.simProfileCountOverride ?? memStore.profiles.filter((r) => r.pincode === params[0]).length;
      return { rows: [{ cnt }] };
    }
    if (/INSERT INTO public\.service_subscriptions/i.test(q)) {
      const row = {
        id: nextUuid(),
        phone: params[0],
        family_id: params[1],
        member_id: params[2],
        service_code: params[3],
        service_name: params[4],
        monthly_price_inr: params[5],
        status: 'pending_payment',
        promo_code_used: null,
        official_upi_mobile: params[6],
        official_upi_vpa: params[7],
        autopay_upi_id: params[8],
        autopay_enabled: false,
        autopay_mandate_ref: null,
        created_at: new Date().toISOString(),
      };
      memStore.subscriptions.push(row);
      return { rows: [row] };
    }
    if (/SELECT \* FROM public\.service_subscriptions WHERE phone = \$1 AND service_code = \$2/i.test(q)) {
      return {
        rows: memStore.subscriptions.filter((s) => s.phone === params[0] && s.service_code === params[1]),
      };
    }
    if (/SELECT id FROM public\.service_subscriptions WHERE phone = \$1 AND service_code = \$2 AND promo_code_used = \$3/i.test(q)) {
      return {
        rows: memStore.subscriptions.filter((s) => s.phone === params[0] && s.service_code === params[1] && s.promo_code_used === params[2] && s.id !== params[3]),
      };
    }
    if (/SELECT \* FROM public\.service_subscriptions WHERE id = \$1/i.test(q)) {
      return { rows: memStore.subscriptions.filter((s) => s.id === params[0]) };
    }
    if (/SELECT \* FROM public\.service_subscriptions WHERE phone = \$1/i.test(q)) {
      return { rows: memStore.subscriptions.filter((s) => s.phone === params[0]) };
    }
    if (/UPDATE public\.service_subscriptions SET status = 'trial_active'/i.test(q)) {
      const s = memStore.subscriptions.find((x) => x.id === params[0]);
      if (s) {
        s.status = 'trial_active';
        s.promo_code_used = params[1];
      }
      return { rows: s ? [s] : [] };
    }
    if (/UPDATE public\.service_subscriptions SET status = 'active_paid'/i.test(q)) {
      const s = memStore.subscriptions.find((x) => x.id === params[0]);
      if (s) {
        s.status = 'active_paid';
        if (params[1]) {
          s.autopay_enabled = true;
          s.autopay_mandate_ref = params[2];
        }
        s.last_payment_ref = params[4];
      }
      return { rows: s ? [s] : [] };
    }
    if (/INSERT INTO public\.subscription_payments/i.test(q)) {
      const row = { id: nextUuid(), subscription_id: params[0], phone: params[1], amount_inr: params[2], utr_or_ref: params[params.length - 1] };
      memStore.payments.push(row);
      return { rows: [row] };
    }
    if (/SELECT \* FROM public\.subscription_payments WHERE phone = \$1/i.test(q)) {
      return { rows: memStore.payments.filter((p) => p.phone === params[0]) };
    }
    if (/SELECT COALESCE\(MAX\(sequence_no\), 0\) \+ 1 AS next_seq FROM public\.wa_missed_notifications_queue/i.test(q)) {
      const items = memStore.missedQueue.filter((i) => i.phone === params[0]);
      const max = items.reduce((m, i) => Math.max(m, i.sequence_no), 0);
      return { rows: [{ next_seq: max + 1 }] };
    }
    if (/INSERT INTO public\.wa_missed_notifications_queue/i.test(q)) {
      const row = {
        id: nextUuid(),
        phone: params[0],
        wa_id: params[1],
        sequence_no: params[2],
        category: params[3],
        title: params[4],
        body: params[5],
        call_fallback_offered: params[6],
        status: 'queued_waiting_wakeup',
        created_at: new Date().toISOString(),
      };
      memStore.missedQueue.push(row);
      return { rows: [row] };
    }
    if (/SELECT \* FROM public\.wa_missed_notifications_queue WHERE phone = \$1 AND status = 'queued_waiting_wakeup'/i.test(q)) {
      return {
        rows: memStore.missedQueue
          .filter((i) => i.phone === params[0] && i.status === 'queued_waiting_wakeup')
          .sort((a, b) => a.sequence_no - b.sequence_no),
      };
    }
    if (/UPDATE public\.wa_missed_notifications_queue SET status = 'delivered'/i.test(q)) {
      const ids = params[0] || [];
      memStore.missedQueue.forEach((i) => {
        if (ids.includes(i.id)) i.status = 'delivered';
      });
      return { rows: [] };
    }
    if (/SELECT \* FROM public\.wa_missed_notifications_queue WHERE phone = \$1/i.test(q)) {
      return { rows: memStore.missedQueue.filter((i) => i.phone === params[0]) };
    }
    if (/INSERT INTO public\.pin_area_service_slots/i.test(q)) {
      let pin, roleType, slotNum, cap, code, isVirtual, personName, kyc, notes;
      if (params.length === 5 && /'PAM'/.test(q)) {
        [pin, slotNum, code, personName, notes] = params;
        roleType = 'PAM';
        cap = 100;
        isVirtual = true;
        kyc = 'virtual_seeded';
      } else {
        [pin, roleType, cap, code, personName, notes] = params;
        slotNum = 1;
        isVirtual = true;
        kyc = 'virtual_seeded';
      }
      let existing = memStore.pinSlots.find((s) => s.pincode === pin && s.role_type === roleType && s.slot_number === slotNum);
      if (!existing) {
        existing = {
          id: nextUuid(),
          pincode: pin,
          role_type: roleType,
          slot_number: slotNum,
          capacity_limit: cap,
          assigned_count: 0,
          service_person_code: code,
          is_virtual: isVirtual,
          person_name: personName,
          phone: null,
          kyc_status: kyc,
          notes,
        };
        memStore.pinSlots.push(existing);
      }
      return { rows: [existing] };
    }
    if (/SELECT \* FROM public\.pin_area_service_slots WHERE pincode = \$1 AND role_type = 'PAM'/i.test(q)) {
      return {
        rows: memStore.pinSlots
          .filter((s) => s.pincode === params[0] && s.role_type === 'PAM')
          .sort((a, b) => a.slot_number - b.slot_number),
      };
    }
    if (/SELECT \* FROM public\.pin_area_service_slots WHERE pincode = \$1/i.test(q)) {
      return { rows: memStore.pinSlots.filter((s) => s.pincode === params[0]) };
    }
    if (/SELECT \* FROM public\.pin_area_service_slots WHERE id::text = \$1/i.test(q)) {
      const k = String(params[0] || '').toUpperCase();
      return {
        rows: memStore.pinSlots.filter((s) => s.id.toUpperCase() === k || s.service_person_code.toUpperCase() === k),
      };
    }
    if (/UPDATE public\.pin_area_service_slots SET assigned_count/i.test(q)) {
      const s = memStore.pinSlots.find((x) => x.id === params[0]);
      if (s) s.assigned_count = Math.min(s.capacity_limit, s.assigned_count + 1);
      return { rows: s ? [s] : [] };
    }
    if (/UPDATE public\.pin_area_service_slots SET is_virtual = FALSE/i.test(q)) {
      const s = memStore.pinSlots.find((x) => x.id === params[0]);
      if (s) {
        s.is_virtual = false;
        s.person_name = params[1];
        s.phone = params[2];
        s.service_person_code = params[3];
        s.kyc_status = 'appointed_verified';
      }
      return { rows: s ? [s] : [] };
    }
    if (/SELECT s\.\*/i.test(q) && /FROM public\.pin_area_service_slots/i.test(q)) {
      return {
        rows: params[0] ? memStore.pinSlots.filter((s) => s.pincode === params[0]) : memStore.pinSlots,
      };
    }
    if (/FROM public\.market_listings/i.test(q)) {
      return { rows: memStore.marketListings };
    }
    if (/INSERT INTO public\.market_listings/i.test(q)) {
      const row = {
        id: nextUuid(),
        seller_name: params[0],
        seller_phone: params[1],
        seller_whatsapp: params[2],
        title: params[4],
        category: params[5],
        price: params[6],
        unit: params[7],
        quantity: params[8],
        pincode: params[10],
        status: 'approved',
      };
      memStore.marketListings.unshift(row);
      return { rows: [row] };
    }
    if (/INSERT INTO public\.business_profiles/i.test(q)) {
      const row = {
        id: nextUuid(),
        owner_phone: params[0],
        owner_name: params[2],
        shop_name: params[3],
        category: params[4],
        pincode: params[9],
      };
      return { rows: [row] };
    }
    if (/INSERT INTO public\.family_diet_logs/i.test(q)) {
      const row = {
        id: nextUuid(),
        phone: params[0],
        meal_type: params[3],
        food_description: params[4],
        estimated_calories: params[5],
        protein_g: params[6],
        hydration_glasses: params[7],
        ai_feedback: params[8],
        pincode: params[9],
      };
      memStore.dietLogs.unshift(row);
      return { rows: [row] };
    }
    if (/SELECT \* FROM public\.family_diet_logs/i.test(q)) {
      return { rows: memStore.dietLogs.filter((l) => l.phone === params[0]) };
    }
    if (/INSERT INTO public\.tuto_session_progress/i.test(q)) {
      memStore.tutoProgress.push({
        user_phone: params[0],
        course_id: params[1],
        day_number: params[2],
        session_number: params[3],
        score_pct: params[4],
      });
      return { rows: [] };
    }
    if (/SELECT session_number, score_pct, updated_at FROM public\.tuto_session_progress/i.test(q)) {
      return {
        rows: memStore.tutoProgress.filter((t) => t.user_phone === params[0] && t.course_id === params[1] && t.day_number === params[2]),
      };
    }
    if (/SELECT COUNT\(\*\) AS cnt FROM public\.tuto_session_progress/i.test(q)) {
      return {
        rows: [{ cnt: memStore.tutoProgress.filter((t) => t.user_phone === params[0] && t.course_id === params[1]).length }],
      };
    }
    if (/FROM public\.pincode_staff_roles/i.test(q)) {
      return { rows: [] };
    }
    if (/INSERT INTO public\.rides/i.test(q)) {
      const row = {
        id: nextUuid(),
        customer_phone: params[0],
        passenger_phone: params[1],
        passenger_name: params[2],
        pickup_address: params[3],
        dropoff_address: params[4],
        estimated_fare: params[5],
        otp: params[6],
        status: 'requested',
      };
      memStore.rides.unshift(row);
      return { rows: [row] };
    }
    if (/UPDATE public\.rides SET status = 'accepted'/i.test(q)) {
      const prefix = String(params[0] || '').replace('%', '');
      const r = memStore.rides.find((x) => x.id.startsWith(prefix) && x.status === 'requested');
      if (r) {
        r.status = 'accepted';
        r.driver_id = params[1];
        r.driver_name = params[2];
        r.driver_phone = params[3];
      }
      return { rows: r ? [r] : [] };
    }
    if (/FROM public\.rides WHERE status = 'requested'/i.test(q)) {
      return { rows: memStore.rides.filter((r) => r.status === 'requested') };
    }
    if (/FROM public\.rides/i.test(q)) {
      return { rows: memStore.rides.filter((r) => r.customer_phone === params[0]) };
    }
    if (/UPDATE public\.drivers SET status = \$2/i.test(q)) {
      const d = memStore.drivers.find((x) => x.phone === params[0] || x.phone_number === params[0]);
      if (d) d.status = params[1];
      return { rows: d ? [d] : [] };
    }
    if (/FROM public\.drivers/i.test(q)) {
      if (params[0] && !/status = 'online'/i.test(q)) {
        return { rows: memStore.drivers.filter((x) => x.phone === params[0] || x.phone_number === params[0]) };
      }
      return { rows: memStore.drivers.filter((x) => x.status === 'online') };
    }
    if (/FROM public\.rento_machinery/i.test(q)) {
      return { rows: memStore.rentoMachinery };
    }
    if (/INSERT INTO public\.rento_bookings/i.test(q)) {
      const row = { id: nextUuid(), machinery_id: params[0], customer_name: params[1], customer_phone: params[2], booking_location: params[3] };
      memStore.rentoBookings.push(row);
      return { rows: [row] };
    }
    if (/INSERT INTO public\.gameo_balances/i.test(q)) {
      let b = memStore.gameoBalances.find((x) => x.user_id === params[0]);
      if (!b) {
        b = { user_id: params[0], testo_points: 100, farm_points: 100, nitro_balance: 0 };
        memStore.gameoBalances.push(b);
      }
      return { rows: [b] };
    }
    if (/UPDATE public\.gameo_balances SET/i.test(q)) {
      const b = memStore.gameoBalances.find((x) => x.user_id === params[0]);
      if (b) {
        if (/testo_points = testo_points \+ 15/i.test(q)) b.testo_points += 15;
        else if (/farm_points = farm_points \+ 15/i.test(q)) b.farm_points += 15;
        else if (/testo_points = GREATEST/i.test(q)) b.testo_points = Math.max(0, b.testo_points - 100);
        else if (/farm_points = GREATEST/i.test(q)) b.farm_points = Math.max(0, b.farm_points - 100);
      }
      return { rows: b ? [b] : [] };
    }
    if (/SELECT .* FROM public\.gameo_balances/i.test(q)) {
      return { rows: memStore.gameoBalances.filter((x) => x.user_id === params[0]) };
    }
    if (/INSERT INTO public\.gameo_coupons/i.test(q)) {
      const row = { user_id: params[0], coupon_code: params[1], reward_type: params[2], points_spent: 100 };
      memStore.gameoCoupons.unshift(row);
      return { rows: [row] };
    }
    if (/SELECT coupon_code.*FROM public\.gameo_coupons/i.test(q)) {
      return { rows: memStore.gameoCoupons.filter((x) => x.user_id === params[0]) };
    }
    if (/INSERT INTO public\.family_reminders/i.test(q)) {
      const row = { id: nextUuid(), phone: params[0], hub_scope: params[1], title: params[2], pincode: params[3], completed: false };
      memStore.reminders.unshift(row);
      return { rows: [row] };
    }
    if (/UPDATE public\.family_reminders SET completed = TRUE/i.test(q)) {
      const prefix = String(params[1] || '').replace('%', '');
      const rem = memStore.reminders.find((x) => x.phone === params[0] && !x.completed && (x.id.startsWith(prefix) || x.title.toLowerCase().includes(prefix.toLowerCase())));
      if (rem) rem.completed = true;
      return { rows: rem ? [rem] : [] };
    }
    if (/FROM public\.family_reminders/i.test(q)) {
      return { rows: memStore.reminders.filter((x) => x.phone === params[0] && !x.completed) };
    }
    if (/FROM public\.business_profiles/i.test(q)) {
      return { rows: memStore.businessProfiles };
    }
    return { rows: [] };
  },
};

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: { pool: fakePool, initDB: async () => {} },
};

const sentWaMessages = [];
require.cache[waPath] = {
  id: waPath,
  filename: waPath,
  loaded: true,
  exports: {
    sendWhatsAppMessage: async (to, text) => {
      sentWaMessages.push({ to, text, type: 'text' });
      return { success: true, messageId: `wamid-${sentWaMessages.length}` };
    },
    sendInteractiveButtons: async (to, text, buttons) => {
      sentWaMessages.push({ to, text, buttons, type: 'buttons' });
      return { success: true, messageId: `wamid-${sentWaMessages.length}` };
    },
    sendInteractiveList: async (to, text) => {
      sentWaMessages.push({ to, text, type: 'list' });
      return { success: true, messageId: `wamid-${sentWaMessages.length}` };
    },
    sendCtaUrlButton: async (to, text) => {
      sentWaMessages.push({ to, text, type: 'cta' });
      return { success: true, messageId: `wamid-${sentWaMessages.length}` };
    },
    notifyAdminWhatsApp: async () => ({ success: true }),
    downloadWhatsAppMedia: async () => null,
    downloadMetaMedia: async (mediaId) => ({
      mimeType: 'audio/ogg',
      base64: Buffer.from(`mock-audio-${mediaId}`).toString('base64'),
      bytes: 24,
    }),
  },
};

const aiRouterReal = require('../services/aiRouter');
aiRouterReal.transcribeAudioMessage = async ({ phone }) =>
  phone === '6381029380' ? 'தக்காளி ஒரு கிலோ 40 ரூபாய் 625001' : null;

const subSvc = require('../services/waSubscriptionService');
const queueSvc = require('../services/waMissedQueueService');
const pinSvc = require('../services/pincodeAdminService');
const examSvc = require('../services/waExamCoachingService');
const dietSvc = require('../services/familyDietService');
const waParity = require('../services/waV2ParityHandlers');
const payRouter = require('../routes/pay');
const ecoRouter = require('../routes/ecosystem360');

async function runTests() {
  console.log('1. Testing separate ₹99 subscriptions, AISHLEE promo, 9486335870 UPI & no "bix" naming...');
  assert.strictEqual(subSvc.MONTHLY_PRICE_INR, 99);
  assert.strictEqual(subSvc.OFFICIAL_UPI_MOBILE, '9486335870');
  assert.strictEqual(subSvc.TRIAL_PROMO_CODE, 'AISHLEE');
  assert.strictEqual(Object.keys(subSvc.SERVICE_CATALOG).length, 5);
  assert(!JSON.stringify(subSvc.SERVICE_CATALOG).toLowerCase().includes('bix'), 'Must use Shop Vendor, never bix');

  const tuitionSub = await subSvc.subscribeSeparateService({
    phone: '6381029380',
    serviceCode: 'TUITION_SCHOOL',
    promoCode: 'AISHLEE',
    enableAutopay: true,
  });
  assert.strictEqual(tuitionSub.subscription.status, 'trial_active');
  assert.strictEqual(tuitionSub.subscription.promo_code_used, 'AISHLEE');
  assert(tuitionSub.upi_payment.upi_pay_link.includes('9486335870%40upi'));
  assert(tuitionSub.upi_payment.autopay_mandate_link.includes('upi://mandate'));
  assert(tuitionSub.upi_payment.autopay_mandate_link.includes('recur=MONTHLY'));
  assert(tuitionSub.upi_payment.qr_data_uri.startsWith('data:image/png;base64,'));

  // Same family phone subscribing to a SECOND separate service keeps billing independent
  const farmerSub = await subSvc.subscribeSeparateService({
    phone: '6381029380',
    serviceCode: 'FARMER_MARKETPLACE',
    promoCode: '',
    enableAutopay: true,
  });
  assert.strictEqual(farmerSub.subscription.status, 'pending_payment');
  const paidFarmer = await subSvc.confirmSubscriptionPayment({
    subscriptionId: farmerSub.subscription.id,
    utrOrRef: 'UTR99887766',
    enableAutopay: true,
  });
  assert.strictEqual(paidFarmer.subscription.status, 'active_paid');
  assert.strictEqual(paidFarmer.subscription.autopay_enabled, true);

  console.log('2. Testing 12h Wait Mode, Call Fallback (+919486335870), and strictly ordered Missed Queue...');
  const q1 = await queueSvc.enqueueOrSendWhatsApp({
    phone: '6381029380',
    category: 'TUITION',
    title: 'First Alert',
    body: 'Hour 1 Samacheer Math',
  });
  const q2 = await queueSvc.enqueueOrSendWhatsApp({
    phone: '6381029380',
    category: 'DIET',
    title: 'Second Alert',
    body: 'Drink water + Keerai lunch',
  });
  assert.strictEqual(q1.action, 'WAIT_QUEUED_ORDERLY');
  assert.strictEqual(q1.sequence_no, 1);
  assert.strictEqual(q2.sequence_no, 2);
  assert.strictEqual(q1.call_fallback_tel, 'tel:+919486335870');
  const flushed = await queueSvc.flushMissedQueueInOrder('6381029380', '916381029380', { dispatchWhatsApp: true });
  assert.strictEqual(flushed.delivered_count, 2);
  assert.strictEqual(flushed.items[0].sequence_no, 1);
  assert.strictEqual(flushed.items[1].sequence_no, 2);
  assert(flushed.catchup_text.indexOf('#1') < flushed.catchup_text.indexOf('#2'));

  console.log('3. Testing 1 PAM per 100 Users & Auto-Seeded Virtual Pin Area Service Roles...');
  memStore.simProfileCountOverride = 205;
  const allocatedSlot = await pinSvc.allocatePamSlotForUser('625001', '6381029380');
  assert(allocatedSlot);
  const allPinSlots = memStore.pinSlots.filter((s) => s.pincode === '625001');
  const pamSlots = allPinSlots.filter((s) => s.role_type === 'PAM');
  assert.strictEqual(pamSlots.length, 3, '205 users should auto-scale to 3 PAM slots (1:100)');
  assert(allPinSlots.some((s) => s.role_type === 'TUTOR_SME' && s.is_virtual === true));
  assert(allPinSlots.some((s) => s.role_type === 'VENDOR_LIAISON' && s.is_virtual === true));
  const appointed = await pinSvc.appointPinRoleSlot({
    actorPhone: '9486335870',
    slotIdOrCode: 'VPAM-625001-01',
    personName: 'Karthik PAM',
    targetPhone: '9000011111',
  });
  assert.strictEqual(appointed.is_virtual, false);
  assert.strictEqual(appointed.service_person_code, 'PAM-625001-01');

  console.log('4. Testing 300-Day x 8-Session Tuition across Samacheer, CBSE, International, College & Competitive...');
  assert(examSvc.EXAM_TRACK_CATALOG.some((t) => t.key === 'international'));
  assert(examSvc.EXAM_TRACK_CATALOG.some((t) => t.key === 'college'));
  assert.strictEqual(examSvc.resolveExamTrack('intl_igcse', 'INTL').key, 'international');
  assert.strictEqual(examSvc.resolveExamTrack('college_engg').key, 'college_engg');
  assert.strictEqual(examSvc.resolveExamTrack('ias_upsc').key, 'upsc');
  assert.strictEqual(examSvc.resolveExamTrack('neet_ug').key, 'neet');
  assert.strictEqual(examSvc.resolveExamTrack('jee_main').key, 'jee');
  assert.strictEqual(examSvc.resolveExamTrack('tnpsc_group_4').key, 'tnpsc_4');
  const dayPlan = await examSvc.get300x8DaySchedule({
    phone: '6381029380',
    trackInput: 'intl_igcse',
    board: 'INTL',
    dayNumber: 120,
  });
  assert.strictEqual(dayPlan.total_days, 365);
  assert.strictEqual(dayPlan.sessions_per_day, 8);
  assert.strictEqual(dayPlan.total_sessions, 2920);
  assert.strictEqual(dayPlan.sessions.length, 8);
  assert.strictEqual(dayPlan.school_board, 'INTL');

  console.log('5. Testing Tamil Diet AI analysis, Farmer Produce rate parser & WhatsApp parity handlers...');
  const dietOut = await dietSvc.logFamilyDietMeal({
    phone: '6381029380',
    meal_type: 'Lunch',
    food_description: '3 Idli Sambar Keerai',
    hydration_glasses: 4,
  });
  assert(dietOut.analysis.estimated_calories > 0);
  assert(dietOut.local_farmer_diet_matches.length >= 1);

  const parsedFarm = waParity.parseFarmerProduceInput('Tomato 45rs 50kg 625001');
  assert.strictEqual(parsedFarm.price, 45);
  assert.strictEqual(parsedFarm.unit, 'per_kg');
  assert.strictEqual(parsedFarm.pincode, '625001');

  const waResFarm = await waParity.handleWaV2ParityQuery({
    raw: 'Tomato 45rs 50kg 625001',
    lower: 'tomato 45rs 50kg 625001',
    clean10: '6381029380',
    contactName: 'Madurai Farmer',
    hubData: { geo: { pincode: '625001', district: 'Madurai' }, profile: { full_name: 'Madurai Farmer' } },
  });
  assert.strictEqual(waResFarm.action, 'wa_v2_farmer_listed');

  const waResVendor = await waParity.handleWaV2ParityQuery({
    raw: 'REGISTER VENDOR | Sri Murugan Stores | 625001 | AISHLEE',
    lower: 'register vendor | sri murugan stores | 625001 | aishlee',
    clean10: '9842100099',
    contactName: 'Murugan',
    hubData: { geo: { pincode: '625001', district: 'Madurai' } },
  });
  assert.strictEqual(waResVendor.action, 'wa_v2_reg_vendor');

  console.log('6. Checking Express route order safety in pay.js and ecosystem360.js...');
  const payRoutes = payRouter.stack.filter((l) => l.route).map((l) => l.route.path);
  const subCatIdx = payRoutes.indexOf('/subscriptions/catalog');
  const qrIdx = payRoutes.indexOf('/sub/:id/qr.png');
  const catchAllIdx = payRoutes.indexOf('/:orderNo');
  assert(subCatIdx >= 0 && qrIdx >= 0 && catchAllIdx > qrIdx, 'Subscription routes must be mounted BEFORE /:orderNo catch-all');

  const ecoRoutes = ecoRouter.stack.filter((l) => l.route).map((l) => l.route.path);
  assert(ecoRoutes.includes('/diet') && ecoRoutes.includes('/education/300x8') && ecoRoutes.includes('/wa/wakeup-flush') && ecoRoutes.includes('/admin/pin-slots'));

  // Confirm SQL schema file exists & contains all v2 tables
  const sqlContent = fs.readFileSync(path.resolve(__dirname, '../schema_supro_v2_upgrade.sql'), 'utf8');
  for (const tbl of [
    'service_subscriptions',
    'subscription_payments',
    'wa_missed_notifications_queue',
    'pin_area_service_slots',
    'family_diet_profiles',
    'family_diet_logs',
    'tuto_session_progress',
  ]) {
    assert(sqlContent.includes(tbl), `Schema missing table ${tbl}`);
  }

  console.log('7. Running live Express HTTP integration tests across /api/pay & /api/360 routes...');
  const express = require('express');
  const http = require('http');
  const jwt = require('jsonwebtoken');
  const { JWT_SECRET } = require('../middleware/auth');

  const app = express();
  app.use(express.json());
  app.use('/api/pay', payRouter);
  app.use('/api/360', ecoRouter);

  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const adminToken = jwt.sign({ phone: '9486335870', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });

  try {
    const catRes = await fetch(`${base}/api/pay/subscriptions/catalog`);
    assert.strictEqual(catRes.status, 200, 'Catalog must not hit /:orderNo');
    const catJson = await catRes.json();
    assert.strictEqual(catJson.official_upi_mobile, '9486335870');
    assert.strictEqual(catJson.monthly_price_inr, 99);
    assert.strictEqual(catJson.trial_promo_code, 'AISHLEE');

    const subPost = await fetch(`${base}/api/pay/subscriptions/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9123456789', service_code: 'SHOP_VENDOR_SUPPORT', promo_code: 'AISHLEE', enable_autopay: true }),
    });
    assert.strictEqual(subPost.status, 201);
    const subJson = await subPost.json();
    assert.strictEqual(subJson.subscription.status, 'trial_active');

    const qrRes = await fetch(`${base}/api/pay/sub/${encodeURIComponent(subJson.subscription.id)}/qr.png`);
    assert.strictEqual(qrRes.status, 200);
    assert(qrRes.headers.get('content-type').includes('image/png'));
    const qrBuf = Buffer.from(await qrRes.arrayBuffer());
    assert.strictEqual(qrBuf[0], 0x89, 'QR PNG signature byte 0');
    assert.strictEqual(qrBuf[1], 0x50, 'QR PNG signature byte 1');

    const unauthAdmin = await fetch(`${base}/api/360/admin/pin-slots?pincode=625001`);
    assert.strictEqual(unauthAdmin.status, 401);

    const authAdmin = await fetch(`${base}/api/360/admin/pin-slots?pincode=625001`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(authAdmin.status, 200);
    const pinJson = await authAdmin.json();
    assert.strictEqual(pinJson.pam_rule, '1 PAM per 100 users');
    assert(pinJson.slots.length >= 6);

    const schedRes = await fetch(`${base}/api/360/education/300x8?phone=6381029380&track=college_engg&day=5`);
    assert.strictEqual(schedRes.status, 200);
    const schedJson = await schedRes.json();
    assert.strictEqual(schedJson.sessions.length, 8);
    assert.strictEqual(schedJson.day_number, 5);

    const simRes = await fetch(`${base}/api/360/wa/simulate-inbound`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '6381029380', text: 'PLANS' }),
    });
    assert.strictEqual(simRes.status, 200);
    const simJson = await simRes.json();
    assert.strictEqual(simJson.response.action, 'wa_v2_plans');
    assert(simJson.response.reply.includes('9486335870'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('8. Testing Voice-Note Produce Auto-Publish, Expired-Window Wait Queue Pulse, Flow nfm_reply & Secondary Shortcodes...');
  const { handleWhatsAppAssistant } = require('../services/suproAiHub');
  const autoBotSvc = require('../services/autoBotEngine');

  // Tamil voice rate parsing + real handleWhatsAppAssistant audio pipeline
  assert.strictEqual(waParity.isFarmerProduceRateText('தக்காளி ஒரு கிலோ 40 ரூபாய் 625001'), true);
  const preCount = memStore.marketListings.length;
  await handleWhatsAppAssistant({
    from_number: '916381029380',
    contactName: 'Madurai Farmer',
    msgType: 'audio',
    mediaId: 'aud-tamil-tomato-40',
    text: '[audio]',
    conversationId: null,
    customerId: null,
  });
  assert.strictEqual(memStore.marketListings.length, preCount + 1, 'Voice note produce+rate must auto-publish');
  assert.strictEqual(memStore.marketListings[0].price, 40);

  // Expired-window 12h pulse automatically queues Wait Mode alert instead of template spam
  const pulseOut = await autoBotSvc.send12HourCheckInForPhone('6381029380');
  assert.strictEqual(pulseOut.sent, false);
  assert.strictEqual(pulseOut.queued, true);

  // Native Meta Flow nfm_reply normalizer across all 5 SuprO flows
  const regFlow = waParity.normalizeNfmFlowPayloadToCommand(
    JSON.stringify({ flow_type: 'supro_register', role: 'VENDOR', shop_name: 'Kaveri Mart', pincode: '620001', promo_code: 'AISHLEE' })
  );
  assert.strictEqual(regFlow.text, 'REGISTER VENDOR | Kaveri Mart | 620001 | AISHLEE');
  const subFlow = waParity.normalizeNfmFlowPayloadToCommand({ flow_type: 'supro_subscribe', service_code: 'TUITION', promo_code: 'AISHLEE' });
  assert.strictEqual(subFlow.text, 'SUBSCRIBE TUITION AISHLEE');
  const dietFlow = waParity.normalizeNfmFlowPayloadToCommand({ flow_type: 'supro_diet_log', meal_type: 'Dinner', food_description: '3 Idli Sambar', hydration_glasses: 4 });
  assert.strictEqual(dietFlow.text, 'DIET LOG Dinner: 3 Idli Sambar water 4');
  const farmFlow = waParity.normalizeNfmFlowPayloadToCommand({ flow_type: 'supro_farmer_post', produce: 'Onion', rate: 55, quantity: 30, unit: 'kg', pincode: '625001' });
  assert.strictEqual(farmFlow.text, 'Onion 55rs 30kg 625001');
  const pinFlow = waParity.normalizeNfmFlowPayloadToCommand({ flow_type: 'supro_pin_appoint', slot_code: 'VPAM-625001-01', person_name: 'Arjun', phone: '9888877777' });
  assert.strictEqual(pinFlow.text, 'APPOINT ROLE VPAM-625001-01 | Arjun | 9888877777');

  // Secondary module short-codes (BOOK / TOURO / TOOLO / TVO)
  for (const [cmd, expectedAction] of [
    ['BOOK', 'wa_v2_module_book'],
    ['TOURO', 'wa_v2_module_touro'],
    ['TOOLO 1500', 'wa_v2_module_toolo'],
    ['TVO', 'wa_v2_module_tvo_video'],
  ]) {
    const r = await waParity.handleWaV2ParityQuery({
      raw: cmd,
      lower: cmd.toLowerCase(),
      clean10: '6381029380',
      contactName: 'User',
      hubData: { geo: { pincode: '625001', district: 'Madurai' } },
    });
    assert.strictEqual(r?.action, expectedAction, `Expected ${cmd} -> ${expectedAction}`);
  }

  console.log('9. Testing All-Modules Interactive Catalog & Full Web/Mobile Service Parity (RideO, DriveO, RentO, GameO, MoneyO, TaskO, TradeO, Career, ToolO)...');
  const waDb = require('../services/waDbProcessor');
  const modList = await waDb.processWhatsAppDbQuery({
    text: 'ALL MODULES',
    clean10: '6381029380',
    contactName: 'Madurai User',
    hubData: { geo: { pincode: '625001', district: 'Madurai' } },
  });
  assert.strictEqual(modList.action, 'wa_all_modules_catalog');
  assert(Array.isArray(modList.listSections) && modList.listSections.length === 3);

  const rideRes = await waDb.processWhatsAppDbQuery({
    text: 'BOOK RIDE Periyar to Mattuthavani',
    clean10: '6381029380',
    contactName: 'Madurai Rider',
    hubData: { geo: { pincode: '625001', district: 'Madurai' } },
  });
  assert.strictEqual(rideRes.action, 'wa_rideo_booked');
  assert.strictEqual(rideRes.ride.status, 'requested');

  const acceptRes = await waDb.processWhatsAppDbQuery({
    text: `DRIVO ACCEPT ${String(rideRes.ride.id).slice(0, 8)}`,
    clean10: '9888811111',
    contactName: 'Muthu Driver',
    hubData: { geo: { pincode: '625001', district: 'Madurai' } },
  });
  assert.strictEqual(acceptRes.action, 'wa_drivo_accepted');
  assert.strictEqual(acceptRes.ride.status, 'accepted');

  const rentRes = await waDb.processWhatsAppDbQuery({
    text: 'RENT BOOK tractor',
    clean10: '6381029380',
    contactName: 'Farmer',
    hubData: { geo: { pincode: '625001', district: 'Madurai' } },
  });
  assert.strictEqual(rentRes.action, 'wa_rento_booked');

  const playRes = await waDb.processWhatsAppDbQuery({ text: 'PLAY VOCAB', clean10: '6381029380', contactName: 'Student', hubData: {} });
  assert.strictEqual(playRes.action, 'wa_gameo_played');
  assert.strictEqual(playRes.balance.testo_points, 115);

  const redeemRes = await waDb.processWhatsAppDbQuery({ text: 'REDEEM TESTO', clean10: '6381029380', contactName: 'Student', hubData: {} });
  assert.strictEqual(redeemRes.action, 'wa_gameo_redeemed');
  assert(redeemRes.coupon_code.startsWith('SUPRO-TESTO-'));

  const walletRes = await waDb.processWhatsAppDbQuery({ text: 'WALLET', clean10: '6381029380', contactName: 'Family', hubData: { geo: { pincode: '625001' } } });
  assert.strictEqual(walletRes.action, 'wa_moneyo_wallet');
  assert(walletRes.reply.includes('9486335870'));

  const taskAdd = await waDb.processWhatsAppDbQuery({ text: 'TASKO ADD Buy millet seeds', clean10: '6381029380', contactName: 'Family', hubData: { geo: { pincode: '625001' } } });
  assert.strictEqual(taskAdd.action, 'wa_tasko_added');
  const taskDone = await waDb.processWhatsAppDbQuery({ text: `TASKO DONE ${String(taskAdd.task.id).slice(0, 8)}`, clean10: '6381029380', contactName: 'Family', hubData: {} });
  assert.strictEqual(taskDone.action, 'wa_tasko_done');

  const tradeRes = await waDb.processWhatsAppDbQuery({ text: 'TRADEO Tomato', clean10: '6381029380', contactName: 'Buyer', hubData: { geo: { pincode: '625001' } } });
  assert.strictEqual(tradeRes.action, 'wa_tradeo_mandi');

  const careerRes = await waDb.processWhatsAppDbQuery({ text: 'CAREER NEET', clean10: '6381029380', contactName: 'Student', hubData: {} });
  assert.strictEqual(careerRes.action, 'wa_career_hub');

  const emiRes = await waDb.processWhatsAppDbQuery({ text: 'TOOLO EMI 100000 12 12', clean10: '6381029380', contactName: 'User', hubData: {} });
  assert.strictEqual(emiRes.action, 'wa_toolo_emi');
  const cutRes = await waDb.processWhatsAppDbQuery({ text: 'TOOLO CUTOFF 190 185 180', clean10: '6381029380', contactName: 'User', hubData: {} });
  assert.strictEqual(cutRes.action, 'wa_toolo_cutoff');

  console.log('ALL SUPRO V2 MERGER TESTS PASSED CLEANLY!');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
