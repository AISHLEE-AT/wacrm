const { pool } = require('../db');
const { normalizePhone, getPhoneVariants, findProfileByPhone, findDriverByPhone } = require('./geo');
const { quickSetupUserAndFamily } = require('./familyService');
const { hashPinSha } = require('./crypto');

let schemaReady = false;

function isGenericDisplayName(name) {
  const s = String(name || '').trim();
  return !s || /^(?:User\s+\d+|WhatsApp User(?:\s+\d+)?|SuprO User|Aisology User|Partner|Guest|New WhatsApp Lead)$/i.test(s);
}

function hasCompletedRegistration(profile, finalPin, isAdmin = false) {
  if (isAdmin) return true;
  if (!finalPin) return false;
  if (profile?.onboarding_completed) return true;
  if (profile?.onboarding_complete || profile?.profile_complete) return true;
  if (profile?.pin_hash && !isGenericDisplayName(profile?.full_name)) return true;
  return false;
}

async function ensureOnboardingColumns() {
  if (schemaReady) return;
  await Promise.allSettled([
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT FALSE`),
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS onboarding_answers JSONB DEFAULT '{}'::jsonb`),
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS username VARCHAR(32)`),
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS full_address TEXT`),
    pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS pin_lock_enabled BOOLEAN DEFAULT TRUE`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(32)`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pincode VARCHAR(10)`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS area TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS taluk TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS district TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS state TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS full_address TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT`),
    pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_lock_enabled BOOLEAN DEFAULT TRUE`),
  ]);
  schemaReady = true;
}

const ONBOARDING_SCHEMA = {
  version: '2027.1',
  default_role_id: 'student',
  gemini_guide: {
    url: 'https://aistudio.google.com/apikey',
    title_en: 'Personal Google Gemini API Key (Free · Daily AI Assistant)',
    title_ta: 'உங்கள் இலவச Google Gemini API Key (தினசரி AI உதவியாளர்)',
    steps_en: [
      '1. Tap "Get Free Gemini API Key Online" (https://aistudio.google.com/apikey) and sign in with Google.',
      '2. Tap "Create API Key" and copy the key starting with "AIza...".',
      '3. Paste it below so your personal AISOLOGY AI assistant works every day.',
    ],
    steps_ta: [
      '1. "Get Free Gemini API Key Online" (https://aistudio.google.com/apikey) இணைப்பைத் தொட்டு Google கணக்கில் உள்நுழையவும்.',
      '2. "Create API Key" பொத்தானை அழுத்தி, "AIza..." எனத் தொடங்கும் Key-ஐ Copy செய்யவும்.',
      '3. அந்த Key-ஐ கீழே Paste செய்து சேமித்தால் உங்கள் தினசரி AI உதவிகள் உடனே செயல்படும்.',
    ],
  },
  roles: [
    {
      id: 'student',
      hub_key: 'student',
      main_category: 'Student',
      default_module: '/tuto',
      title_en: 'AISOLOGY — The Study of Super-Intelligence',
      title_ta: 'மாணவர் & போட்டித் தேர்வு (Samacheer · NEET · TNPSC)',
      subtitle_en: 'Aishlee Technology: LKG–Class 12, NEET/JEE/TNPSC Mocks, 365×8 Tutor & Admissions Consultancy',
      chip_groups: [
        {
          key: 'exam_goal',
          label_en: 'Primary Goal',
          label_ta: 'முக்கிய இலக்கு',
          options: [
            { id: 'board_10_12', label_en: '10th / 12th Board', label_ta: '10 / 12 பொதுத் தேர்வு' },
            { id: 'neet_jee', label_en: 'APPA NEET / JEE', label_ta: 'NEET / JEE மருத்துவம்' },
            { id: 'tnpsc_govt', label_en: 'TNPSC / Govt Exams', label_ta: 'TNPSC / அரசு வேலை' },
            { id: 'spoken_it', label_en: 'College & Spoken English', label_ta: 'கல்லூரி & ஆங்கிலம்' },
          ],
        },
        {
          key: 'medium',
          label_en: 'Study Medium',
          label_ta: 'பயிற்சி மொழி',
          options: [
            { id: 'tamil', label_en: 'தமிழ் வழி (Tamil)', label_ta: 'தமிழ் வழி' },
            { id: 'english', label_en: 'English Medium', label_ta: 'ஆங்கில வழி' },
          ],
        },
      ],
      dropdown: {
        key: 'academic_class',
        label_en: 'Select Your Course / Class',
        label_ta: 'உங்கள் பாடப்பிரிவு / வகுப்பைத் தேர்ந்தெடுக்கவும்',
        options: [
          { id: 'lkg', label: 'LKG Foundation' },
          { id: 'ukg', label: 'UKG Mastery' },
          { id: 'class_1', label: '1st Standard (Class 1)' },
          { id: 'class_2', label: '2nd Standard (Class 2)' },
          { id: 'class_3', label: '3rd Standard (Class 3)' },
          { id: 'class_4', label: '4th Standard (Class 4)' },
          { id: 'class_5', label: '5th Standard (Class 5)' },
          { id: 'class_6', label: '6th Standard (Class 6)' },
          { id: 'class_7', label: '7th Standard (Class 7)' },
          { id: 'class_8', label: '8th Standard (NTSE / NMMS)' },
          { id: 'class_9', label: '9th Standard (Class 9)' },
          { id: 'class_10', label: '10th Board (SSLC / CBSE)' },
          { id: 'class_11', label: '11th (+1 Higher Secondary)' },
          { id: 'class_12', label: '12th Board (+2 HSC / CBSE)' },
          { id: 'international', label: 'International (ICSE / IB)' },
          { id: 'college_ug', label: 'College UG (B.Sc / B.Com / B.A)' },
          { id: 'college_engg', label: 'College Engineering (B.E / B.Tech)' },
          { id: 'neet', label: 'NEET (UG) Medical (/720)' },
          { id: 'jee', label: 'JEE Main & Advanced' },
          { id: 'nda', label: 'NDA & NA Defence' },
          { id: 'gate', label: 'GATE Engineering / PSU' },
          { id: 'cuet', label: 'CUET Central Universities' },
          { id: 'clat', label: 'CLAT Law Entrance' },
          { id: 'tnpsc_4', label: 'TNPSC Group 4 & VAO' },
          { id: 'tnpsc_2', label: 'TNPSC Group 2 & 2A' },
          { id: 'tnpsc_1', label: 'TNPSC Group 1 (DC / DSP)' },
          { id: 'tnusrb', label: 'TNUSRB Police SI / Constable' },
          { id: 'trb_tet', label: 'TRB & TNTET Teacher Exam' },
          { id: 'upsc', label: 'UPSC CSE (IAS / IPS)' },
          { id: 'ifs', label: 'UPSC IFS / Forest' },
          { id: 'banking', label: 'Banking (IBPS / SBI / RBI)' },
          { id: 'ssc', label: 'SSC CGL / CHSL / RRB' },
          { id: 'mba', label: 'MBA (CAT / TANCET)' },
          { id: 'sports_academy', label: 'SAI Sports Academy Track' },
        ],
      },
      extra_input: {
        key: 'exam_track',
        label_en: 'Specific Target Exam / Course (Optional)',
        label_ta: 'தேர்வு / பாடப்பிரிவு (விருப்பம்)',
        placeholder: 'e.g. Class 10, NEET 2027, B.E CSE, TNPSC Group 2',
      },
    },
    {
      id: 'parent',
      hub_key: 'parent',
      main_category: 'Parent',
      default_module: '/dashboard',
      title_en: 'Parent / Guardian • Child Progress & Admissions',
      title_ta: 'பெற்றோர் வழிகாட்டி & சேர்க்கை',
      subtitle_en: 'Monitor child daily study streak, test accuracy & school/college admissions',
      chip_groups: [
        {
          key: 'parent_focus',
          label_en: 'Priority Need',
          label_ta: 'முக்கிய தேவை',
          options: [
            { id: 'daily_study_monitor', label_en: 'Daily Study & Test Reports', label_ta: 'தினசரி படிப்பு அறிக்கை' },
            { id: 'school_admission', label_en: 'School Admissions (LKG–12)', label_ta: 'பள்ளி சேர்க்கை (LKG–12)' },
            { id: 'college_counseling', label_en: 'College Counseling (TNEA / NEET)', label_ta: 'கல்லூரி கலந்தாய்வு' },
            { id: 'scholarship_alerts', label_en: 'Scholarships & Exam Alerts', label_ta: 'கல்வி உதவித்தொகை' },
          ],
        },
        {
          key: 'child_stage',
          label_en: 'Child Age Group',
          label_ta: 'மாணவர் வயது பிரிவு',
          options: [
            { id: 'early_3_10', label_en: 'Primary Foundation (LKG–5th)', label_ta: 'தொடக்கக் கல்வி (LKG–5)' },
            { id: 'teen_11_17', label_en: 'Middle & High School (6th–12th)', label_ta: 'உயர்நிலை (6–12)' },
            { id: 'youth_18_25', label_en: 'College & Competitive Exams', label_ta: 'கல்லூரி / போட்டித் தேர்வு' },
          ],
        },
      ],
      dropdown: null,
    },
    {
      id: 'educator',
      hub_key: 'educator',
      main_category: 'Teacher',
      default_module: '/tuto',
      title_en: 'Teacher / Coaching Mentor • Teaching Studio',
      title_ta: 'ஆசிரியர் & பயிற்சி மையம்',
      subtitle_en: 'Deliver daily 300×8 capsules, create question banks & mentor students',
      chip_groups: [
        {
          key: 'teaching_level',
          label_en: 'Teaching Specialization',
          label_ta: 'கற்பித்தல் பிரிவு',
          options: [
            { id: 'school_coaching', label_en: 'School Tuition (LKG–12)', label_ta: 'பள்ளி பாடம் (LKG–12)' },
            { id: 'neet_jee_faculty', label_en: 'NEET / JEE Coaching', label_ta: 'NEET / JEE பயிற்சி' },
            { id: 'govt_exam_faculty', label_en: 'TNPSC / UPSC / Banking', label_ta: 'போட்டித் தேர்வு பயிற்சி' },
            { id: 'college_skill_mentor', label_en: 'College & Tech Mentoring', label_ta: 'கல்லூரி வழிகாட்டி' },
          ],
        },
      ],
      dropdown: null,
      extra_input: {
        key: 'teaching_subject',
        label_en: 'Primary Subject / Institute Name (Optional)',
        label_ta: 'பாடம் / பயிற்சி மைய பெயர் (விருப்பம்)',
        placeholder: 'e.g. Physics / Sri Sarada Coaching Centre',
      },
    },
    {
      id: 'counselor',
      hub_key: 'counselor',
      main_category: 'Counselor',
      default_module: '/admissions',
      title_en: 'Admissions & Career Counselor',
      title_ta: 'கல்வி & கல்லூரி சேர்க்கை ஆலோசகர்',
      subtitle_en: 'School/college admission guidance, TNEA/NEET/JoSAA cutoffs & scholarships',
      chip_groups: [
        {
          key: 'counseling_track',
          label_en: 'Consultancy Stream',
          label_ta: 'ஆலோசனை பிரிவு',
          options: [
            { id: 'tnea_eng', label_en: 'Engineering (TNEA / JoSAA)', label_ta: 'பொறியியல் சேர்க்கை' },
            { id: 'neet_med', label_en: 'Medical / Paramedical (NEET)', label_ta: 'மருத்துவ சேர்க்கை' },
            { id: 'arts_science_law', label_en: 'Arts, Science & Law', label_ta: 'கலை, அறிவியல் & சட்டம்' },
            { id: 'abroad_scholarships', label_en: 'Scholarships & Study Abroad', label_ta: 'வெளிநாடு & உதவித்தொகை' },
          ],
        },
      ],
      dropdown: null,
      extra_input: {
        key: 'counseling_center',
        label_en: 'Consultancy / Center City (Optional)',
        label_ta: 'ஆலோசனை மைய நகரம் (விருப்பம்)',
        placeholder: 'e.g. Chennai / Madurai Admission Desk',
      },
    },
  ],
};

function buildNextStepsForRole(roleId, selections = {}, geo = null) {
  const district = geo?.district || 'Tamil Nadu';
  const pinLabel = geo?.pincode ? `${district} (${geo.pincode})` : district;
  const r = normalizeTargetRoleId(roleId);

  if (r === 'parent') {
    return [
      {
        id: 'parent_overview',
        title_en: 'View Child Daily Learning Overview',
        title_ta: 'மாணவர் தினசரி படிப்பு நிலவரம்',
        desc_en: `Synced for ${pinLabel} (${selections.child_stage || 'Education & Admissions'})`,
        web_hub: 'parent',
        web_url: '/dashboard',
        flutter_route: '/home',
      },
      {
        id: 'admissions_cutoffs',
        title_en: 'Explore School & College Admissions',
        title_ta: 'பள்ளி & கல்லூரி சேர்க்கை வழிகாட்டி',
        desc_en: 'TNEA, NEET, JoSAA cutoff calculator & seat planning',
        web_hub: 'parent',
        web_url: '/admissions',
        flutter_route: '/admissions',
      },
      {
        id: 'sia_advisor',
        title_en: 'Ask SIA Admissions & Study Advisor',
        title_ta: 'SIA கல்வி ஆலோசகரிடம் கேளுங்கள்',
        desc_en: '24/7 bilingual guidance for fees, scholarships & study plans',
        web_hub: 'parent',
        web_url: '/sia',
        flutter_route: '/sia',
      },
    ];
  }

  if (r === 'educator') {
    return [
      {
        id: 'teach_hub',
        title_en: 'Open Daily 300×8 Teaching Plans',
        title_ta: 'தினசரி 300×8 பாடத்திட்டத்தைத் திறக்க',
        desc_en: `Deliver structured lessons for ${selections.teaching_subject || 'your batch'} (${pinLabel})`,
        web_hub: 'educator',
        web_url: '/tuto',
        flutter_route: '/teacho',
      },
      {
        id: 'educator_studio',
        title_en: 'Review Curriculum & Student Tasks',
        title_ta: 'பாடத்திட்டம் & மாணவர் பயிற்சிகளை பார்க்க',
        desc_en: 'Assign mock tests and evaluate student submissions',
        web_hub: 'educator',
        web_url: '/admin/tuto',
        flutter_route: '/tuto_admin',
      },
      {
        id: 'sia_tutor',
        title_en: 'Use SIA AI Doubt & Notes Generator',
        title_ta: 'SIA AI குறிப்புகள் & வினா உதவியாளர்',
        desc_en: 'Instant bilingual explanations for classroom teaching',
        web_hub: 'educator',
        web_url: '/sia',
        flutter_route: '/sia',
      },
    ];
  }

  if (r === 'counselor') {
    return [
      {
        id: 'admissions_desk',
        title_en: 'Open College Admissions & Cutoff Desk',
        title_ta: 'கல்லூரி சேர்க்கை & Cutoff மையம்',
        desc_en: `Live counseling guide for ${pinLabel}`,
        web_hub: 'counselor',
        web_url: '/admissions',
        flutter_route: '/admissions',
      },
      {
        id: 'sia_counsel',
        title_en: 'Run AI Eligibility & Scholarship Check',
        title_ta: 'AI தகுதி & உதவித்தொகை சரிபார்ப்பு',
        desc_en: 'Match marks, community rank & govt scholarship eligibility',
        web_hub: 'counselor',
        web_url: '/sia',
        flutter_route: '/sia',
      },
      {
        id: 'test_analytics',
        title_en: 'Check Entrance Exam Cutoffs & Practice',
        title_ta: 'நுழைவுத் தேர்வு Cutoff & பயிற்சி',
        desc_en: 'NEET, TNEA, JEE & TNPSC benchmark metrics',
        web_hub: 'counselor',
        web_url: '/tuto',
        flutter_route: '/testo',
      },
    ];
  }

  return [
    {
      id: 'tuto_plan',
      title_en: 'Start Today’s 300×8 Study Capsule',
      title_ta: 'இன்றைய 300×8 பாடத்தைத் தொடங்குக',
      desc_en: `Personalized for ${selections.exam_goal || 'your exam'} (${pinLabel})`,
      web_hub: 'student',
      web_url: '/tuto',
      flutter_route: '/teacho',
    },
    {
      id: 'testo_mock',
      title_en: 'Take 10-Min Timed Practice CBT',
      title_ta: '10-நிமிட மாதிரித் தேர்வை எழுதுக',
      desc_en: 'Instant accuracy & state/district ranking card',
      web_hub: 'student',
      web_url: '/tuto',
      flutter_route: '/testo',
    },
    {
      id: 'admissions_guide',
      title_en: 'Check College Admissions & Scholarships',
      title_ta: 'கல்லூரி சேர்க்கை & கல்வி உதவித்தொகை',
      desc_en: 'TNEA, NEET cutoffs, courses & ₹0 Telegram quiz alerts',
      web_hub: 'student',
      web_url: '/admissions',
      flutter_route: '/admissions',
    },
  ];
}

async function completeRoleOnboarding({
  phone,
  full_name,
  pincode,
  latitude,
  longitude,
  full_address,
  avatar_url,
  gemini_api_key,
  role_id = 'student',
  selections = {},
  pin,
  pin_lock_enabled,
}) {
  await ensureOnboardingColumns();
  const { clean10 } = normalizePhone(phone);
  if (!clean10 || clean10.length !== 10) {
    throw new Error('Valid 10-digit mobile number is required');
  }

  const roleCfg = ONBOARDING_SCHEMA.roles.find((r) => r.id === role_id) || ONBOARDING_SCHEMA.roles[0];
  const lockEnabled = pin_lock_enabled === undefined ? true : Boolean(pin_lock_enabled);

  if (pin && /^\d{4}$/.test(String(pin))) {
    const hashed = hashPinSha(String(pin));
    await pool.query(
      `UPDATE profiles SET pin_hash = $1, pin_set_at = NOW(), pin_lock_enabled = $3, updated_at = NOW() WHERE phone = $2 OR whatsapp = $2`,
      [hashed, clean10, lockEnabled]
    ).catch(() => {});
  }

  const setup = await quickSetupUserAndFamily({
    phone: clean10,
    full_name: full_name ? String(full_name).trim() : undefined,
    pincode: pincode ? String(pincode).replace(/\D/g, '').slice(0, 6) : undefined,
    latitude: latitude ? Number(latitude) : undefined,
    longitude: longitude ? Number(longitude) : undefined,
    full_address: full_address ? String(full_address).trim() : undefined,
    avatar_url: avatar_url ? String(avatar_url).trim() : undefined,
    gemini_api_key: gemini_api_key ? String(gemini_api_key).trim() : undefined,
    pin_lock_enabled: lockEnabled,
    hub_category: roleCfg.hub_key,
    main_category: roleCfg.main_category,
    default_module: roleCfg.default_module,
    academic_class: selections?.academic_class || undefined,
    crop_or_trade: selections?.primary_crop || selections?.shop_name || selections?.vehicle_type || undefined,
    markWhatsappInbound: true,
  });

  const prevProfRes = await pool.query(
    `SELECT onboarding_answers FROM profiles WHERE phone = $1 OR whatsapp = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
    [clean10]
  ).catch(() => ({ rows: [] }));
  const prevAnswers =
    prevProfRes.rows[0]?.onboarding_answers && typeof prevProfRes.rows[0].onboarding_answers === 'object'
      ? prevProfRes.rows[0].onboarding_answers
      : {};

  const cleanAnswers = {
    ...prevAnswers,
    role_id: roleCfg.id,
    hub_key: roleCfg.hub_key,
    ...(selections && typeof selections === 'object' ? selections : {}),
    completed_at: new Date().toISOString(),
  };

  await pool.query(
    `UPDATE profiles
     SET onboarding_completed = TRUE,
         onboarding_complete = TRUE,
         profile_complete = TRUE,
         onboarding_answers = $2::jsonb,
         main_category = COALESCE(NULLIF($3, ''), main_category),
         active_hub = COALESCE(NULLIF($4, ''), active_hub),
         default_module = COALESCE(NULLIF($5, ''), default_module),
         username = COALESCE(NULLIF(username, ''), $7),
         pin_lock_enabled = $8,
         updated_at = NOW()
     WHERE phone = $1 OR whatsapp = $1 OR id = $6`,
    [
      clean10,
      JSON.stringify(cleanAnswers),
      roleCfg.main_category,
      roleCfg.hub_key,
      roleCfg.default_module,
      setup?.profile?.id || null,
      clean10,
      lockEnabled,
    ]
  ).catch(() => {});

  // If business role supplied a shop name, seed business_profiles cleanly
  if (roleCfg.id === 'entrepreneur' && selections?.shop_name && setup?.geo?.pincode) {
    await pool.query(
      `INSERT INTO public.business_profiles
         (owner_phone, family_id, owner_name, shop_name, category, services_offered, upi_id, pincode, district, taluk, village, active, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE, NOW())
       ON CONFLICT (owner_phone) DO UPDATE SET
         shop_name = COALESCE(NULLIF(EXCLUDED.shop_name, ''), public.business_profiles.shop_name),
         category = EXCLUDED.category,
         upi_id = COALESCE(NULLIF(EXCLUDED.upi_id, ''), public.business_profiles.upi_id),
         pincode = COALESCE(EXCLUDED.pincode, public.business_profiles.pincode),
         district = COALESCE(EXCLUDED.district, public.business_profiles.district),
         active = TRUE,
         updated_at = NOW()`,
      [
        clean10,
        setup?.family?.id || null,
        full_name || setup?.profile?.full_name || 'Owner',
        String(selections.shop_name).trim().slice(0, 120),
        selections.biz_type || 'kirana_retail',
        selections.billing_mode || 'upi_khata',
        setup?.profile?.upi_id || `${clean10}@upi`,
        setup.geo.pincode,
        setup.geo.district || '',
        setup.geo.taluk || '',
        setup.geo.village || '',
      ]
    ).catch(() => {});
  }

  // If driver role supplied vehicle details, sync drivers record cleanly
  if (roleCfg.id === 'driver' && (selections?.vehicle_type || selections?.vehicle_number)) {
    const vType = String(selections.vehicle_type || 'autoo').trim();
    const vNum = selections.vehicle_number ? String(selections.vehicle_number).trim().toUpperCase() : null;
    await pool.query(
      `INSERT INTO drivers (phone_number, name, vehicle_type, vehicle_registration, upi_id, status)
       VALUES ($1, $2, $3, $4, $5, 'offline')
       ON CONFLICT (phone_number) DO UPDATE SET
         name = COALESCE(NULLIF(EXCLUDED.name, ''), drivers.name),
         vehicle_type = COALESCE(NULLIF(EXCLUDED.vehicle_type, ''), drivers.vehicle_type),
         vehicle_registration = COALESCE(NULLIF(EXCLUDED.vehicle_registration, ''), drivers.vehicle_registration),
         upi_id = COALESCE(NULLIF(EXCLUDED.upi_id, ''), drivers.upi_id)`,
      [
        clean10,
        full_name || setup?.profile?.full_name || 'Driver Partner',
        vType,
        vNum,
        setup?.profile?.upi_id || null,
      ]
    ).catch(() => {});
  }

  // Auto-provision student Education OS profile + start at Day 1 for new student onboarding
  let seededStudent = null;
  if (roleCfg.id === 'student' || selections?.exam_goal || selections?.academic_class) {
    try {
      const { mapOnboardingSelectionsToTrack, ensureEduSeedForStudent } = require('./educationDashboardService');
      const mapped = mapOnboardingSelectionsToTrack(selections || {});
      seededStudent = await ensureEduSeedForStudent(clean10, {
        fullName: full_name || setup?.profile?.full_name,
        examGoal: mapped.trackKey,
        schoolBoard: selections?.school_board || mapped.board,
        preferredLang: selections?.medium === 'tamil' ? 'ta' : 'en',
        resetDayOne: roleCfg.id === 'student' && !prevAnswers?.completed_at,
      }).catch(() => null);
    } catch (_) {}
  }

  const next_steps = buildNextStepsForRole(roleCfg.id, cleanAnswers, setup?.geo);
  return {
    role_cfg: roleCfg,
    answers: cleanAnswers,
    setup,
    next_steps,
    unlocked_day: 1,
    selected_track: seededStudent?.track?.key || String(seededStudent?.academic_class || selections?.academic_class || 'class_10').toLowerCase(),
    selected_board: seededStudent?.school_board || selections?.school_board || 'TNSB',
    selected_course_id: seededStudent?.active_course_id || 'school-std-10',
  };
}

