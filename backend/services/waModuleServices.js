const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { sendWhatsAppMessage } = require('./whatsapp');
const { createShopOrderAndPayLinks, dispatchWhatsAppOrderPaymentOptions } = require('./waUpiPayService');
const { listSubscriptionsForPhone } = require('./waSubscriptionService');

const MOD_TAP_TO_CMD = {
  mod_rideo: 'MY RIDES',
  mod_drivo: 'DRIVO',
  mod_rento: 'TRACTOR',
  mod_tradeo: 'TRADEO',
  mod_moneyo: 'MONEYO',
  mod_wallet: 'WALLET',
  mod_gameo: 'GAMEO',
  mod_career: 'CAREER',
  mod_tasko: 'TASKO',
  mod_toolo: 'TOOLO',
  mod_touro: 'TOURO',
  mod_tvo: 'TVO',
  mod_book: 'BOOK',
  mod_subs: 'PLANS',
  mod_diet: 'DIET',
  mod_day1: 'DAY 1',
  mod_farmers: 'FARMER LIST',
};

function getAllModulesCatalogResponse(pincode = '625001') {
  return {
    action: 'wa_all_modules_catalog',
    headerText: 'AISOLOGY Complete App',
    footerText: 'Courses, Exams, AI Helper & Family Services',
    listButtonLabel: 'Browse Modules',
    listSections: [
      {
        title: 'Mobility & Rentals',
        rows: [
          { id: 'mod_rideo', title: '🚗 RideO Auto & Cab', description: 'Book ride (RIDE BOOK A to B) or check drivers' },
          { id: 'mod_drivo', title: '🚕 DriveO Partner App', description: 'Driver online toggle, open ride jobs & accept' },
          { id: 'mod_rento', title: '🚜 RentO Tractors & Tools', description: 'Book farm machinery with instant 0% UPI QR' },
          { id: 'mod_touro', title: '🧳 TourO Travel & Temple', description: 'TN tour circuits + verified local cabs' },
        ],
      },
      {
        title: 'Trade, Finance & Work',
        rows: [
          { id: 'mod_tradeo', title: '🤝 TradeO & Mandi B2B', description: 'Farm-to-shop bulk produce & local suppliers' },
          { id: 'mod_moneyo', title: '💰 MoneyO & Wallet', description: 'Income, spend, Udhaar, coupons & ₹99 plans' },
          { id: 'mod_subs', title: '💳 ₹99 Services & AISHLEE', description: 'Separate ₹99 subscriptions & 9486335870 QR' },
          { id: 'mod_tasko', title: '✅ TaskO & Family Diet', description: 'Daily tasks, 300x8 checklist & Tamil diet' },
        ],
      },
      {
        title: 'Study, Games & Utility',
        rows: [
          { id: 'mod_gameo', title: '🎮 GameO & Rewards Hub', description: 'Agri Scholar, Vocab & redeem AISOLOGY coupons' },
          { id: 'mod_career', title: '🎯 Career Hub & ToolO', description: 'TNEA/NEET/Govt roadmaps, EMI, GST, TVO' },
        ],
      },
    ],
    reply:
      `🌟 *AISOLOGY Complete WhatsApp Service Directory (${pincode})*\n\n` +
      `Tap any module in *Browse Modules* below or send these direct WhatsApp commands:\n` +
      `• *Mobility & Bookings:* \`RIDE BOOK <from> to <to>\`, \`DRIVO\`, \`RENT BOOK <machine>\`, \`BOOK\`, \`TOURO\`\n` +
      `• *Farm & Commerce:* \`<Produce> <Rate>rs\`, \`FARMER LIST\`, \`SHOPS\`, \`REGISTER VENDOR\`, \`TRADEO\`, \`ORDER <Item>\`\n` +
      `• *Finance & Plans:* \`PLANS\`, \`SUBSCRIBE <SVC> AISHLEE\`, \`MONEYO\`, \`WALLET\`, \`KHATA\`\n` +
      `• *Tuition & Career:* \`DAY 1\` (300×8), \`MOCK\`, \`TUTO\`, \`QUIZ\`, \`CAREER\`, \`GAMEO\`, \`REWARDS\`\n` +
      `• *Family, Civic & Utility:* \`DIET\`, \`TASKO\`, \`TOOLO EMI ...\`, \`TVO\`, \`SOS\`, \`PETITION\`, \`PIN SLOTS\``,
  };
}

