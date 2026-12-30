const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { evaluateMarksCutoff } = require('./autoBotEngine');

let admitoSchemaPromise = null;

async function ensureAdmitoTables() {
  if (admitoSchemaPromise) return admitoSchemaPromise;
  admitoSchemaPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.edu_admission_profiles (
        user_phone TEXT PRIMARY KEY,
        student_name TEXT DEFAULT '',
        stage TEXT DEFAULT 'plus1_plus2',
        current_class TEXT DEFAULT '',
        board TEXT DEFAULT 'TNSB',
        subject_stream TEXT DEFAULT '',
        marks_pct TEXT DEFAULT '',
        entrance_exam TEXT DEFAULT '',
        entrance_score TEXT DEFAULT '',
        english_level TEXT DEFAULT 'basic_school',
        preferred_region TEXT DEFAULT 'tn',
        target_course_id TEXT DEFAULT '',
        target_goal TEXT DEFAULT '',
        budget_band TEXT DEFAULT 'govt_aided',
        family_income_band TEXT DEFAULT 'under_2_5l',
        community TEXT DEFAULT 'BC',
        first_graduate BOOLEAN DEFAULT FALSE,
        district TEXT DEFAULT '',
        career_dream TEXT DEFAULT '',
        student_intro_video_url TEXT DEFAULT '',
        counselor_video_url TEXT DEFAULT '',
        counselor_video_title TEXT DEFAULT '',
        counselor_notes TEXT DEFAULT '',
        counselor_phone TEXT DEFAULT '',
        swot_json JSONB DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS public.edu_admission_videos (
        id BIGSERIAL PRIMARY KEY,
        target_phone TEXT DEFAULT 'ALL',
        stage TEXT DEFAULT 'all',
        title TEXT NOT NULL,
        tamil_title TEXT DEFAULT '',
        youtube_url TEXT NOT NULL,
        youtube_id TEXT DEFAULT '',
        summary TEXT DEFAULT '',
        created_by TEXT DEFAULT 'admin',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `).catch((err) => {
      admitoSchemaPromise = null;
      console.warn('[ADMITO SCHEMA WARN]', err.message);
    });
  })();
  return admitoSchemaPromise;
}

function extractYoutubeId(rawUrl = '') {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const m =
    s.match(/[?&]v=([A-Za-z0-9_-]{6,15})/) ||
    s.match(/youtu\.be\/([A-Za-z0-9_-]{6,15})/) ||
    s.match(/youtube\.com\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,15})/);
  return m ? m[1] : '';
}

const ADMITO_INSTITUTION_CATALOG = [
  // ── SCHOOL ADMISSIONS (Samacheer, CBSE, ICSE, IB/Cambridge) ──────────────────
  {
    id: 'sch_jnv_kvs_govt',
    stage: 'school',
    category: 'school_board',
    region: 'india',
    board: 'CBSE (Govt Merit Free)',
    name: 'Jawahar Navodaya Vidyalaya (JNV) & Kendriya Vidyalaya',
    tamil_name: 'நவோதயா & கேந்திரிய வித்யாலயா (CBSE இலவசப் பள்ளி)',
    city: 'All Districts, Tamil Nadu & India',
    fees_band: 'Free / ₹0 Tuition + Hostel (JNV Class 6–12)',
    cutoff_or_eligibility: 'JNVST Selection Test (Class 6 / 9 / 11)',
    portal_url: 'https://navodaya.gov.in',
    swot: {
      s: ['Zero/minimal fees with CBSE English-medium quality & free hostel (JNV)', 'Strong peer group & NDA/NEET/JEE base'],
      w: ['Entry test competition is high; Class 6 application closes early each year'],
      o: ['75% rural reservation benefit; smooth shift to IIT/AIIMS coaching'],
      t: ['Missing the JNVST annual application window loses a free merit seat'],
    },
  },
  {
    id: 'sch_tn_cbse_top',
    stage: 'school',
    category: 'school_board',
    region: 'tn',
    board: 'CBSE / NCERT',
    name: 'Top CBSE Schools (PSBB, Chettinad, DAV, Adhyapana)',
    tamil_name: 'சிறந்த CBSE பள்ளிகள் (PSBB, செட்டிநாடு, DAV)',
    city: 'Chennai, Coimbatore, Madurai, Trichy, District HQ',
    fees_band: '₹45,000 – ₹1,40,000 / yr (25% RTE Free Quota Available)',
    cutoff_or_eligibility: 'LKG–9 Admission Test / RTE 25% Quota for Low-Income',
    portal_url: 'https://rte.tnschools.gov.in',
    swot: {
      s: ['NCERT syllabus matches 100% with NEET, JEE, CUET & UPSC', 'Balanced English fluency + conceptual learning'],
      w: ['Private fees can be costly unless applied under TN RTE 25% free quota'],
      o: ['Smooth nationwide transfer & national entrance alignment from Class 6'],
      t: ['Confirm real CBSE affiliation number before paying admission advance'],
    },
  },
  {
    id: 'sch_intl_ib_igcse',
    stage: 'school',
    category: 'school_board',
    region: 'india',
    board: 'IB / Cambridge IGCSE (International)',
    name: 'IB & Cambridge International Schools (KIS, American Intl, Oakridge)',
    tamil_name: 'சர்வதேச IB & கேம்பிரிட்ஜ் பள்ளிகள் (வெளிநாட்டு உயர்கல்விக்கு)',
    city: 'Kodaikanal, Chennai, Bengaluru, Coimbatore',
    fees_band: '₹1,80,000 – ₹7,50,000 / yr (Merit Scholarships Exist)',
    cutoff_or_eligibility: 'LKG–12 Portfolio, English Interaction & Assessment',
    portal_url: 'https://www.ibo.org',
    swot: {
      s: ['Globally accepted for US/UK/Germany/Singapore universities', 'Inquiry-based projects, labs & fluent English presentation'],
      w: ['Expensive tuition; NOT tailored for Tamil Nadu TNEA or NEET state pattern'],
      o: ['Direct scholarship pathways to global universities without extra bridge year'],
      t: ['Do NOT switch to IB in Class 11 if the student targets NEET/TNEA state exams'],
    },
  },

  // ── UG MEDICAL & ALLIED HEALTH (NEET + NURSING + AYUSH) ─────────────────────
  {
    id: 'ug_mmc_aiims_neet',
    stage: 'ug',
    category: 'medical',
    region: 'tn',
    board: 'NEET UG',
    name: 'Madras Medical College (MMC), Stanley, CMC Vellore & AIIMS Madurai',
    tamil_name: 'மெட்ராஸ் மருத்துவக் கல்லூரி, ஸ்டான்லி, CMC & எய்ம்ஸ்',
    city: 'Chennai, Vellore, Madurai, New Delhi (AIIMS)',
    fees_band: '₹18,000 – ₹55,000 / yr (Govt MBBS Quota)',
    cutoff_or_eligibility: 'NEET 610+ (AIQ/OC) · 545+ (BC) · 450+ (Govt School 7.5% Quota)',
    portal_url: 'https://tnmedicalselection.net',
    swot: {
      s: ['Very low Govt fee, massive patient exposure & top PG NEET clinical training', '7.5% TN Govt School quota helps village students win free MBBS seats'],
      w: ['Ultra-high cutoff; wrong Physics numericals cost 20–40 marks easily'],
      o: ['Guaranteed career respect; clear PG/Govt doctor/research path'],
      t: ['Private deemed MBBS fees (₹20–25L/yr) trap families in heavy loans if score <500'],
    },
  },
  {
    id: 'ug_nursing_allied_health',
    stage: 'ug',
    category: 'medical',
    region: 'tn',
    board: '12th PCB Merit / Paramedical',
    name: 'Govt Nursing, B.Sc Allied Health, BPT & Pharm.D (TN Medical Directorate)',
    tamil_name: 'அரசு செவிலியர் (B.Sc Nursing), பிசியோதெரபி & துணை மருத்துவம்',
    city: 'Chennai, Coimbatore, Madurai, Salem, Thanjavur',
    fees_band: '₹5,000 – ₹35,000 / yr (High Global Job Demand)',
    cutoff_or_eligibility: '12th Biology + Physics + Chemistry Marks (No NEET Donation)',
    portal_url: 'https://tnmedicalselection.net',
    swot: {
      s: ['Immediate jobs in TN hospitals & high salary abroad (UK, Germany, Singapore, Gulf)', 'Low fee in Govt Medical College paramedical wings'],
      w: ['Requires strong English / OET certification for high-pay foreign nursing'],
      o: ['Pair with AISOLOGY English & OET prep for ₹1.5L–₹3L/mo abroad hospital placement'],
      t: ['Avoid unapproved private colleges without INC / State Nursing Council recognition'],
    },
  },

  // ── UG ENGINEERING & TECH (TNEA + JEE) ──────────────────────────────────────
  {
    id: 'ug_iitm_nitt_ceg',
    stage: 'ug',
    category: 'engineering',
    region: 'india',
    board: 'JEE Main / Adv & TNEA Maths-Physics-Chem',
    name: 'IIT Madras, NIT Trichy, Anna University (CEG / MIT), PSG Tech, SSN',
    tamil_name: 'IIT மெட்ராஸ், NIT திருச்சி, அண்ணா பல்கலை (CEG/MIT), PSG',
    city: 'Chennai, Trichy, Coimbatore, Madurai',
    fees_band: '₹40,000 – ₹2,10,000 / yr (Tamil Pudhalvan & SC/ST/FG Waivers)',
    cutoff_or_eligibility: 'TNEA 192+ / JEE 96+%ile (Top CSE/AI/ECE)',
    portal_url: 'https://www.tneaonline.org',
    swot: {
      s: ['Top campus placements, core R&D labs & global alumni network', 'First Graduate + Puthumai Penn / Tamil Pudhalvan cut fees to near ₹0'],
      w: ['CSE cutoff is tight (196+); students pick brand over ECE/Mech blindly'],
      o: ['Coding + AI skills turn Tier-1/Govt college into ₹12–35 LPA outcomes'],
      t: ['Avoid tier-3 private colleges charging ₹2L/yr donation with poor labs'],
    },
  },

  // ── UG ARTS, SCIENCE, COMMERCE, LAW & AGRI ──────────────────────────────────
  {
    id: 'ug_arts_law_agri',
    stage: 'ug',
    category: 'arts_law_agri',
    region: 'tn',
    board: '12th Any Stream / CLAT / CUET / TNGASA',
    name: 'Loyola, MCC, PSG Arts, TNAU Coimbatore Agri, TNDALU / NLU Law, DU',
    tamil_name: 'லயோலா, MCC, PSG, தமிழ்நாடு வேளாண்மை (TNAU) & சட்டக் கல்லூரி',
    city: 'Chennai, Coimbatore, Trichy, New Delhi',
    fees_band: '₹8,000 – ₹65,000 / yr (Govt & Aided Seats)',
    cutoff_or_eligibility: '12th Marks (TNGASA/CUET) · CLAT for NLU Law · TNAU Rank',
    portal_url: 'https://www.tngasa.in',
    swot: {
      s: ['Low fees, extra time for UPSC/TNPSC/CA/Bank prep & strong communication culture', 'B.Sc Agri (TNAU) & Law open Govt officer + corporate jobs'],
      w: ['Plain degree without skills/internships leads to low starting pay'],
      o: ['Pair B.Com with CA/ACCA or B.Sc with Data Analytics & TNPSC prep in AISOLOGY'],
      t: ['Skipping internship & English fluency in 3 UG years delays placement'],
    },
  },

  // ── PG ADMISSIONS (AFTER UG -> MBA, MCA, M.TECH, M.SC, MD) ──────────────────
  {
    id: 'pg_india_top',
    stage: 'pg',
    category: 'pg_mastery',
    region: 'india',
    board: 'CAT / GATE / TANCET / CUET-PG / NEET-PG',
    name: 'IIM Trichy, IISc Bengaluru, Anna Univ CEG, NIT Trichy, MSE, TISS',
    tamil_name: 'IIM திருச்சி, IISc பெங்களூர், அண்ணா பல்கலை PG, NIT PG',
    city: 'Trichy, Chennai, Bengaluru, Mumbai',
    fees_band: 'GATE Stipend +₹12,400/mo OR Education Loan / Scholarships',
    cutoff_or_eligibility: 'UG Degree 60%+ with TANCET / GATE / CAT / CUET-PG Score',
    portal_url: 'https://tancet.annauniv.edu',
    swot: {
      s: ['2× salary jump; GATE M.Tech pays monthly AICTE ₹12,400 stipend', 'TANCET gives top TN Govt/Aided MBA/MCA seats at low fee'],
      w: ['Doing PG from an unranked local college adds zero extra placement value'],
      o: ['Ideal 2-year reset for graduates switching into Data, AI, Finance, or Management'],
      t: ['Wait-and-waste gap years without writing GATE/CAT/TANCET reduce momentum'],
    },
  },

  // ── ENGLISH BRIDGE & COMMUNICATION COURSES ──────────────────────────────────
  {
    id: 'eng_bridge_ielts',
    stage: 'english',
    category: 'english_bridge',
    region: 'india',
    board: 'Spoken English / Business Comm / IELTS / OET',
    name: 'English Fluency, Campus Interview & IELTS / OET Bridge Track',
    tamil_name: 'ஆங்கிலம் பேசும் பயிற்சி, நேர்காணல் & IELTS / OET பயிற்சி',
    city: 'Online + District Guidance Hubs (Bilingual Tamil -> English)',
    fees_band: 'Free inside AISOLOGY + Exam Fee Only for IELTS/OET',
    cutoff_or_eligibility: 'Class 10 / +2 / UG / PG Tamil or Regional Medium Learners',
    portal_url: 'https://learnenglish.britishcouncil.org',
    swot: {
      s: ['Turns Tamil-medium toppers into confident college presenters & visa-ready graduates', 'Eliminates stage fear & interview rejections despite high marks'],
      w: ['Needs daily 20-minute speaking practice with SIA Voice Tutor — passive watching fails'],
      o: ['Unlocks MNC IT jobs, Teaching careers, Healthcare Abroad & Foreign Scholarships'],
      t: ['Fraudulent spoken-English centres charging ₹40,000 guarantee false placements'],
    },
  },

  // ── ABROAD STUDY OPTIONS (GERMANY €0 TUITION, SINGAPORE, UK, CANADA) ──────────
  {
    id: 'abroad_germany_sg_uk',
    stage: 'abroad',
    category: 'study_abroad',
    region: 'abroad',
    board: 'UG / PG / MBBS · DAAD, NUS, UK Chevening, NMC Abroad',
    name: 'Germany (€0 Tuition Public Univ), Singapore (NUS/NTU), UK 1-Yr PG & Canada',
    tamil_name: 'ஜெர்மனி (இலவசக் கல்வி), சிங்கப்பூர், UK & கனடா வெளிநாட்டுப் படிப்பு',
    city: 'Germany (TU Munich/RWTH), Singapore, UK, Canada',
    fees_band: 'Germany Govt Univ: ₹0 Tuition (Living Cost Covered via Part-Time/DAAD)',
    cutoff_or_eligibility: '70%+ Academic Marks · IELTS 6.5 / APS Certificate (Germany)',
    portal_url: 'https://www.daad.in',
    swot: {
      s: ['Germany public universities charge ₹0 tuition even for international students', 'Global work visa (18–24 months) & world-class research labs'],
      w: ['Needs blocked living account / IELTS / German A2 prep 8–10 months ahead'],
      o: ['Best ROI for Mechanical, Automotive, AI, Biotech & Allied Healthcare graduates'],
      t: ['BEWARE: Fake abroad consultants selling unapproved private colleges or fake MBBS seats — ALWAYS verify NMC/DAAD directly!'],
    },
  },
];

const ADMITO_COURSE_SWOT_LIBRARY = [
  {
    id: 'crs_11_12_pcmb',
    stage: 'plus1_plus2',
    title: '11th & 12th Maths + Biology / CS Stream Selection',
    tamil_title: '11 & 12-ம் வகுப்பு பாடப்பிரிவு தேர்வு (Bio-Maths / Comp Science)',
    fees_or_duration: '2 Years Higher Secondary',
    exams: 'Board Exam, NEET, JEE, TNEA, CUET, NDA',
    swot: {
      s: ['Maths-Bio keeps ALL doors open: Medicine, Engineering, Agri, Research, IAS'],
      w: ['Heavy syllabus load; weak Class 10 Algebra/Organic Basics slow down Class 11'],
      o: ['Score 90%+ in NCERT basics + AISOLOGY 365×8 daily plan for top Govt seats'],
      t: ['Choosing Maths-Bio due to peer pressure without time management causes stress'],
    },
  },
  {
    id: 'crs_ug_mbbs_health',
    stage: 'ug',
    title: 'UG Medical, Dental, AYUSH & B.Sc Nursing / Allied Health',
    tamil_title: 'மருத்துவம் (MBBS/BDS), ஆயுஷ் & செவிலியர் (B.Sc Nursing)',
    fees_or_duration: '4–5.5 Years + Internship',
    exams: 'NEET UG / TN Medical Counseling',
    swot: {
      s: ['Stable lifelong respected profession; strong Govt hospital & global demand'],
      w: ['Long study duration; fierce competition for under-30k Govt MBBS seats'],
      o: ['7.5% TN Govt School Quota + Nursing/BPT global visa routes (UK/Germany/Gulf)'],
      t: ['Taking multiple drop years without structured mock error analysis burns time'],
    },
  },
  {
    id: 'crs_ug_engg_ai',
    stage: 'ug',
    title: 'UG Engineering (B.E/B.Tech: CSE, AI/Data, ECE, EEE, Mech, Civil)',
    tamil_title: 'பொறியியல் (B.E/B.Tech — AI, கணினி, மின்னணு, மெக்கானிக்கல்)',
    fees_or_duration: '4 Years · Govt/Tier-1 ROI',
    exams: 'TNEA Marks Cutoff, JEE Main, BITSAT',
    swot: {
      s: ['Fastest entry into high-paying tech, semiconductor, EV, & PSU jobs at age 21'],
      w: ['Relying only on college notes without coding/projects limits salary to ₹3 LPA'],
      o: ['Govt/Aided colleges (CEG/MIT/NIT/PSG) give ₹10–30 LPA ROI at low tuition'],
      t: ['Joining an unplaced local college for heavy fees instead of building projects'],
    },
  },
  {
    id: 'crs_ug_arts_law',
    stage: 'ug',
    title: 'UG Arts, Science, B.Com (CA/ACCA), B.Sc Agri & LLB Law',
    tamil_title: 'கலை, அறிவியல், B.Com, வேளாண்மை (Agri) & சட்டம் (Law)',
    fees_or_duration: '3–5 Years · Govt Exam Friendly',
    exams: 'TNGASA Merit, CUET, CLAT, TNDALU, ICAR/TNAU',
    swot: {
      s: ['Very affordable fees + spare hours to crack TNPSC, UPSC, Bank IBPS, or CA'],
      w: ['Pure theory graduates without Excel/Communication/Law skills face slower start'],
      o: ['TNAU Agriculture & 5-Yr Govt Law give direct Govt cadre & legal autonomy'],
      t: ['Underestimating skill certificates & spoken English until final semester'],
    },
  },
  {
    id: 'crs_pg_mba_mca_mtech',
    stage: 'pg',
    title: 'PG Admissions (MBA, MCA, M.E/M.Tech, M.Sc, PG Medical)',
    tamil_title: 'முதுகலை சேர்க்கை (MBA, MCA, M.E/M.Tech, M.Sc)',
    fees_or_duration: '2 Years · Career Accelerator',
    exams: 'CAT, GATE, TANCET, CUET-PG, NIMCET',
    swot: {
      s: ['Resets your college brand from Tier-3 UG to IIM / IIT / NIT / Anna Univ'],
      w: ['Needs focused Quant, Verbal & Core Subject prep alongside final-year UG'],
      o: ['GATE M.Tech pays ₹12,400/mo stipend; TANCET unlocks top TN PG seats cheaply'],
      t: ['Joining distance/unrecognized PG purely for a degree certificate wastes 2 yrs'],
    },
  },
  {
    id: 'crs_abroad_english',
    stage: 'abroad',
    title: 'English Fluency Bridge & Study Abroad (Germany, UK, Singapore, Canada)',
    tamil_title: 'ஆங்கிலத் திறன் & வெளிநாட்டு உயர்கல்வி (ஜெர்மனி, சிங்கப்பூர், UK)',
    fees_or_duration: '3 Months Prep + 1–4 Yr Global Degree',
    exams: 'IELTS / OET / TestAS / GRE / APS (Germany)',
    swot: {
      s: ['Germany offers ₹0 tuition Govt tech degrees; Singapore/UK offer scholarships'],
      w: ['Visa paperwork, language tests (IELTS/German) & living funds need early start'],
      o: ['Global R&D internships, post-study work permits & tax-free/high savings'],
      t: ['Verify every foreign medical/UG degree with NMC/DAAD/Ministry to avoid scams'],
    },
  },
];

const CURATED_COUNSELING_VIDEOS = [
  {
    id: 'vid_school_cbse_ib',
    target_phone: 'ALL',
    stage: 'school',
    title: 'Samacheer vs CBSE vs IB International School — Parent & Student SWOT Guide',
    tamil_title: 'சமச்சீர் vs CBSE vs IB சர்வதேசப் பள்ளி — எது சிறந்தது?',
    youtube_url: 'https://www.youtube.com/watch?v=9Q634rbsypE',
    youtube_id: '9Q634rbsypE',
    summary: 'Simple breakdown for parents choosing LKG–12 school boards based on cost & career goal.',
  },
  {
    id: 'vid_11_12_swot',
    target_phone: 'ALL',
    stage: 'plus1_plus2',
    title: 'After 10th / +1 / +2 Complete Stream SWOT & Entrance Roadmap',
    tamil_title: '10, +1, +2 மாணவர்களுக்கான SWOT பகுப்பாய்வு & கல்லூரி வழிகாட்டி',
    youtube_url: 'https://www.youtube.com/watch?v=2ePf9rue1Ao',
    youtube_id: '2ePf9rue1Ao',
    summary: 'How to match your strengths & marks with NEET, TNEA Engineering, Agri & Arts.',
  },
  {
    id: 'vid_ug_pg_abroad',
    target_phone: 'ALL',
    stage: 'pg',
    title: 'UG, PG, English Bridge & Zero-Tuition Abroad Study Guide',
    tamil_title: 'UG / PG, ஆங்கிலப் பயிற்சி & ஜெர்மனி/வெளிநாட்டு உயர்கல்வி வழிகாட்டி',
    youtube_url: 'https://www.youtube.com/watch?v=aircAruvnKk',
    youtube_id: 'aircAruvnKk',
    summary: 'TANCET, GATE ₹12,400 stipend, IELTS & Germany public university admission checklist.',
  },
];

function computeDeterministicStudentSwot(profile = {}, targetCourse = null, targetCollege = null) {
  const stage = String(profile.stage || 'plus1_plus2').toLowerCase();
  const marksNum = Number(String(profile.marks_pct || profile.entrance_score || '').replace(/[^0-9.]/g, '')) || 0;
  const eng = String(profile.english_level || 'basic_school').toLowerCase();
  const budget = String(profile.budget_band || 'govt_aided').toLowerCase();
  const isFirstGrad = Boolean(profile.first_graduate);
  const region = String(profile.preferred_region || 'tn').toLowerCase();

  const strengths = [];
  const weaknesses = [];
  const opportunities = [];
  const threats = [];

  if (marksNum >= 85) {
    strengths.push('High score momentum (>85%): strong chance for Govt Merit / Top NIRF seats.');
  } else if (marksNum > 0) {
    strengths.push(`Clear academic record (${marksNum}): focused mock improvement can lift rank quickly.`);
  } else {
    strengths.push('Early career planning puts you ahead of 80% students who decide last-minute.');
  }

  if (isFirstGrad) {
    strengths.push('Eligible for First-Graduate Fee Waiver + TN Tamil Pudhalvan / Pudhumai Penn ₹1,000/mo.');
  }
  if (eng === 'fluent_ielts') {
    strengths.push('Strong English readiness: ready for National Interviews, IELTS & Study Abroad.');
  }

  if (eng === 'beginner' || eng === 'basic_school') {
    weaknesses.push('English fluency gap: practice 20 mins daily in AISOLOGY SIA Spoken English before interviews.');
  }
  if (marksNum > 0 && marksNum < 70) {
    weaknesses.push('Score needs boost in core subjects — finish daily Wrong Answers Practice (TestO) for 30 days.');
  } else if (!profile.entrance_exam) {
    weaknesses.push('Entrance exam target not locked yet — finalize 1 primary exam + 1 safe backup exam.');
  }

  if (stage === 'school' || stage === 'school_lkg_10') {
    opportunities.push('Apply early for JNV / KVS Free Merit CBSE or TN RTE 25% Quota seats & Foundation olympiads.');
  } else if (stage === 'pg' || stage === 'pg_aspirant') {
    opportunities.push('Target GATE (₹12,400/mo stipend), TANCET Govt MBA/MCA, or Germany ₹0 Tuition MS.');
  } else {
    opportunities.push('Apply across TNEA/CUET/TNGASA/TN Medical Counseling simultaneously — keep both Merit & Aided backups.');
  }
  if (region === 'abroad') {
    opportunities.push('Germany Public Universities charge ₹0 tuition; UK/Singapore/Canada offer merit scholarships.');
  }

  if (budget === 'govt_free' || budget === 'govt_aided') {
    threats.push('Avoid unapproved private colleges demanding donations — always check NAAC / AICTE / NMC status first.');
  }
  threats.push('Beware of fake abroad agents & missing state counseling registration deadlines.');

  if (targetCourse?.swot) {
    if (targetCourse.swot.s?.[0]) strengths.push(`${targetCourse.title}: ${targetCourse.swot.s[0]}`);
    if (targetCourse.swot.o?.[0]) opportunities.push(`Course Scope: ${targetCourse.swot.o[0]}`);
  }
  if (targetCollege?.swot) {
    if (targetCollege.swot.s?.[0]) strengths.push(`${targetCollege.name}: ${targetCollege.swot.s[0]}`);
    if (targetCollege.swot.t?.[0]) threats.push(`College Check: ${targetCollege.swot.t[0]}`);
  }

  const nextActionsEn = [
    stage === 'pg' || stage === 'pg_aspirant'
      ? 'Lock PG exam target (GATE / TANCET / CAT) and build 30-day TestO daily practice.'
      : 'Submit final marks + budget cleanly so AdmitO ranks top 5 zero-risk Govt/Aided seats.',
    eng === 'beginner' || eng === 'basic_school'
      ? 'Turn on 15-min daily SIA Bilingual English Helper to boost college & visa confidence.'
      : 'Compare minimum 3 colleges (1 Dream, 1 Safe Merit, 1 Financial Aid) before counseling lock.',
    'Watch your personalized Counseling YouTube Guide & verify official TN / National portal dates.',
  ];

  const tamilSummary = `உங்கள் SWOT சுருக்கம்: பலம் — ${strengths[0]} | சரி செய்ய வேண்டியது — ${weaknesses[0] || 'தினசரி தேர்வு பயிற்சி'} | வாய்ப்பு — ${opportunities[0]}`;

  return {
    generated_at: new Date().toISOString(),
    source: 'admito_swot_engine',
    strengths,
    weaknesses,
    opportunities,
    threats,
    next_actions: nextActionsEn,
    tamil_summary: tamilSummary,
  };
}

async function getAdmitoHub(rawPhone = '', stageFilter = '') {
  await ensureAdmitoTables();
  const clean10 = normalizePhone(rawPhone || '').clean10;
  let savedProfile = null;
  let customVideos = [];

  if (clean10) {
    const [profRes, stuRes, vidRes] = await Promise.all([
      pool.query(`SELECT * FROM public.edu_admission_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(`SELECT full_name, exam_goal, school_board, unlocked_day FROM public.tuto_student_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] })),
      pool.query(
        `SELECT * FROM public.edu_admission_videos WHERE target_phone = $1 OR target_phone = 'ALL' ORDER BY (CASE WHEN target_phone = $1 THEN 0 ELSE 1 END), created_at DESC LIMIT 12`,
        [clean10]
      ).catch(() => ({ rows: [] })),
    ]);
    savedProfile = profRes.rows[0] || (stuRes.rows[0]
      ? {
          user_phone: clean10,
          student_name: stuRes.rows[0].full_name || '',
          board: stuRes.rows[0].school_board || 'TNSB',
          target_goal: stuRes.rows[0].exam_goal || '',
        }
      : null);
    customVideos = vidRes.rows || [];
  }

  const stageNorm = String(stageFilter || savedProfile?.stage || '').trim().toLowerCase();
  const institutions = stageNorm && stageNorm !== 'all'
    ? ADMITO_INSTITUTION_CATALOG.filter((c) => c.stage === stageNorm || (stageNorm.includes('plus') && (c.stage === 'ug' || c.stage === 'school')))
    : ADMITO_INSTITUTION_CATALOG;

  const personalSwot = savedProfile?.swot_json && Object.keys(savedProfile.swot_json).length > 0
    ? savedProfile.swot_json
    : computeDeterministicStudentSwot(savedProfile || {});

  const personalVideoUrl = savedProfile?.counselor_video_url || '';
  const allVideos = [
    ...(personalVideoUrl
      ? [{
          id: 'personal_counselor_video',
          target_phone: clean10,
          stage: savedProfile?.stage || 'all',
          is_personal: true,
          title: savedProfile?.counselor_video_title || 'Your Personal Admission Counseling Video',
          tamil_title: 'உங்களுக்கான தனிப்பட்ட ஆலோசனை வீடியோ',
          youtube_url: personalVideoUrl,
          youtube_id: extractYoutubeId(personalVideoUrl),
          summary: savedProfile?.counselor_notes || 'Recorded counseling session attached by AISOLOGY Counselor.',
        }]
      : []),
    ...(savedProfile?.student_intro_video_url
      ? [{
          id: 'student_intro_video',
          target_phone: clean10,
          stage: savedProfile?.stage || 'all',
          is_student_recording: true,
          title: 'Your Recorded Student Intro / Goal Video',
          tamil_title: 'மாணவர் பதிவு செய்த அறிமுக வீடியோ',
          youtube_url: savedProfile.student_intro_video_url,
          youtube_id: extractYoutubeId(savedProfile.student_intro_video_url),
          summary: 'Student self-recorded video uploaded on YouTube & linked to AdmitO profile.',
        }]
      : []),
    ...customVideos.map((v) => ({ ...v, youtube_id: v.youtube_id || extractYoutubeId(v.youtube_url) })),
    ...CURATED_COUNSELING_VIDEOS,
  ];

  return {
    module: {
      name: 'AdmitO',
      title: 'AdmitO — School, College, SWOT & Abroad Guide',
      tamil_title: 'AdmitO சேர்க்கை, SWOT & வெளிநாட்டுப் படிப்பு வழிகாட்டி',
      tagline: 'Right School (CBSE/IB), Right College (UG/PG), Full SWOT & Personal Counseling Video',
    },
    profile: savedProfile,
    swot: personalSwot,
    institutions,
    all_institutions: ADMITO_INSTITUTION_CATALOG,
    courses_swot: ADMITO_COURSE_SWOT_LIBRARY,
    videos: allVideos,
  };
}

async function saveAdmitoProfile(payload = {}) {
  await ensureAdmitoTables();
  const clean10 = normalizePhone(payload.phone || payload.user_phone || '').clean10;
  if (!clean10 || clean10.length !== 10) {
    throw new Error('Valid 10-digit mobile number is required to save admission dossier');
  }

  const targetCourse = ADMITO_COURSE_SWOT_LIBRARY.find((c) => c.id === payload.target_course_id) || null;
  const targetCollege = ADMITO_INSTITUTION_CATALOG.find((c) => c.id === payload.target_college_id) || null;
  const swotJson = computeDeterministicStudentSwot(payload, targetCourse, targetCollege);

  const upsert = await pool.query(
    `INSERT INTO public.edu_admission_profiles (
       user_phone, student_name, stage, current_class, board, subject_stream, marks_pct,
       entrance_exam, entrance_score, english_level, preferred_region, target_course_id,
       target_goal, budget_band, family_income_band, community, first_graduate, district,
       career_dream, student_intro_video_url, swot_json, updated_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,NOW()
     )
     ON CONFLICT (user_phone) DO UPDATE SET
       student_name = COALESCE(NULLIF(EXCLUDED.student_name,''), public.edu_admission_profiles.student_name),
       stage = EXCLUDED.stage,
       current_class = EXCLUDED.current_class,
       board = EXCLUDED.board,
       subject_stream = EXCLUDED.subject_stream,
       marks_pct = EXCLUDED.marks_pct,
       entrance_exam = EXCLUDED.entrance_exam,
       entrance_score = EXCLUDED.entrance_score,
       english_level = EXCLUDED.english_level,
       preferred_region = EXCLUDED.preferred_region,
       target_course_id = EXCLUDED.target_course_id,
       target_goal = EXCLUDED.target_goal,
       budget_band = EXCLUDED.budget_band,
       family_income_band = EXCLUDED.family_income_band,
       community = EXCLUDED.community,
       first_graduate = EXCLUDED.first_graduate,
       district = EXCLUDED.district,
       career_dream = EXCLUDED.career_dream,
       student_intro_video_url = COALESCE(NULLIF(EXCLUDED.student_intro_video_url,''), public.edu_admission_profiles.student_intro_video_url),
       swot_json = EXCLUDED.swot_json,
       updated_at = NOW()
     RETURNING *`,
    [
      clean10,
      String(payload.student_name || '').trim(),
      String(payload.stage || 'plus1_plus2').trim(),
      String(payload.current_class || '').trim(),
      String(payload.board || 'TNSB').trim(),
      String(payload.subject_stream || '').trim(),
      String(payload.marks_pct || '').trim(),
      String(payload.entrance_exam || '').trim(),
      String(payload.entrance_score || '').trim(),
      String(payload.english_level || 'basic_school').trim(),
      String(payload.preferred_region || 'tn').trim(),
      String(payload.target_course_id || '').trim(),
      String(payload.target_goal || '').trim(),
      String(payload.budget_band || 'govt_aided').trim(),
      String(payload.family_income_band || 'under_2_5l').trim(),
      String(payload.community || 'BC').trim(),
      Boolean(payload.first_graduate),
      String(payload.district || '').trim(),
      String(payload.career_dream || '').trim(),
      String(payload.student_intro_video_url || '').trim(),
      JSON.stringify(swotJson),
    ]
  );

  return {
    success: true,
    profile: upsert.rows[0] || { ...payload, user_phone: clean10, swot_json: swotJson },
    swot: swotJson,
  };
}

async function runAdmitoSwotAnalysis({ phone = '', targetCourseId = '', targetCollegeId = '', profile = {}, useAi = false } = {}) {
  await ensureAdmitoTables();
  let mergedProfile = { ...profile };
  const clean10 = normalizePhone(phone || '').clean10;
  if (clean10) {
    const res = await pool.query(`SELECT * FROM public.edu_admission_profiles WHERE user_phone = $1 LIMIT 1`, [clean10]).catch(() => ({ rows: [] }));
    if (res.rows[0]) mergedProfile = { ...res.rows[0], ...mergedProfile };
  }

  const course = ADMITO_COURSE_SWOT_LIBRARY.find((c) => c.id === targetCourseId) || null;
  const college = ADMITO_INSTITUTION_CATALOG.find((c) => c.id === targetCollegeId) || null;
  const baseSwot = computeDeterministicStudentSwot(mergedProfile, course, college);

  if (useAi) {
    try {
      const { callAi } = require('./aiRouter');
      const aiPrompt =
        `Provide a concise bilingual (simple English + Tamil one-liner) SWOT for a student: ` +
        `Stage=${mergedProfile.stage || '12th'}, Board=${mergedProfile.board || 'TNSB'}, Marks=${mergedProfile.marks_pct || 'N/A'}, ` +
        `English=${mergedProfile.english_level || 'basic'}, Goal=${course?.title || mergedProfile.target_goal || 'UG/PG'}, ` +
        `College=${college?.name || 'Top Merit'}. Keep words very simple for parents & rural students.`;
      const aiOut = await callAi({ prompt: aiPrompt, role: 'student', userPhone: clean10, maxTokens: 320 });
      if (aiOut?.text) {
        baseSwot.ai_counselor_note = String(aiOut.text).trim();
        baseSwot.source = 'admito_ai_hybrid';
      }
    } catch (_) {}
  }

  if (clean10) {
    await pool.query(
      `UPDATE public.edu_admission_profiles SET swot_json = $2::jsonb, updated_at = NOW() WHERE user_phone = $1`,
      [clean10, JSON.stringify(baseSwot)]
    ).catch(() => {});
  }

  return { success: true, swot: baseSwot, course, college };
}

async function attachAdmitoVideoLink({
  actorPhone = 'admin',
  targetPhone = 'ALL',
  stage = 'all',
  title = 'Personal Admission Counseling Video',
  tamilTitle = '',
  youtubeUrl = '',
  counselorNotes = '',
} = {}) {
  await ensureAdmitoTables();
  const cleanUrl = String(youtubeUrl || '').trim();
  const ytId = extractYoutubeId(cleanUrl);
  if (!cleanUrl || !ytId) {
    throw new Error('Please enter a valid YouTube video URL (youtube.com/watch?v=... or youtu.be/...)');
  }

  const cleanTarget = String(targetPhone || 'ALL').trim().toUpperCase() === 'ALL'
    ? 'ALL'
    : normalizePhone(targetPhone).clean10;
  if (!cleanTarget) throw new Error('Invalid target phone or ALL scope');

  if (cleanTarget !== 'ALL') {
    await pool.query(
      `INSERT INTO public.edu_admission_profiles (user_phone, counselor_video_url, counselor_video_title, counselor_notes, counselor_phone, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_phone) DO UPDATE SET
         counselor_video_url = EXCLUDED.counselor_video_url,
         counselor_video_title = EXCLUDED.counselor_video_title,
         counselor_notes = COALESCE(NULLIF(EXCLUDED.counselor_notes,''), public.edu_admission_profiles.counselor_notes),
         counselor_phone = EXCLUDED.counselor_phone,
         updated_at = NOW()`,
      [cleanTarget, cleanUrl, String(title || 'Personal Counseling Video').trim(), String(counselorNotes || '').trim(), normalizePhone(actorPhone).clean10 || 'admin']
    );
  }

  const ins = await pool.query(
    `INSERT INTO public.edu_admission_videos (target_phone, stage, title, tamil_title, youtube_url, youtube_id, summary, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [cleanTarget, String(stage || 'all').trim(), String(title).trim(), String(tamilTitle || '').trim(), cleanUrl, ytId, String(counselorNotes || '').trim(), normalizePhone(actorPhone).clean10 || 'admin']
  );

  return { success: true, video: ins.rows[0] || { target_phone: cleanTarget, youtube_url: cleanUrl, youtube_id: ytId, title } };
}

async function listAdmitoStudentDossiers({ search = '', stage = 'all', limit = 50 } = {}) {
  await ensureAdmitoTables();
  const res = await pool.query(
    `SELECT * FROM public.edu_admission_profiles ORDER BY updated_at DESC LIMIT $1`,
    [Math.min(200, Math.max(5, Number(limit) || 50))]
  ).catch(() => ({ rows: [] }));

  let list = res.rows || [];
  const q = String(search || '').trim().toLowerCase();
  const st = String(stage || 'all').trim().toLowerCase();
  if (st && st !== 'all') list = list.filter((r) => String(r.stage || '').toLowerCase() === st);
  if (q) {
    list = list.filter((r) =>
      `${r.user_phone} ${r.student_name} ${r.district} ${r.target_goal} ${r.board}`.toLowerCase().includes(q)
    );
  }
  return { count: list.length, students: list };
}

async function evaluateAdmitoCutoff({ stream = 'tnea', score = 0, community = 'BC' } = {}) {
  if (typeof evaluateMarksCutoff === 'function') {
    return evaluateMarksCutoff({ stream, score, community });
  }
  return { exam: String(stream).toUpperCase(), score, community, band_recommendation: 'Saved for counselor review.' };
}

module.exports = {
  ensureAdmitoTables,
  extractYoutubeId,
  ADMITO_INSTITUTION_CATALOG,
  ADMITO_COURSE_SWOT_LIBRARY,
  CURATED_COUNSELING_VIDEOS,
  computeDeterministicStudentSwot,
  getAdmitoHub,
  saveAdmitoProfile,
  runAdmitoSwotAnalysis,
  attachAdmitoVideoLink,
  listAdmitoStudentDossiers,
  evaluateAdmitoCutoff,
};