function resolveCanonicalRoleId({ onboardingAnswers = {}, activeHub = '', mainCategory = '', role = '' } = {}) {
  const hub = String(activeHub || '').trim().toLowerCase();
  const cat = String(mainCategory || '').trim().toLowerCase();
  const onb = String(onboardingAnswers?.role_id || '').trim().toLowerCase();
  const r = String(role || '').trim().toLowerCase();

  if (hub === 'parent' || onb === 'parent' || cat.includes('parent')) return 'parent';
  if (hub === 'educator' || onb === 'educator' || cat.includes('teach') || cat.includes('educator') || cat.includes('coach') || r === 'educator' || r === 'teacher') return 'educator';
  if (hub === 'counselor' || onb === 'counselor' || cat.includes('counselor') || cat.includes('admission') || r === 'counselor') return 'counselor';
  if (hub === 'student' || hub === 'learn' || onb === 'student' || cat.includes('stud') || r === 'student') return 'student';
  if (hub === 'family' || cat.includes('family')) return 'parent';
  return 'student';
}

function normalizeTargetRoleId(rawRoleId) {
  const s = String(rawRoleId || '').trim().toLowerCase();
  if (s === 'parent' || s === 'family' || s === 'guardian') return 'parent';
  if (s.includes('teach') || s.includes('educat') || s.includes('coach') || s.includes('mentor')) return 'educator';
  if (s.includes('counsel') || s.includes('advis') || s.includes('admiss')) return 'counselor';
  return 'student';
}