async function handleRideBookingCommand({ raw, clean10, contactName, hubData }) {
  const pincode = hubData?.geo?.pincode || '625001';
  const bookMatch = raw.match(/^(?:ride\s+book|book\s+ride)\s+(.+?)\s+(?:to|->|-)\s+(.+)$/i);
  if (bookMatch) {
    const pickup = bookMatch[1].trim().slice(0, 120);
    const dropoff = bookMatch[2].trim().slice(0, 120);
    const otp = String(Math.floor(1000 + Math.random() * 9000));
    const estFare = 80;
    const passengerName = hubData?.profile?.full_name || contactName || `Rider ${clean10.slice(-4)}`;

    const ins = await pool.query(
      `INSERT INTO public.rides (
         customer_phone, passenger_phone, passenger_name, service_type, vehicle_category,
         pickup_address, dropoff_address, estimated_fare, fare, otp_pin, otp, status, created_at, updated_at
       ) VALUES ($1,$2,$3,'auto','auto',$4,$5,$6,$6,$7,$7,'requested',NOW(),NOW())
       RETURNING id, pickup_address, dropoff_address, estimated_fare, otp, status`,
      [clean10, clean10, passengerName, pickup, dropoff, estFare, otp]
    );
    const ride = ins.rows[0];

    const drvRes = await pool.query(
      `SELECT id, name, phone, phone_number, vehicle_type, vehicle_registration
       FROM public.drivers
       WHERE status = 'online'
       ORDER BY (CASE WHEN pincode = $1 THEN 0 ELSE 1 END), last_location_update DESC NULLS LAST
       LIMIT 2`,
      [pincode]
    ).catch(() => ({ rows: [] }));

    for (const d of drvRes.rows) {
      const targetPhone = d.phone || d.phone_number;
      if (targetPhone) {
        sendWhatsAppMessage(
          targetPhone,
          `🚕 *New RideO Request (${pincode})*\nFrom: *${pickup}*\nTo: *${dropoff}*\nPassenger: ${passengerName} (+91 ${clean10})\nReply \`DRIVO ACCEPT ${String(ride.id).slice(0, 8)}\` to accept!`
        ).catch(() => {});
      }
    }

    const drvLine = drvRes.rows[0]
      ? `\n🚗 *Notified Driver:* ${drvRes.rows[0].name || 'Partner'} (${drvRes.rows[0].vehicle_type || 'Auto'})`
      : '\n📡 _Broadcasting to nearby RideO/DriveO drivers in your area._';

    return {
      action: 'wa_rideo_booked',
      ride,
      reply:
        `🚕 *RideO Booked Successfully!*\n` +
        `🆔 Ride ID: \`${String(ride.id).slice(0, 8)}\`\n` +
        `📍 *Pickup:* ${pickup}\n` +
        `🏁 *Drop:* ${dropoff}\n` +
        `🔐 *Ride Start OTP:* *${otp}*\n` +
        `💵 Est. Base Fare: ₹${estFare} (0% commission)${drvLine}\n\n` +
        `Check status anytime: \`MY RIDES\``,
      buttons: [
        { id: 'mod_rideo', title: '🚕 My Rides' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  // MY RIDES status lookup
  const rRes = await pool.query(
    `SELECT id, pickup_address, dropoff_address, status, otp, driver_name, driver_phone, estimated_fare
     FROM public.rides
     WHERE RIGHT(REGEXP_REPLACE(COALESCE(customer_phone, passenger_phone, ''), '\\D', '', 'g'), 10) = $1
     ORDER BY created_at DESC LIMIT 4`,
    [clean10]
  ).catch(() => ({ rows: [] }));
  const lines = rRes.rows.map((r, i) =>
    `${i + 1}. \`${String(r.id).slice(0, 8)}\` *${r.pickup_address}* → *${r.dropoff_address}* • *${String(r.status).toUpperCase()}*${r.driver_name ? ` (${r.driver_name})` : ''}${r.otp ? ` • OTP ${r.otp}` : ''}`
  );
  return {
    action: 'wa_rideo_list',
    reply:
      `🚗 *Your RideO Bookings (${pincode})*\n\n` +
      (lines.length ? lines.join('\n') : 'No rides booked yet.') +
      `\n\nBook instantly: \`RIDE BOOK Madurai Periyar to Mattuthavani\``,
    buttons: [
      { id: 'act_fam_ride', title: '🚗 Nearby Drivers' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

async function handleDrivoPartnerCommand({ raw, lower, clean10, contactName }) {
  if (/^drivo\s+(online|offline)$/i.test(lower)) {
    const newStatus = lower.endsWith('online') ? 'online' : 'offline';
    const upd = await pool.query(
      `UPDATE public.drivers
       SET status = $2, last_location_update = NOW(), updated_at = NOW()
       WHERE RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(phone, ''), phone_number, ''), '\\D', '', 'g'), 10) = $1
       RETURNING id, name, vehicle_type, status, wallet_balance`,
      [clean10, newStatus]
    );
    const d = upd.rows[0];
    if (!d) {
      return {
        action: 'wa_drivo_unregistered',
        reply: `🚕 *DriveO Partner Status*\nNo driver profile mapped to +91 ${clean10}. Register via \`REGISTER PARTNER | ${contactName || 'Driver'} | 625001\` or in AISOLOGY App DriveO tab.`,
        buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
      };
    }
    return {
      action: 'wa_drivo_status_updated',
      driver: d,
      reply: `✅ *DriveO Status: ${String(d.status).toUpperCase()}*\nDriver: *${d.name || clean10}* (${d.vehicle_type || 'Auto'})\nWallet: ₹${d.wallet_balance || 0}`,
      buttons: [
        { id: 'mod_drivo', title: '📋 Open Ride Jobs' },
        { id: 'act_open_hubs', title: '🏠 Master Menu' },
      ],
    };
  }

  const accMatch = raw.match(/^drivo\s+accept\s+([a-zA-Z0-9-]+)$/i);
  if (accMatch) {
    const prefix = accMatch[1].trim();
    const drvRes = await pool.query(
      `SELECT id, name, phone, phone_number, vehicle_type, vehicle_registration
       FROM public.drivers
       WHERE RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(phone, ''), phone_number, ''), '\\D', '', 'g'), 10) = $1
       LIMIT 1`,
      [clean10]
    );
    const d = drvRes.rows[0];
    const upd = await pool.query(
      `UPDATE public.rides
       SET status = 'accepted',
           driver_id = COALESCE($2, driver_id),
           driver_name = COALESCE($3, driver_name),
           driver_phone = COALESCE($4, driver_phone),
           vehicle_model = COALESCE($5, vehicle_model),
           vehicle_number = COALESCE($6, vehicle_number),
           updated_at = NOW()
       WHERE id::text LIKE $1 AND status = 'requested'
       RETURNING *`,
      [
        `${prefix}%`,
        d?.id || null,
        d?.name || contactName || `Driver ${clean10.slice(-4)}`,
        clean10,
        d?.vehicle_type || 'Auto',
        d?.vehicle_registration || '',
      ]
    );
    const r = upd.rows[0];
    if (!r) {
      return {
        action: 'wa_drivo_accept_miss',
        reply: `Ride \`${prefix}\` is no longer open or was already accepted. Send \`DRIVO\` to see live requests.`,
        buttons: [{ id: 'mod_drivo', title: '📋 Refresh Jobs' }],
      };
    }
    const passengerWa = r.customer_phone || r.passenger_phone;
    if (passengerWa) {
      sendWhatsAppMessage(
        passengerWa,
        `✅ *DriveO Driver Assigned!* (\`${String(r.id).slice(0, 8)}\`)\nDriver: *${r.driver_name}* (+91 ${clean10})\nVehicle: ${r.vehicle_model || 'Auto'} ${r.vehicle_number || ''}\n🔐 Start OTP: *${r.otp || r.otp_pin || 'Ask driver'}*`
      ).catch(() => {});
    }
    return {
      action: 'wa_drivo_accepted',
      ride: r,
      reply: `✅ *Ride Accepted (\`${String(r.id).slice(0, 8)}\`)!*\nPickup: *${r.pickup_address}* → *${r.dropoff_address}*\nPassenger: +91 ${passengerWa || 'N/A'}`,
      buttons: [{ id: 'mod_drivo', title: '📋 Open Jobs' }],
    };
  }

  const [drvRes, openRes] = await Promise.all([
    pool.query(
      `SELECT name, vehicle_type, status, wallet_balance, pending_commission
       FROM public.drivers
       WHERE RIGHT(REGEXP_REPLACE(COALESCE(NULLIF(phone, ''), phone_number, ''), '\\D', '', 'g'), 10) = $1 LIMIT 1`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT id, pickup_address, dropoff_address, estimated_fare, passenger_phone
       FROM public.rides WHERE status = 'requested' ORDER BY created_at DESC LIMIT 5`
    ).catch(() => ({ rows: [] })),
  ]);
  const drv = drvRes.rows[0];
  const openLines = openRes.rows.map((r, i) =>
    `${i + 1}. \`${String(r.id).slice(0, 8)}\` ${r.pickup_address} → ${r.dropoff_address} (₹${r.estimated_fare || 80})`
  );
  return {
    action: 'wa_drivo_desk',
    reply:
      `🚕 *DriveO Partner Desk (+91 ${clean10})*\n` +
      (drv
        ? `Status: *${String(drv.status).toUpperCase()}* • Wallet: *₹${drv.wallet_balance || 0}*\n`
        : 'Toggle status: `DRIVO ONLINE` / `DRIVO OFFLINE`\n') +
      `\n*Open Ride Requests:*\n${openLines.length ? openLines.join('\n') : '  No open ride requests right now.'}\n\n` +
      `Accept ride: \`DRIVO ACCEPT <RideID_Prefix>\``,
    buttons: [
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

async function handleRentBookingCommand({ raw, clean10, contactName, hubData }) {
  const m = raw.match(/^(?:rent\s+book|book\s+rento|book\s+tractor)\s+(.+)$/i);
  const query = m ? m[1].trim() : 'tractor';
  const pincode = hubData?.geo?.pincode || '625001';
  const customerName = hubData?.profile?.full_name || contactName || `Farmer ${clean10.slice(-4)}`;

  const mRes = await pool.query(
    `SELECT * FROM public.rento_machinery
     WHERE name ILIKE $1 OR category ILIKE $1 OR COALESCE(tamil_name, '') ILIKE $1
     ORDER BY (CASE WHEN pincode = $2 THEN 0 ELSE 1 END), created_at DESC LIMIT 1`,
    [`%${query}%`, pincode]
  );
  const mach = mRes.rows[0];
  if (!mach) {
    return {
      action: 'wa_rento_none',
      reply: `🚜 No machinery matching *"${query}"* found right now. Send \`TRACTOR\` to view all available equipment in Pin ${pincode}.`,
      buttons: [{ id: 'act_agri_rento', title: '🚜 List Tractors' }],
    };
  }

  const bookingRes = await pool.query(
    `INSERT INTO public.rento_bookings (machinery_id, customer_name, customer_phone, booking_location, booking_date)
     VALUES ($1, $2, $3, $4, CURRENT_DATE::text)
     RETURNING *`,
    [mach.id, customerName, clean10, pincode]
  );
  const order = await createShopOrderAndPayLinks({
    order_type: 'rento',
    item_id: mach.id,
    item_title: `${mach.name} (${mach.unit || 'hr'})`,
    qty: 1,
    unit_price: Number(mach.rate || 700),
    buyer_phone: clean10,
    buyer_name: customerName,
    seller_phone: mach.whatsapp_number || mach.phone,
    seller_name: mach.operator_name,
    seller_upi: mach.upi_id,
    notes: `RentO via WhatsApp • Pin ${pincode}`,
  }).catch(() => null);

  if (order) {
    dispatchWhatsAppOrderPaymentOptions({ buyerTo: `91${clean10}`, order, notifySeller: true }).catch(() => {});
  }

  return {
    action: 'wa_rento_booked',
    booking: bookingRes.rows[0],
    order,
    reply:
      `🚜 *RentO Machinery Booked!*\n` +
      `🔧 *${mach.tamil_name || mach.name}* — ₹${mach.rate}/${mach.unit || 'hr'}\n` +
      `👨‍🔧 Operator: *${mach.operator_name}* (+91 ${mach.whatsapp_number || mach.phone})\n` +
      `📍 Location Pin: *${pincode}*` +
      (order ? `\n💳 Order: \`${order.order_no}\` (0% fee Direct UPI sent!)` : ''),
    buttons: [
      { id: 'act_agri_rento', title: '🚜 All Tractors' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

async function handleGameoAndRewardsCommand({ raw, lower, clean10 }) {
  let balRes = await pool.query(`SELECT * FROM public.gameo_balances WHERE user_id = $1 LIMIT 1`, [clean10]);
  if (!balRes.rows[0]) {
    balRes = await pool.query(
      `INSERT INTO public.gameo_balances (user_id, testo_points, farm_points, nitro_balance)
       VALUES ($1, 100, 100, 0)
       ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
       RETURNING *`,
      [clean10]
    );
  }
  const bal = balRes.rows[0] || { testo_points: 100, farm_points: 100, nitro_balance: 0 };

  if (/^(?:play\s+agri|play\s+vocab|play\s+jal|play\s+game|game\s+play)$/i.test(lower)) {
    const isAgri = lower.includes('agri') || lower.includes('jal');
    const col = isAgri ? 'farm_points' : 'testo_points';
    const upd = await pool.query(
      `UPDATE public.gameo_balances SET ${col} = ${col} + 15, updated_at = NOW() WHERE user_id = $1 RETURNING *`,
      [clean10]
    );
    const nb = upd.rows[0] || bal;
    return {
      action: 'wa_gameo_played',
      balance: nb,
      reply:
        `🎮 *${isAgri ? 'Agri Scholar / Jal Tantra' : 'Vocab Builder'} Bonus (+15 Points)!*\n` +
        `🎓 TestO Points: *${nb.testo_points}* • 🌾 Farm Points: *${nb.farm_points}*\n` +
        `Redeem 100 pts for coupon: \`REDEEM TESTO\` or \`REDEEM FARM\``,
      buttons: [
        { id: 'mod_gameo', title: '🏆 GameO & Rewards' },
        { id: 'act_stu_quiz', title: '🧠 +15 XP Quiz' },
      ],
    };
  }

  const redMatch = raw.match(/^redeem\s+(testo|farm)$/i);
  if (redMatch) {
    const rewardType = redMatch[1].toLowerCase();
    const field = rewardType === 'farm' ? 'farm_points' : 'testo_points';
    if (Number(bal[field] || 0) < 100) {
      return {
        action: 'wa_gameo_low_pts',
        reply: `Need at least *100 ${field}* to redeem (current: *${bal[field] || 0}*). Send \`PLAY VOCAB\` or \`QUIZ\` to earn +15 pts!`,
        buttons: [{ id: 'act_stu_quiz', title: '🧠 Earn +15 XP' }],
      };
    }
    const code = `SUPRO-${rewardType.toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    await pool.query(
      `INSERT INTO public.gameo_coupons (user_id, coupon_code, reward_type, reward_id, points_spent)
       VALUES ($1, $2, $3, 'wa_reward', 100)`,
      [clean10, code, rewardType]
    );
    await pool.query(
      `UPDATE public.gameo_balances SET ${field} = GREATEST(0, ${field} - 100), updated_at = NOW() WHERE user_id = $1`,
      [clean10]
    );
    return {
      action: 'wa_gameo_redeemed',
      coupon_code: code,
      reply: `🎁 *Coupon Redeemed Successfully!*\nCode: \`${code}\` (100 ${rewardType} points spent)\nShow this code in GameO Rewards or DealO Checkout!`,
      buttons: [{ id: 'mod_wallet', title: '👛 My Wallet' }],
    };
  }

  const cpRes = await pool.query(
    `SELECT coupon_code, reward_type, points_spent FROM public.gameo_coupons WHERE user_id = $1 ORDER BY created_at DESC LIMIT 3`,
    [clean10]
  ).catch(() => ({ rows: [] }));
  const cpLines = cpRes.rows.map((c) => `• \`${c.coupon_code}\` (${c.reward_type})`);

  return {
    action: 'wa_gameo_hub',
    balance: bal,
    reply:
      `🎮 *AISOLOGY GameO & Rewards (+91 ${clean10})*\n` +
      `🎓 TestO Points: *${bal.testo_points || 100}* • 🌾 Farm Points: *${bal.farm_points || 100}* • ⚡ Nitro: *${bal.nitro_balance || 0}*\n` +
      (cpLines.length ? `\n*Recent Coupons:*\n${cpLines.join('\n')}\n` : '\n') +
      `Play mini-challenge: \`PLAY AGRI\` or \`PLAY VOCAB\`\nRedeem 100 pts: \`REDEEM TESTO\` / \`REDEEM FARM\``,
    buttons: [
      { id: 'act_stu_quiz', title: '🧠 Quick Quiz' },
      { id: 'mod_wallet', title: '👛 Wallet' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

async function handleMoneyoAndWalletCommand({ clean10, hubData }) {
  const [subData, balRes, ledRes, ordRes] = await Promise.all([
    listSubscriptionsForPhone(clean10).catch(() => ({ subscriptions: [] })),
    pool.query(`SELECT testo_points, farm_points, nitro_balance FROM public.gameo_balances WHERE user_id = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN ledger_scope='family' AND entry_type='income' THEN amount END), 0) AS fam_in,
         COALESCE(SUM(CASE WHEN ledger_scope='family' AND entry_type='expense' THEN amount END), 0) AS fam_out,
         COALESCE(SUM(CASE WHEN ledger_scope='business' AND entry_type='sale' THEN amount END), 0) AS biz_sales,
         COALESCE(SUM(CASE WHEN entry_type='udhaar' AND NOT settled THEN amount END), 0) AS udhaar_due
       FROM public.family_ledger WHERE phone = $1`,
      [clean10]
    ).catch(() => ({ rows: [{}] })),
    pool.query(`SELECT COUNT(*) AS cnt FROM public.shop_orders WHERE buyer_phone = $1 OR seller_phone = $1`, [clean10]).catch(() => ({ rows: [{ cnt: 0 }] })),
  ]);

  const l = ledRes.rows[0] || {};
  const bal = balRes.rows[0] || { testo_points: 100, farm_points: 100, nitro_balance: 0 };
  const subs = subData.subscriptions || [];
  const activeSubs = subs.filter((s) => ['trial_active', 'active_paid'].includes(s.status));

  return {
    action: 'wa_moneyo_wallet',
    reply:
      `👛 *AISOLOGY MoneyO & Wallet (+91 ${clean10})*\n` +
      `📌 Area Pin: *${hubData?.geo?.pincode || 'TN'}*\n\n` +
      `💳 *₹99 Separate Subscriptions:* *${activeSubs.length}/${subs.length}* active (Promo: \`AISHLEE\` | UPI \`9486335870\`)\n` +
      `💰 *Household Ledger:* In ₹${l.fam_in || 0} • Out ₹${l.fam_out || 0}\n` +
      `🏪 *Shop Sales:* ₹${l.biz_sales || 0} • Udhaar Due: ₹${l.udhaar_due || 0}\n` +
      `🏆 *Reward Coins:* TestO ${bal.testo_points || 100} • Farm ${bal.farm_points || 100} • Orders: ${ordRes.rows[0]?.cnt || 0}\n\n` +
      `Manage plans: \`PLANS\` • UPI QR: \`UPI QR\` • Redeem: \`REDEEM TESTO\``,
    buttons: [
      { id: 'mod_subs', title: '💳 ₹99 Plans' },
      { id: 'mod_gameo', title: '🎮 GameO Coins' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

async function handleTaskoCommand({ raw, lower, clean10, hubData }) {
  const pincode = hubData?.geo?.pincode || '625001';
  const addM = raw.match(/^tasko\s+(?:add|\+)\s+(.+)$/i);
  if (addM) {
    const title = addM[1].trim().slice(0, 160);
    const ins = await pool.query(
      `INSERT INTO public.family_reminders (phone, hub_scope, title, pincode)
       VALUES ($1, $2, $3, $4) RETURNING id, title`,
      [clean10, hubData?.active_hub || 'family', title, pincode]
    );
    return {
      action: 'wa_tasko_added',
      task: ins.rows[0],
      reply: `✅ *TaskO Added (\`${String(ins.rows[0].id).slice(0, 8)}\`):* *${title}*\nReply \`TASKO DONE ${String(ins.rows[0].id).slice(0, 8)}\` when finished!`,
      buttons: [{ id: 'mod_tasko', title: '📋 My TaskO List' }],
    };
  }

  const doneM = raw.match(/^tasko\s+done\s+(.+)$/i);
  if (doneM) {
    const key = doneM[1].trim();
    const upd = await pool.query(
      `UPDATE public.family_reminders
       SET completed = TRUE
       WHERE phone = $1 AND completed = FALSE AND (id::text LIKE $2 OR title ILIKE $3)
       RETURNING id, title`,
      [clean10, `${key}%`, `%${key}%`]
    );
    const done = upd.rows[0];
    return {
      action: 'wa_tasko_done',
      reply: done
        ? `🎉 *Completed TaskO:* *${done.title}*!`
        : `No pending TaskO item matched \`${key}\`. Send \`TASKO\` to see pending tasks.`,
      buttons: [{ id: 'mod_tasko', title: '📋 TaskO List' }],
    };
  }

  const [remRes, sessRes] = await Promise.all([
    pool.query(
      `SELECT id, title, hub_scope FROM public.family_reminders
       WHERE phone = $1 AND completed = FALSE ORDER BY created_at DESC LIMIT 6`,
      [clean10]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT COUNT(*) AS cnt FROM public.tuto_session_progress WHERE user_phone = $1`,
      [clean10]
    ).catch(() => ({ rows: [{ cnt: 0 }] })),
  ]);
  const lines = remRes.rows.map((t, i) => `${i + 1}. \`${String(t.id).slice(0, 8)}\` *${t.title}* [${t.hub_scope}]`);
  return {
    action: 'wa_tasko_list',
    reply:
      `✅ *AISOLOGY TaskO Planner (+91 ${clean10})*\n` +
      `📚 300×8 Tuition Sessions Done: *${sessRes.rows[0]?.cnt || 0}/2,400*\n\n` +
      `*Pending Household & Work Tasks:*\n${lines.length ? lines.join('\n') : '  All caught up! Zero pending tasks.'}\n\n` +
      `Add task: \`TASKO ADD Buy seeds tomorrow\`\nComplete: \`TASKO DONE <ID>\``,
    buttons: [
      { id: 'mod_day1', title: '📅 300×8 Sessions' },
      { id: 'mod_diet', title: '🥗 Family Diet' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

async function handleTradeoAndMandiCommand({ raw, clean10, hubData }) {
  const qM = raw.match(/^(?:tradeo|mandi)\s+(.+)$/i);
  const query = qM ? qM[1].trim() : '';
  const pincode = hubData?.geo?.pincode || '625001';

  const [mktRes, bizRes] = await Promise.all([
    pool.query(
      `SELECT title, price, unit, quantity, seller_name, seller_phone, seller_whatsapp, pincode
       FROM public.market_listings
       WHERE status IN ('approved', 'active')
         AND ($1 = '' OR title ILIKE $2)
       ORDER BY (CASE WHEN pincode = $3 THEN 0 ELSE 1 END), created_at DESC LIMIT 4`,
      [query, `%${query}%`, pincode]
    ).catch(() => ({ rows: [] })),
    pool.query(
      `SELECT shop_name, category, owner_phone, pincode
       FROM public.business_profiles
       WHERE active = TRUE AND ($1 = '' OR shop_name ILIKE $2 OR services_offered ILIKE $2)
       ORDER BY (CASE WHEN pincode = $3 THEN 0 ELSE 1 END), created_at DESC LIMIT 3`,
      [query, `%${query}%`, pincode]
    ).catch(() => ({ rows: [] })),
  ]);

  const mktLines = mktRes.rows.map((m, i) => `${i + 1}. 🌾 *${m.title}* — ₹${m.price}/${m.unit} (${m.quantity}) • ${m.seller_name} 📞 ${m.seller_whatsapp || m.seller_phone}`);
  const bizLines = bizRes.rows.map((b, i) => `${i + 1}. 🏪 *${b.shop_name}* [${b.category}] • 📞 ${b.owner_phone} (${b.pincode || pincode})`);

  return {
    action: 'wa_tradeo_mandi',
    reply:
      `🤝 *TradeO B2B & Live Mandi Desk (${pincode})*\n\n` +
      `*Direct Farmer Bulk Supply:*\n${mktLines.length ? mktLines.join('\n') : '  Send farmer produce rate to publish.'}\n\n` +
      `*Local Shop Vendor Buyers / Suppliers:*\n${bizLines.length ? bizLines.join('\n') : '  Send REGISTER VENDOR to list your shop.'}\n\n` +
      `List produce: \`Tomato 45rs 50kg ${pincode}\``,
    buttons: [
      { id: 'act_browse_shops', title: '🏪 Shop Vendors' },
      { id: 'mod_farmers', title: '🌾 Farmer List' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

function handleCareerHubCommand({ raw, hubData }) {
  const m = raw.match(/^(?:career|careers|jobs|job)\s*(.*)$/i);
  const focus = (m?.[1] || '').trim();
  const track = focus || hubData?.profile?.student_exam || 'IAS / TNPSC / NEET / Engineering';
  return {
    action: 'wa_career_hub',
    reply:
      `🎯 *AISOLOGY Career & AdmitO Hub (${hubData?.geo?.district || 'Tamil Nadu'})*\n` +
      `Focus Track: *${track}*\n\n` +
      `• *Daily 300×8 Study Track:* Send \`DAY 1\` for structured 8-hour preparation\n` +
      `• *Mock Exams (30k+ Qs):* Send \`MOCK NEET\` / \`MOCK TNPSC\` / \`MOCK UPSC\`\n` +
      `• *College Cutoffs:* Send \`CUTOFF 185 190 180\`\n` +
      `• *Self-Employed / MSME Track:* Send \`STARTUP\` (Udyam ₹0 + MUDRA)\n` +
      `🌐 Full Career Portal: https://crm.aisology.win/dashboard`,
    buttons: [
      { id: 'mod_day1', title: '📅 Day 1 (300×8)' },
      { id: 'act_mock_start', title: '📝 5-Q Mock' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

function handleTooloCalculatorCommand({ raw, lower, district }) {
  const emiM = raw.match(/^toolo\s+emi\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+)$/i);
  if (emiM) {
    const p = Number(emiM[1]);
    const r = Number(emiM[2]) / 12 / 100;
    const n = Math.max(1, Number(emiM[3]));
    const emi = r > 0 ? (p * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : p / n;
    const total = emi * n;
    return {
      action: 'wa_toolo_emi',
      reply:
        `🧮 *ToolO EMI Calculator*\n` +
        `Loan: ₹${p.toLocaleString('en-IN')} @ ${emiM[2]}% p.a. for ${n} months\n` +
        `• *Monthly EMI:* ₹${Math.round(emi).toLocaleString('en-IN')}\n` +
        `• *Total Payable:* ₹${Math.round(total).toLocaleString('en-IN')} (Interest: ₹${Math.round(total - p).toLocaleString('en-IN')})`,
      buttons: [{ id: 'act_open_hubs', title: '🏠 Master Menu' }],
    };
  }

  const cutM = raw.match(/^toolo\s+cutoff\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/i);
  if (cutM) {
    const cutoff = Number(cutM[1]) + (Number(cutM[2]) + Number(cutM[3])) / 2;
    return {
      action: 'wa_toolo_cutoff',
      reply:
        `🎓 *ToolO TNEA Engineering Cutoff Calculator*\n` +
        `Maths ${cutM[1]} + Physics ${cutM[2]} + Chemistry ${cutM[3]}\n` +
        `• *Your Cutoff Score:* *${cutoff.toFixed(2)} / 200*`,
      buttons: [{ id: 'mod_career', title: '🎯 Career Hub' }],
    };
  }

  const gstNum = lower.match(/\b(\d{2,7})\b/);
  const amt = gstNum ? Number(gstNum[1]) : 1000;
  const gst18 = Math.round(amt * 1.18 * 100) / 100;
  return {
    action: 'wa_v2_module_toolo',
    reply:
      `🧰 *AISOLOGY ToolO Quick Calculators (${district || 'Tamil Nadu'})*\n` +
      `• *GST (+18%) on ₹${amt}:* ₹${gst18} (GST ₹${Math.round((gst18 - amt) * 100) / 100})\n` +
      `• *EMI:* \`TOOLO EMI 500000 9.5 60\`\n` +
      `• *TNEA Cutoff:* \`TOOLO CUTOFF 190 185 180\`\n` +
      `🌐 Full ToolO Suite: https://crm.aisology.win/toolso`,
    buttons: [
      { id: 'act_360_digest', title: '🌅 360° Brief' },
      { id: 'act_open_hubs', title: '🏠 Master Menu' },
    ],
  };
}

module.exports = {
  MOD_TAP_TO_CMD,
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
};
