const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { pool } = require('../db');
const { normalizePhone, getPhoneVariants } = require('../services/geo');
const { sendWhatsAppMessage } = require('../services/whatsapp');
const { subscribeSSE, publishEvent, getHubStats } = require('../services/realtimeHub');
const { OFFICIAL_EMAILS } = require('../config/emails');

let schemaReadyPromise = null;

async function ensureModuleTables() {
  if (schemaReadyPromise) return schemaReadyPromise;
  schemaReadyPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS career_jobs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        org TEXT NOT NULL,
        location TEXT NOT NULL,
        category TEXT NOT NULL,
        badge_color TEXT DEFAULT '#10B981',
        vacancies TEXT NOT NULL,
        deadline TEXT NOT NULL,
        qualification TEXT NOT NULL,
        apply_url TEXT NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS touro_packages (
        id TEXT PRIMARY KEY,
        segment TEXT NOT NULL,
        title TEXT NOT NULL,
        tamil_title TEXT NOT NULL,
        duration TEXT NOT NULL,
        price_label TEXT NOT NULL,
        price_inr INTEGER DEFAULT 0,
        inclusions TEXT NOT NULL,
        description TEXT NOT NULL,
        tag TEXT DEFAULT 'POPULAR',
        icon_name TEXT DEFAULT 'compass',
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS touro_bookings (
        id BIGSERIAL PRIMARY KEY,
        booking_ref TEXT UNIQUE NOT NULL,
        package_id TEXT NOT NULL,
        package_title TEXT NOT NULL,
        user_phone TEXT NOT NULL,
        user_name TEXT,
        travel_date TEXT,
        passengers INTEGER DEFAULT 1,
        amount_label TEXT,
        status TEXT DEFAULT 'requested',
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS tvo_channels (
        id TEXT PRIMARY KEY,
        segment TEXT NOT NULL,
        title TEXT NOT NULL,
        tamil_title TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        video_url TEXT NOT NULL,
        is_live BOOLEAN DEFAULT FALSE,
        viewers_label TEXT DEFAULT 'Live',
        icon_name TEXT DEFAULT 'tv',
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS moneyo_requests (
        id BIGSERIAL PRIMARY KEY,
        request_ref TEXT UNIQUE NOT NULL,
        user_phone TEXT NOT NULL,
        user_upi TEXT,
        request_type TEXT NOT NULL,
        title TEXT NOT NULL,
        amount_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
        tenure_months INTEGER DEFAULT 0,
        estimated_emi INTEGER DEFAULT 0,
        status TEXT DEFAULT 'submitted',
        metadata JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS agro_price_alerts (
        id BIGSERIAL PRIMARY KEY,
        user_phone TEXT NOT NULL,
        crop TEXT NOT NULL,
        target_price_inr NUMERIC(10, 2) NOT NULL,
        district TEXT DEFAULT 'Tamil Nadu',
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    const { rows: jobCount } = await pool.query('SELECT COUNT(*)::int AS c FROM career_jobs');
    if ((jobCount[0]?.c || 0) === 0) {
      const seedJobs = [
        ['job_tnpsc_g4', 'TNPSC Group 4 & VAO Recruitment', 'Tamil Nadu Public Service Commission', 'Tamil Nadu (State Govt)', 'TN Govt', '#10B981', '6,244+ Posts', 'Official Portal Live', '10th / SSLC Pass', 'https://www.tnpsc.gov.in'],
        ['job_tnusrb_si', 'TNUSRB Sub-Inspector & Constable Recruitment', 'TN Uniformed Services Recruitment Board', 'Tamil Nadu Police', 'TN Govt', '#F59E0B', 'Statewide Drive', 'Check Notification', '12th / Any Degree', 'https://www.tnusrb.tn.gov.in'],
        ['job_trb_pg', 'TN TRB PG Assistants & BEO Direct Recruitment', 'Teachers Recruitment Board Tamil Nadu', 'Tamil Nadu Schools', 'TN Govt', '#14B8A6', 'Education Dept', 'Portal Active', 'B.Ed / Post Graduate', 'https://www.trb.tn.gov.in'],
        ['job_sbi_ja', 'SBI Junior Associates & PO Recruitment', 'State Bank of India', 'Tamil Nadu & All India', 'Banking', '#3B82F6', '8,000+ Circle Posts', 'Check SBI Careers', 'Any Degree Graduate', 'https://sbi.co.in/careers'],
        ['job_zoho_dev', 'Graduate Software Engineer / Zoho Schools', 'Zoho Corporation', 'Chennai / Tenkasi / Madurai', 'IT Software', '#A855F7', 'Rolling Hiring', 'Apply Online', 'B.E / B.Tech / B.Sc / Diploma', 'https://www.zoho.com/careers'],
        ['job_ssc_cgl', 'SSC CGL & CHSL Combined Examinations', 'Staff Selection Commission', 'Central Govt Ministries', 'Central Govt', '#06B6D4', 'All India Merit', 'SSC Calendar Active', '12th / Any Degree', 'https://ssc.gov.in'],
        ['job_rrb_chennai', 'RRB NTPC & ALP Southern Railway', 'Railway Recruitment Board (Chennai)', 'Southern Railway (TN Div)', 'Central Govt', '#EC4899', 'Railway Zones', 'Portal Live', '12th / ITI / Graduate', 'https://www.rrbchennai.gov.in'],
      ];
      for (const j of seedJobs) {
        await pool.query(
          `INSERT INTO career_jobs (id, title, org, location, category, badge_color, vacancies, deadline, qualification, apply_url)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
          j
        );
      }
    }

    const { rows: tourCount } = await pool.query('SELECT COUNT(*)::int AS c FROM touro_packages');
    if ((tourCount[0]?.c || 0) === 0) {
      const seedTours = [
        ['tour_girivalam', 'temple', 'Thiruvannamalai Girivalam', 'திருவண்ணாமலை கிரிவலம்', '1 Night / 2 Days', '₹3,800', 3800, 'Sedan Cab + Special Darshan + Guide', 'Full Moon Arunachaleswarar Temple Darshan, 14km Girivalam path assistance, and Ashram visit.', 'POPULAR', 'sun'],
        ['tour_rameswaram', 'temple', 'Rameswaram & Dhanushkodi', 'ராமேஸ்வரம் ஆன்மீகம்', '2 Days / 1 Night', '₹5,200', 5200, 'AC Cab + 22 Theertham Bath + Pamban Bridge', 'Ramanathaswamy Temple 22 Wells Sacred Bath, Agni Theertham, APJ Abdul Kalam Memorial & Dhanushkodi.', 'SACRED', 'landmark'],
        ['tour_madurai_tanjore', 'temple', 'Madurai & Thanjavur Heritage', 'மதுரை & தஞ்சை பாரம்பரியம்', '2 Days / 1 Night', '₹4,500', 4500, 'AC Cab + Brihadeeswarar + Meenakshi Amman', 'Thanjavur Big Temple UNESCO World Heritage tour and Madurai Meenakshi Temple evening Aarti.', 'HERITAGE', 'castle'],
        ['tour_palani', 'temple', 'Palani Murugan Darshan', 'பழனி முருகன் தரிசனம்', '1 Day Tour', '₹3,200', 3200, 'AC Sedan + Winch/Ropeway Assistance + Pooja Cab', 'Early morning Abhishekam darshan, Panchamirtham counter guidance, and foothill drop.', 'DAILY', 'sparkles'],
        ['tour_ooty', 'hill', 'Ooty Queen of Hills', 'ஊட்டி மலை சுற்றுலா', '2 Days / 1 Night', '₹4,500', 4500, 'Hill Cab + Botanical Garden + Tea Factory', 'Doddabetta Peak, Pykara Falls & Boating, Rose Garden, and Nilgiri Mountain Toy Train.', 'HILL STATION', 'mountain'],
        ['tour_kodai', 'hill', 'Kodaikanal Princess of Hills', 'கொடைக்கானல் சுற்றுலா', '2 Days / 1 Night', '₹4,800', 4800, 'Hill Cab + Coakers Walk + Pine Forest', 'Kodai Lake cycling, Pillar Rocks, Silver Cascade Falls, and Bryant Park floral garden.', 'WEEKEND', 'trees'],
        ['tour_yercaud', 'hill', 'Yercaud Jewel of the South', 'ஏற்காடு மலை சுற்றுலா', '1 Day Tour', '₹2,900', 2900, 'AC Cab + 20 Hairpin Bends + Emerald Lake', 'Emerald Lake boating, Pagoda Point, Killiyur Falls, and Shevaroy Temple viewpoint.', 'BUDGET', 'cloudFog'],
        ['tour_pondy', 'coastal', 'Pondicherry French Colony', 'பாண்டிச்சேரி சுற்றுலா', '1 Day Tour', '₹2,800', 2800, 'AC Cab + Promenade Beach + Auroville', 'French Quarter heritage walk, Matrimandir viewing point, and Rock Beach evening.', 'BEACH', 'waves'],
        ['tour_kanyakumari', 'coastal', 'Kanyakumari Sunrise & Sunset', 'கன்னியாகுமரி முக்கடல்', '2 Days / 1 Night', '₹5,500', 5500, 'AC Cab + Vivekananda Rock Ferry + Sangam', 'Tri-sea confluence bath, Thiruvalluvar Statue, Sunset viewpoint, and Padmanabhapuram Palace.', 'COASTAL', 'sunMedium'],
      ];
      for (const t of seedTours) {
        await pool.query(
          `INSERT INTO touro_packages (id, segment, title, tamil_title, duration, price_label, price_inr, inclusions, description, tag, icon_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
          t
        );
      }
    }

    const { rows: tvoCount } = await pool.query('SELECT COUNT(*)::int AS c FROM tvo_channels');
    if ((tvoCount[0]?.c || 0) === 0) {
      const seedChannels = [
        ['tvo_aishlee_official', 'news', 'AISOLOGY Official Masterclasses', 'ஐசாலஜி கல்வி நேரலை', 'Official Channel', 'Official AISOLOGY TutO exam strategy, TNPSC PYQ breakdowns, and Tamil citizen technology guides.', 'https://www.youtube.com/@aishleetechnology/streams', true, 'Official Live', 'radio'],
        ['tvo_dd_podhigai', 'news', 'DD Tamil (Podhigai) News & Bulletins', 'டிடி தமிழ் செய்திகள் நேரலை', 'Public Broadcaster', 'Official Tamil Nadu weather, Mettur reservoir levels, and public welfare announcements.', 'https://www.youtube.com/@DoordarshanTamil/streams', true, 'Live TV', 'newspaper'],
        ['tvo_agri_uzhavan', 'agri', 'Uzhavan Natural Farming & Soil Health', 'இயற்கை வேளாண்மை & மண்வள பாதுகாப்பு', 'Farming Masterclass', 'Natural paddy cultivation, Panchagavya input prep, and PM-KISAN scheme guidance.', 'https://www.youtube.com/@aishleetechnology/videos', false, 'Featured', 'wheat'],
        ['tvo_agri_pib', 'agri', 'Agri Schemes, FPO & Dairy Broadcasts', 'மத்திய-மாநில விவசாய திட்டங்கள்', 'Govt Agri Briefs', 'Latest MSP procurement briefings, solar pump subsidies, and veterinary alerts.', 'https://www.youtube.com/@PIBIndia/videos', false, 'Verified', 'milk'],
        ['tvo_devo_thiruvannamalai', 'devotional', 'Tamil Heritage & Temple Cultural Archive', 'தமிழ் ஆன்மீக & கோவில் மரபு ஒலிபரப்பு', 'Devotional', 'Daily Tamil devotional hymns, Thiruvannamalai & Madurai cultural features.', 'https://www.youtube.com/@aishleetechnology', false, 'Daily Audio', 'flame'],
      ];
      for (const c of seedChannels) {
        await pool.query(
          `INSERT INTO tvo_channels (id, segment, title, tamil_title, category, description, video_url, is_live, viewers_label, icon_name)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
          c
        );
      }
    }
  })().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });
  return schemaReadyPromise;
}

// 1. Unified Realtime Server-Sent Events Stream (RideO, DriveO, MoneyO, Inbox)
router.get('/events/stream', subscribeSSE);
router.get('/events/stats', (req, res) => {
  res.json({ status: 'success', ...getHubStats() });
});

// 2. MoneyO: Unified Wallet, 360 Ledger & Utility Services
router.get('/moneyo/summary', async (req, res) => {
  try {
    await ensureModuleTables();
    const cleanPhone = normalizePhone(req.query.phone || '') || '';
    const variants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

    let userUpi = '6381029380@hdfcbank';
    let userName = 'AISOLOGY Member';
    let incomeTotal = 0;
    let expenseTotal = 0;
    const transactions = [];

    if (cleanPhone && variants.length > 0) {
      const profRes = await pool.query(
        `SELECT full_name, upi_id FROM profiles WHERE phone = ANY($1::text[]) OR whatsapp = ANY($1::text[]) ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
        [variants]
      ).catch(() => ({ rows: [] }));
      if (profRes.rows[0]) {
        userName = profRes.rows[0].full_name || userName;
        if (profRes.rows[0].upi_id) userUpi = profRes.rows[0].upi_id;
      }

      const ledgerRes = await pool.query(
        `SELECT id, entry_type, category, title, amount, payment_mode, created_at
         FROM supro_360_ledger WHERE user_phone = ANY($1::text[]) ORDER BY created_at DESC LIMIT 25`,
        [variants]
      ).catch(() => ({ rows: [] }));

      for (const row of ledgerRes.rows) {
        const amt = Number(row.amount || 0);
        const isCredit = row.entry_type === 'income' || row.entry_type === 'credit';
        if (isCredit) incomeTotal += amt;
        else expenseTotal += amt;
        transactions.push({
          id: `ledger_${row.id}`,
          title: row.title || '360° Ledger Entry',
          subtitle: `${row.category || 'general'} • ${row.payment_mode || 'UPI'}`,
          amount: amt,
          type: isCredit ? 'credit' : 'debit',
          amount_formatted: `${isCredit ? '+' : '-'}₹${amt.toFixed(0)}`,
          date: row.created_at,
          source: 'ledger',
        });
      }

      const ordersRes = await pool.query(
        `SELECT order_no, item_title, seller_name, total_amount, payment_status, created_at
         FROM supro_shop_orders WHERE buyer_phone = ANY($1::text[]) ORDER BY created_at DESC LIMIT 10`,
        [variants]
      ).catch(() => ({ rows: [] }));

      for (const ord of ordersRes.rows) {
        const amt = Number(ord.total_amount || 0);
        transactions.push({
          id: `order_${ord.order_no}`,
          title: ord.item_title || `Order ${ord.order_no}`,
          subtitle: `${ord.seller_name || 'Merchant'} • ${ord.payment_status || 'pending'}`,
          amount: amt,
          type: 'debit',
          amount_formatted: `-₹${amt.toFixed(0)}`,
          date: ord.created_at,
          source: 'order',
        });
      }

      const reqRes = await pool.query(
        `SELECT request_ref, request_type, title, amount_inr, status, created_at
         FROM moneyo_requests WHERE user_phone = ANY($1::text[]) ORDER BY created_at DESC LIMIT 10`,
        [variants]
      ).catch(() => ({ rows: [] }));

      for (const mr of reqRes.rows) {
        transactions.push({
          id: `req_${mr.request_ref}`,
          title: mr.title,
          subtitle: `${mr.request_type} • ${mr.status}`,
          amount: Number(mr.amount_inr || 0),
          type: mr.request_type === 'topup' ? 'credit' : 'debit',
          amount_formatted: `${mr.request_type === 'topup' ? '+' : ''}₹${Number(mr.amount_inr || 0).toFixed(0)}`,
          date: mr.created_at,
          source: 'moneyo_request',
        });
      }
    }

    transactions.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

    res.json({
      status: 'success',
      user_name: userName,
      user_upi: userUpi,
      official_upi: '6381029380@hdfcbank',
      wallet_balance: Math.max(0, Number((incomeTotal - expenseTotal).toFixed(2))),
      income_total: Number(incomeTotal.toFixed(2)),
      expense_total: Number(expenseTotal.toFixed(2)),
      transactions: transactions.slice(0, 30),
      quick_services: [
        { id: 'mobile', name: 'Mobile Recharge', color: '#3B82F6', url: 'https://aisology.win/moneyo' },
        { id: 'tneb', name: 'TNEB Electricity', color: '#F59E0B', url: 'https://www.tnebnet.org/awp/login' },
        { id: 'dth', name: 'DTH Recharge', color: '#EC4899', url: 'https://aisology.win/moneyo' },
        { id: 'fastag', name: 'FASTag Top-up', color: '#10B981', url: 'https://aisology.win/moneyo' },
        { id: 'lpg', name: 'LPG Gas Cylinder', color: '#EF4444', url: 'https://aisology.win/moneyo' },
        { id: 'water', name: 'Water Tax', color: '#06B6D4', url: 'https://aisology.win/moneyo' },
      ],
      support_email: OFFICIAL_EMAILS.support,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/moneyo/request', async (req, res) => {
  try {
    await ensureModuleTables();
    const b = req.body || {};
    const cleanPhone = normalizePhone(b.phone || '') || '0000000000';
    const ref = `MNY-${Date.now().toString(36).toUpperCase()}`;
    const type = String(b.request_type || 'loan');
    const title = String(b.title || (type === 'loan' ? 'Micro-Credit Application' : 'Utility / Top-up Request'));
    const amount = Number(b.amount_inr || 0);
    const tenure = Number(b.tenure_months || 0);
    const emi = Number(b.estimated_emi || 0);

    const { rows } = await pool.query(
      `INSERT INTO moneyo_requests (request_ref, user_phone, user_upi, request_type, title, amount_inr, tenure_months, estimated_emi, status, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'submitted',$9::jsonb) RETURNING *`,
      [ref, cleanPhone, b.user_upi || '', type, title, amount, tenure, emi, JSON.stringify(b.metadata || {})]
    );

    publishEvent([`wallet:${cleanPhone}`, `phone:${cleanPhone}`, 'admin'], 'moneyo:updated', rows[0]);
    res.status(201).json({ status: 'success', request: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 3. JobO / Career Hub Live Endpoints
router.get('/career/jobs', async (req, res) => {
  try {
    await ensureModuleTables();
    const category = String(req.query.category || 'ALL').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    const params = [];
    let sql = 'SELECT * FROM career_jobs WHERE is_active = TRUE';
    if (category && category !== 'ALL') {
      params.push(category);
      sql += ` AND category = $${params.length}`;
    }
    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (LOWER(title) LIKE $${params.length} OR LOWER(org) LIKE $${params.length} OR LOWER(qualification) LIKE $${params.length})`;
    }
    sql += ' ORDER BY created_at DESC';

    const { rows } = await pool.query(sql, params);
    res.json({ status: 'success', jobs: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 4. TourO Pilgrimage & Hill Packages + Bookings
router.get('/touro/packages', async (req, res) => {
  try {
    await ensureModuleTables();
    const segment = String(req.query.segment || '').trim();
    const params = [];
    let sql = 'SELECT * FROM touro_packages WHERE is_active = TRUE';
    if (segment) {
      params.push(segment);
      sql += ` AND segment = $${params.length}`;
    }
    sql += ' ORDER BY created_at ASC';
    const { rows } = await pool.query(sql, params);
    res.json({ status: 'success', packages: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/touro/bookings', async (req, res) => {
  try {
    await ensureModuleTables();
    const b = req.body || {};
    const cleanPhone = normalizePhone(b.phone || '') || String(b.phone || '0000000000');
    const bookingRef = `TOUR-${Date.now().toString(36).toUpperCase()}`;

    const { rows } = await pool.query(
      `INSERT INTO touro_bookings (booking_ref, package_id, package_title, user_phone, user_name, travel_date, passengers, amount_label, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'requested') RETURNING *`,
      [
        bookingRef,
        b.package_id || 'custom',
        b.package_title || 'AISOLOGY Yatra Package',
        cleanPhone,
        b.user_name || 'AISOLOGY Customer',
        b.travel_date || '',
        Number(b.passengers || 1),
        b.amount_label || '',
      ]
    );

    sendWhatsAppMessage(
      process.env.ADMIN_PHONE || '916381029380',
      `🧭 *New TourO Booking (${bookingRef})*\n📍 *Package:* ${rows[0].package_title}\n👤 *Customer:* ${rows[0].user_name} (+91 ${cleanPhone})\n📅 *Date:* ${rows[0].travel_date || 'Flexible'} • *Guests:* ${rows[0].passengers}\n💰 *Fare:* ${rows[0].amount_label}`
    ).catch(() => {});

    publishEvent([`phone:${cleanPhone}`, 'admin'], 'touro:booking', rows[0]);
    res.status(201).json({ status: 'success', booking: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.get('/touro/bookings', async (req, res) => {
  try {
    await ensureModuleTables();
    const cleanPhone = normalizePhone(req.query.phone || '') || '';
    const params = [];
    let sql = 'SELECT * FROM touro_bookings';
    if (cleanPhone) {
      params.push(cleanPhone);
      sql += ` WHERE RIGHT(REGEXP_REPLACE(COALESCE(user_phone, ''), '\\D', '', 'g'), 10) = $1`;
    }
    sql += ' ORDER BY created_at DESC LIMIT 30';
    const { rows } = await pool.query(sql, params);
    res.json({ status: 'success', bookings: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 4b. AgrO Crop Price Alerts (Farmer Watchlist)
router.get('/agro/alerts', async (req, res) => {
  try {
    await ensureModuleTables();
    const cleanPhone = normalizePhone(req.query.phone || '') || '';
    const params = [];
    let sql = 'SELECT * FROM agro_price_alerts WHERE is_active = TRUE';
    if (cleanPhone) {
      params.push(cleanPhone);
      sql += ` AND user_phone = $1`;
    }
    sql += ' ORDER BY created_at DESC LIMIT 30';
    const { rows } = await pool.query(sql, params);
    res.json({ status: 'success', alerts: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.post('/agro/alerts', async (req, res) => {
  try {
    await ensureModuleTables();
    const b = req.body || {};
    const cleanPhone = normalizePhone(b.phone || '') || '0000000000';
    const crop = String(b.crop || '').trim();
    const target = Number(b.target_price_inr || 0);
    if (!crop || target <= 0) {
      return res.status(400).json({ status: 'error', error: 'Crop name and target price (> 0) are required' });
    }
    const { rows } = await pool.query(
      `INSERT INTO agro_price_alerts (user_phone, crop, target_price_inr, district)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [cleanPhone, crop, target, String(b.district || 'Tamil Nadu').trim()]
    );
    res.status(201).json({ status: 'success', alert: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

router.delete('/agro/alerts/:id', async (req, res) => {
  try {
    await ensureModuleTables();
    const r = await pool.query(`DELETE FROM agro_price_alerts WHERE id = $1 RETURNING id`, [req.params.id]);
    res.json({ status: 'success', deleted: r.rowCount > 0 });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 5. TvO Live Channels & Official Streams
router.get('/tvo/channels', async (req, res) => {
  try {
    await ensureModuleTables();
    const segment = String(req.query.segment || '').trim();
    const params = [];
    let sql = 'SELECT * FROM tvo_channels WHERE is_active = TRUE';
    if (segment) {
      params.push(segment);
      sql += ` AND segment = $${params.length}`;
    }
    sql += ' ORDER BY is_live DESC, created_at ASC';
    const { rows } = await pool.query(sql, params);
    res.json({ status: 'success', channels: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// 6. Live Cross-Platform Parity Manifest (Web <-> Backend <-> Flutter)
router.get('/system/parity', (req, res) => {
  try {
    const backendManifest = path.join(__dirname, '..', 'config', 'parityManifest.json');
    const sharedManifest = path.join(__dirname, '..', '..', 'packages', 'shared', 'parity-manifest.json');
    const targetPath = fs.existsSync(backendManifest) ? backendManifest : sharedManifest;
    const manifest = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.json({
      status: 'success',
      ...manifest,
      module_count: Object.keys(manifest.modules || {}).length,
      synced_at: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

module.exports = {
  router,
  ensureModuleTables,
};