/**
 * Inspects an already-registered user's existing profile, family, business, driver & student records
 * and determines whether switching to [targetRoleId] requires any mode-specific special input.
 * Never asks general onboarding fields (name, mobile, pincode, address, photo, gemini, PIN).
 */
async function getModeRequirementsAndContext({ phone, targetRoleId = 'student' }) {
  await ensureOnboardingColumns();
  const { clean10 } = normalizePhone(phone || '');
  const roleId = normalizeTargetRoleId(targetRoleId);
  const roleCfg = ONBOARDING_SCHEMA.roles.find((r) => r.id === roleId) || ONBOARDING_SCHEMA.roles[0];

  if (!clean10 || clean10.length !== 10) {
    return {
      registered: false,
      target_role: roleId,
      role_cfg: roleCfg,
      needs_special_input: false,
      missing_keys: [],
      existing_mode_values: {},
      profile_summary: null,
      special_fields: {
        chip_groups: roleCfg.chip_groups || [],
        dropdown: roleCfg.dropdown || null,
        extra_input: roleCfg.extra_input || null,
      },
    };
  }

  const variants = getPhoneVariants(clean10);
  const [profile, driver, bizRes, stuRes, famRes] = await Promise.all([
    findProfileByPhone(clean10).catch(() => null),
    findDriverByPhone(clean10).catch(() => null),
    pool.query(`SELECT * FROM public.business_profiles WHERE owner_phone = ANY($1::text[]) LIMIT 1`, [variants]).catch(() => ({ rows: [] })),
    pool.query(`SELECT * FROM public.tuto_student_profiles WHERE user_phone = ANY($1::text[]) LIMIT 1`, [variants]).catch(() => ({ rows: [] })),
    pool.query(`SELECT * FROM families WHERE head_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
  ]);

  const bizRow = bizRes?.rows?.[0] || null;
  const stuRow = stuRes?.rows?.[0] || null;
  const famRow = famRes?.rows?.[0] || null;
  const onb = profile?.onboarding_answers && typeof profile.onboarding_answers === 'object' ? profile.onboarding_answers : {};
  const finalPin = profile?.pincode || famRow?.pincode || '';
  const isRegistered = hasCompletedRegistration(profile, finalPin, false);

  const profileSummary = {
    phone: clean10,
    full_name: profile?.full_name || famRow?.family_name || '',
    pincode: finalPin,
    district: profile?.district || famRow?.district || '',
    full_address: profile?.full_address || profile?.location || '',
    avatar_url: profile?.avatar_url || '',
    upi_id: profile?.upi_id || driver?.upi_id || bizRow?.upi_id || '',
    has_gemini_key: Boolean(profile?.gemini_api_key),
    has_pin: Boolean(profile?.pin_hash),
    active_role_id: resolveCanonicalRoleId({
      onboardingAnswers: onb,
      activeHub: famRow?.active_hub || profile?.active_hub,
      mainCategory: profile?.main_category,
      role: profile?.role,
    }),
  };

  let existingModeValues = {};
  let missingKeys = [];
  let extraUpiField = null;

  if (roleId === 'student') {
    const examGoal = onb.exam_goal || (stuRow?.exam_goal && stuRow.exam_goal !== 'class_10' ? stuRow.exam_goal : '');
    const academicClass = onb.academic_class || profile?.academic_class || (stuRow?.academic_class && stuRow.academic_class !== 'class_10' ? stuRow.academic_class : '');
    const medium = onb.medium || (profile?.preferred_lang === 'ta' ? 'tamil' : (profile?.preferred_lang === 'en' ? 'english' : ''));
    const examTrack = onb.exam_track || '';
    existingModeValues = {
      ...(examGoal ? { exam_goal: examGoal } : {}),
      ...(medium ? { medium } : {}),
      ...(academicClass ? { academic_class: academicClass } : {}),
      ...(examTrack ? { exam_track: examTrack } : {}),
    };
    if (!examGoal && !academicClass) {
      missingKeys = ['exam_goal', 'academic_class'];
    }
  } else if (roleId === 'educator') {
    const teachingLevel = onb.teaching_level || '';
    const teachingSubject = onb.teaching_subject || '';
    existingModeValues = {
      ...(teachingLevel ? { teaching_level: teachingLevel } : {}),
      ...(teachingSubject ? { teaching_subject: teachingSubject } : {}),
    };
    if (!teachingLevel && !teachingSubject) {
      missingKeys = ['teaching_level', 'teaching_subject'];
    }
  } else if (roleId === 'counselor') {
    const counselingTrack = onb.counseling_track || '';
    const counselingCenter = onb.counseling_center || '';
    existingModeValues = {
      ...(counselingTrack ? { counseling_track: counselingTrack } : {}),
      ...(counselingCenter ? { counseling_center: counselingCenter } : {}),
    };
    if (!counselingTrack) {
      missingKeys = ['counseling_track'];
    }
  } else {
    // parent mode uses existing profile + pincode directly — no extra setup prompt needed
    existingModeValues = {
      parent_focus: onb.parent_focus || 'daily_study_monitor',
      child_stage: onb.child_stage || 'teen_11_17',
    };
    missingKeys = [];
  }

  return {
    registered: isRegistered,
    target_role: roleId,
    role_cfg: roleCfg,
    needs_special_input: missingKeys.length > 0,
    missing_keys: missingKeys,
    existing_mode_values: existingModeValues,
    profile_summary: profileSummary,
    special_fields: {
      chip_groups: roleCfg.chip_groups || [],
      dropdown: roleCfg.dropdown || null,
      extra_input: roleCfg.extra_input || null,
      upi_input: extraUpiField,
    },
  };
}

/**
 * Switches mode/role for an already-registered user WITHOUT re-running full onboarding.
 * Reuses all existing profile data and only requests mode-specific special inputs when missing.
 */
async function switchRegisteredUserMode({
  phone,
  role_id,
  hub_category,
  mode_inputs = {},
  check_special_inputs = false,
} = {}) {
  const targetRoleId = normalizeTargetRoleId(role_id || hub_category);
  const ctx = await getModeRequirementsAndContext({ phone, targetRoleId });
  const { clean10 } = normalizePhone(phone || '');
  const suppliedInputs = mode_inputs && typeof mode_inputs === 'object' ? mode_inputs : {};
  const hasSuppliedInputs = Object.values(suppliedInputs).some((v) => v !== undefined && v !== null && String(v).trim() !== '');

  if (check_special_inputs && ctx.needs_special_input && !hasSuppliedInputs) {
    return {
      switched: false,
      needs_special_input: true,
      ...ctx,
    };
  }

  const roleCfg = ctx.role_cfg;
  const mergedModeValues = {
    ...ctx.existing_mode_values,
    ...Object.fromEntries(
      Object.entries(suppliedInputs).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    ),
  };

  if (clean10 && clean10.length === 10) {
    const prevProfRes = await pool.query(
      `SELECT id, full_name, pincode, district, taluk, village, family_id, upi_id, onboarding_answers
       FROM profiles
       WHERE phone = $1 OR whatsapp = $1
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [clean10]
    ).catch(() => ({ rows: [] }));
    const prof = prevProfRes.rows[0] || null;
    const prevAnswers =
      prof?.onboarding_answers && typeof prof.onboarding_answers === 'object' ? prof.onboarding_answers : {};
    const nextAnswers = {
      ...prevAnswers,
      ...mergedModeValues,
      role_id: roleCfg.id,
      hub_key: roleCfg.hub_key,
      mode_switched_at: new Date().toISOString(),
    };

    const nextUpi =
      suppliedInputs.upi_id && String(suppliedInputs.upi_id).includes('@')
        ? String(suppliedInputs.upi_id).trim()
        : null;
    const nextAcademicClass =
      roleCfg.id === 'student' && mergedModeValues.academic_class
        ? String(mergedModeValues.academic_class)
        : null;

    await pool.query(
      `UPDATE profiles
       SET active_hub = $1,
           main_category = $2,
           default_module = $3,
           onboarding_answers = $4::jsonb,
           academic_class = COALESCE($5, academic_class),
           upi_id = COALESCE($6, upi_id),
           updated_at = NOW()
       WHERE phone = $7 OR whatsapp = $7`,
      [
        roleCfg.hub_key,
        roleCfg.main_category,
        roleCfg.default_module,
        JSON.stringify(nextAnswers),
        nextAcademicClass,
        nextUpi,
        clean10,
      ]
    ).catch(() => {});

    await pool.query(
      `UPDATE families SET active_hub = $1, updated_at = NOW() WHERE head_phone = $2`,
      [roleCfg.hub_key, clean10]
    ).catch(() => {});

    if (roleCfg.id === 'entrepreneur' && mergedModeValues.shop_name) {
      await pool.query(
        `INSERT INTO public.business_profiles
           (owner_phone, family_id, owner_name, shop_name, category, services_offered, upi_id, pincode, district, taluk, village, active, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE, NOW())
         ON CONFLICT (owner_phone) DO UPDATE SET
           shop_name = COALESCE(NULLIF(EXCLUDED.shop_name, ''), public.business_profiles.shop_name),
           category = COALESCE(NULLIF(EXCLUDED.category, ''), public.business_profiles.category),
           upi_id = COALESCE(NULLIF(EXCLUDED.upi_id, ''), public.business_profiles.upi_id),
           active = TRUE,
           updated_at = NOW()`,
        [
          clean10,
          prof?.family_id || null,
          prof?.full_name || 'Owner',
          String(mergedModeValues.shop_name).trim().slice(0, 120),
          mergedModeValues.biz_type || 'kirana_retail',
          mergedModeValues.billing_mode || 'upi_khata',
          nextUpi || prof?.upi_id || `${clean10}@upi`,
          prof?.pincode || null,
          prof?.district || '',
          prof?.taluk || '',
          prof?.village || '',
        ]
      ).catch(() => {});
    }

    if (roleCfg.id === 'driver' && (mergedModeValues.vehicle_type || mergedModeValues.vehicle_number)) {
      const vType = String(mergedModeValues.vehicle_type || 'autoo').trim();
      const vNum = mergedModeValues.vehicle_number ? String(mergedModeValues.vehicle_number).trim().toUpperCase() : null;
      await pool.query(
        `INSERT INTO drivers (phone_number, name, vehicle_type, vehicle_registration, upi_id, status)
         VALUES ($1, $2, $3, $4, $5, 'offline')
         ON CONFLICT (phone_number) DO UPDATE SET
           vehicle_type = COALESCE(NULLIF(EXCLUDED.vehicle_type, ''), drivers.vehicle_type),
           vehicle_registration = COALESCE(NULLIF(EXCLUDED.vehicle_registration, ''), drivers.vehicle_registration),
           upi_id = COALESCE(NULLIF(EXCLUDED.upi_id, ''), drivers.upi_id)`,
        [
          clean10,
          prof?.full_name || 'Driver Partner',
          vType,
          vNum,
          nextUpi || prof?.upi_id || null,
        ]
      ).catch(() => {});
    }

    if (roleCfg.id === 'student' && (mergedModeValues.exam_goal || mergedModeValues.academic_class)) {
      try {
        const { mapOnboardingSelectionsToTrack, ensureEduSeedForStudent } = require('./educationDashboardService');
        const mapped = mapOnboardingSelectionsToTrack(mergedModeValues);
        await ensureEduSeedForStudent(clean10, {
          fullName: prof?.full_name,
          examGoal: mapped.trackKey,
          schoolBoard: mapped.board,
          preferredLang: mergedModeValues.medium === 'tamil' ? 'ta' : 'en',
        }).catch(() => {});
      } catch (_) {}
    }

    const next_steps = buildNextStepsForRole(roleCfg.id, nextAnswers, {
      pincode: prof?.pincode || ctx.profile_summary?.pincode,
      district: prof?.district || ctx.profile_summary?.district,
    });

    return {
      switched: true,
      needs_special_input: false,
      hub: roleCfg.hub_key,
      role_id: roleCfg.id,
      effective_role_id: roleCfg.id,
      main_category: roleCfg.main_category,
      default_module: roleCfg.default_module,
      onboarding_answers: nextAnswers,
      profile_summary: {
        ...ctx.profile_summary,
        ...(nextUpi ? { upi_id: nextUpi } : {}),
        active_role_id: roleCfg.id,
      },
      next_steps,
    };
  }

  return {
    switched: true,
    needs_special_input: false,
    hub: roleCfg.hub_key,
    role_id: roleCfg.id,
    effective_role_id: roleCfg.id,
    main_category: roleCfg.main_category,
    default_module: roleCfg.default_module,
    onboarding_answers: mergedModeValues,
    profile_summary: ctx.profile_summary,
    next_steps: buildNextStepsForRole(roleCfg.id, mergedModeValues, null),
  };
}

module.exports = {
  ONBOARDING_SCHEMA,
  ensureOnboardingColumns,
  isGenericDisplayName,
  hasCompletedRegistration,
  normalizeTargetRoleId,
  resolveCanonicalRoleId,
  buildNextStepsForRole,
  completeRoleOnboarding,
  getModeRequirementsAndContext,
  switchRegisteredUserMode,
};
