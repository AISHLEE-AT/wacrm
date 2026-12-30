const { pool } = require('../db');
const { normalizePhone, resolvePincode } = require('./geo');
const { getFamilyHub } = require('./familyService');
const { resolveAuthorityAndReps, getKb, getStartupSchemes, getStudentScholarships } = require('./makkalSiaEngines');
const { askAiCascade, logSiaQuery, GEMINI_KEY_ACCESS_URL } = require('./aiRouter');
const { synthesizeVoiceover } = require('./ttsService');

/**
 * Canonical Tamil Nadu Family Real-World Problems -> Accepted Input Modalities -> Expected Output & App/DB Actions.
 * Shared across WhatsApp Bot (+91 63810 29380), Web OS (crm.aisology.win), React Native & Flutter APKs.
 */
const TN_REAL_WORLD_SCENARIOS = [
  // ─── HUB 1: FAMILY & CIVIC LIFE ───────────────────────────────────────────
  {
    id: 'patta_chitta',
    hub: 'family',
    title_en: 'Patta / Chitta Transfer & Tout Fee Protection',
    title_ta: 'பட்டா / சிட்டா பெயர் மாற்றம் & இடைத்தரகர் தடுப்பு',
    problem_en: 'Delays, subdivision confusion, or agents demanding ₹3,000–₹15,000 for online Patta transfer after buying property or inheritance.',
    problem_ta: 'நிலம் வாங்கிய பிறகு பட்டா மாற்றம் தாமதம் அல்லது ₹3,000–₹15,000 கூடுதல் கட்டணம் கேட்கப்படும் பிரச்சனை.',
    input_types: ['text', 'photo', 'pdf', 'pincode'],
    sample_inputs: {
      text_en: 'Patta name transfer fee & documents for 606703',
      text_ta: 'பட்டா பெயர் மாற்றம் கட்டணம் மற்றும் ஆவணங்கள்',
      whatsapp_cmd: 'patta',
      photo_hint: 'Old Patta / Sale Deed first page / Reject SMS screenshot',
    },
    expected_output: {
      summary_en: 'Exact RSO 31 fee lock (₹0 non-subdivision / ₹60 subdivision), mandatory doc checklist, TamilNilam/e-Sevai steps, plus 1-tap Collector Grievance Petition if pending >30 days.',
      summary_ta: 'உட்பிரிவு இல்லை எனில் ₹0 / உட்பிரிவு எனில் ₹60 மட்டுமே. தேவை: பத்திர நகல், 13–30 ஆண்டு EC, ஆதார் + 30 நாள் தாமதத்திற்கு ஆட்சியர் மனு.',
      fee_lock: '₹0 (No Sub-Division) | ₹60 (Sub-Division)',
      docs_required: ['Registered Sale Deed / Legal Heir Cert', '13-30 Yr Encumbrance Certificate (EC)', 'Aadhaar & Old Patta / Chitta Copy'],
      official_portals: ['https://tamilnilam.tn.gov.in', 'https://tnesevai.tn.gov.in', 'https://tnreginet.gov.in'],
      db_actions: ['POST /api/petitions/submit (Collector Grievance)', 'POST /api/family/vault (Save Survey Ref)'],
      helpline: 'TNeGA Helpline 1800-425-6000 / CM Cell 1100',
    },
    keywords: ['patta', 'chitta', 'பட்டா', 'சிட்டா', 'fmb', 'subdivision', 'sub division', 'உட்பிரிவு', 'land transfer', 'நிலம்', 'v.a.o', 'vao', 'tahsildar', 'தாசில்தார்'],
  },
  {
    id: 'ration_smart_card',
    hub: 'family',
    title_en: 'TNPDS Smart Ration Card Update & Split',
    title_ta: 'ஸ்மார்ட் குடும்ப அட்டை (பெயர் சேர்ப்பு / முகவரி மாற்றம்)',
    problem_en: 'Adding a newborn child, deleting/splitting member after marriage, address shift, or missing PDS commodities.',
    problem_ta: 'குழந்தை பெயர் சேர்ப்பு, புதிய குடும்ப அட்டை பிரித்தல், முகவரி மாற்றம் அல்லது ரேஷன் பொருட்கள் கிடைக்காத நிலை.',
    input_types: ['text', 'photo', 'voice', 'pincode'],
    sample_inputs: {
      text_en: 'Add newborn baby name in Smart Ration Card',
      text_ta: 'ஸ்மார்ட் ரேஷன் கார்டில் குழந்தை பெயர் சேர்ப்பது எப்படி?',
      whatsapp_cmd: 'ration',
      photo_hint: 'Smart Ration Card front/back or Birth Certificate photo',
    },
    expected_output: {
      summary_en: 'TNPDS online ₹0 amendment workflow, exact upload docs, Smart Card reprint fee (₹20 at e-Sevai), and Taluk Supply Officer escalation text.',
      summary_ta: 'tnpds.gov.in மூலம் பெயர் சேர்க்க/நீக்க ₹0 கட்டணம். புதிய ஸ்மார்ட் கார்டு ₹20. தாமதத்திற்கு வட்ட வழங்கல் அலுவலர் புகார்.',
      fee_lock: '₹0 Online Edit | ₹20 Smart Card Print',
      docs_required: ['Existing Smart Ration Card / Family Head OTP', 'Birth Certificate (child) or Marriage Certificate', 'Aadhaar Card & EB/Gas Bill for Address Shift'],
      official_portals: ['https://tnpds.gov.in'],
      db_actions: ['POST /api/family/vault (Save Ration Card Ref)', 'POST /api/petitions/submit (Collector / TSO)'],
      helpline: 'TNPDS Toll-Free 1967 / 1800-425-5901',
    },
    keywords: ['ration', 'tnpds', 'smart card', 'ரேஷன்', 'குடும்ப அட்டை', 'பொருட்கள்', 'அரிசி', 'rice card'],
  },
  {
    id: 'eb_tangedco_civic',
    hub: 'family',
    title_en: 'TANGEDCO EB Bill Spike, Power Outage & Civic Works',
    title_ta: 'மின் கட்டண உயர்வு (TANGEDCO), மின் தடை & குடிநீர் / சாலை புகார்',
    problem_en: 'Sudden high bi-monthly EB bill, wrong meter reading, phase cut, street light off, or ward drinking water shortage.',
    problem_ta: 'அதிக EB மின் கட்டணம், மீட்டர் பழுது, மின்சார தடை, தெருவிளக்கு அல்லது குடிநீர் பிரச்சனை.',
    input_types: ['text', 'photo', 'voice', 'pincode'],
    sample_inputs: {
      text_en: 'Why is my TN EB bill high & complaint to Collector / MLA?',
      text_ta: 'எங்கள் தெருவில் 4 நாளாக குடிநீர் / மின்சாரம் இல்லை — புகார் மனு',
      whatsapp_cmd: 'PETITION Ward drinking water & EB voltage issue',
      photo_hint: 'EB bill slip / Electricity Meter / Broken street pipe photo',
    },
    expected_output: {
      summary_en: 'Free 100-unit TN tariff slab audit from EB bill photo, instant TANGEDCO 1912 & Whatsapp complaint number, plus Pincode-matched Sitting MLA + Collector Petition.',
      summary_ta: 'இலவச 100 யூனிட் EB கட்டண கணக்கீடு, TANGEDCO 1912 புகார் எண் + உங்கள் தொகுதி MLA & ஆட்சியர் மனு உடனடி வரைவு.',
      fee_lock: '₹0 Complaint & Audit | ₹10 RTI for Road/Water Tender',
      docs_required: ['EB Consumer Service Number', 'Photo of EB Meter / Ward Issue (Optional)'],
      official_portals: ['https://www.tangedco.org', 'https://cmhelpline.tnega.org'],
      db_actions: ['POST /api/petitions/submit (tier: tangedco / mla / collector)', 'POST /api/generate-rti-petition'],
      helpline: 'TANGEDCO 1912 / 94987-94987 • CM Helpline 1100',
    },
    keywords: ['eb', 'tangedco', 'electricity', 'power', 'current', 'meter', 'min', 'மின்', 'கரண்ட்', 'மின்சாரம்', 'water', 'drinking water', 'குடிநீர்', 'road', 'சாலை', 'drainage', 'street light', 'தெருவிளக்கு', '1912'],
  },
  {
    id: 'pension_magalir',
    hub: 'family',
    title_en: 'Kalaignar Magalir Urimai (₹1,000), OAP & CMCHIS Insurance',
    title_ta: 'மகளிர் உரிமை ₹1,000, முதியோர் ஓய்வூதியம் & மருத்துவ காப்பீடு',
    problem_en: 'Checking eligibility or filing appeal when Kalaignar Magalir Urimai (₹1,000/mo), Old Age/Widow/Disability Pension, or CMCHIS ₹5L card is rejected.',
    problem_ta: 'கலைஞர் மகளிர் உரிமைத் தொகை ₹1,000, முதியோர்/விதவை/மாற்றுத்திறனாளி ஓய்வூதியம் மற்றும் CMCHIS ₹5 லட்சம் காப்பீடு.',
    input_types: ['text', 'photo', 'voice', 'pdf'],
    sample_inputs: {
      text_en: 'Magalir Urimai ₹1000 appeal & Old Age Pension rules',
      text_ta: 'கலைஞர் மகளிர் உரிமை ₹1000 & முதியோர் ஓய்வூதிய தகுதி',
      whatsapp_cmd: 'pension',
      photo_hint: 'Rejection SMS / Ration Card / Medical Certificate',
    },
    expected_output: {
      summary_en: 'Eligibility limits (income/vehicle/land rules), zero-fee RDO Appeal process within 30 days, VAO/Tahsildar pension documents, and CMCHIS ₹5L hospital cashless desk.',
      summary_ta: 'தகுதி விதிகள் (வருமானம்/வாகனம்/நில அளவு), RDO மேல்முறையீடு ₹0, CMCHIS ₹5 லட்சம் மருத்துவ அட்டை e-Sevai விவரம்.',
      fee_lock: '₹0 Official Welfare Filing & RDO Appeal',
      docs_required: ['Smart Ration Card & Aadhaar (Bank seeded)', 'Income / Age Proof (OAP 60+ yrs)', 'UDID Card (Differently-Abled ₹1,500/mo)'],
      official_portals: ['https://kmut.tn.gov.in', 'https://www.cmchistn.com', 'https://tnesevai.tn.gov.in'],
      db_actions: ['POST /api/petitions/submit (tier: rdo_appeal / collector)'],
      helpline: 'CMCHIS 1800-425-3993 • CM Helpline 1100',
    },
    keywords: ['magalir', 'urimai', 'kmut', '1000', 'pension', 'oap', 'widow', 'cmchis', 'insurance', 'மகளிர்', 'உரிமை', 'ஓய்வூதியம்', 'முதியோர்', 'விதவை', 'காப்பீடு'],
  },
  {
    id: 'deed_notice_fraud',
    hub: 'family',
    title_en: 'Sale Deed, Rental Agreement & Govt Notice AI Auditor',
    title_ta: 'கிரையப் பத்திரம், வாடகை ஒப்பந்தம் & அரசு நோட்டீஸ் AI சரிபார்ப்பு',
    problem_en: 'Complex Tamil legal jargon in land sale deeds, rental advances, court/revenue notices, or medical bills where families risk signing unfair terms.',
    problem_ta: 'பத்திரம், வாடகை ஒப்பந்தம் அல்லது அரசு நோட்டீஸில் உள்ள கடினமான சட்ட வார்த்தைகள் மற்றும் மோசடிகளைக் கண்டறிதல்.',
    input_types: ['photo', 'pdf', 'text'],
    sample_inputs: {
      text_en: 'Audit my rental agreement & check Patta/EC safety rules',
      text_ta: 'வாடகை ஒப்பந்தம் / கிரையப் பத்திரத்தை தமிழ் எளிய விளக்கமாக சரிபார்',
      whatsapp_cmd: 'Audit Patta sale agreement before buying plot',
      photo_hint: 'Upload photo or PDF of Sale Deed, EC, Legal Notice, or Hospital Bill',
    },
    expected_output: {
      summary_en: 'Plain Tamil + English breakdown of clauses, unfair deposit/penalty red flags, EC 13-30 yr verification checklist on tnreginet, and encrypted Family Vault save.',
      summary_ta: 'எளிய தமிழ் + ஆங்கில விளக்கம், அபாய நிபந்தனை எச்சரிக்கை, tnreginet வில்லங்க சரிபார்ப்பு & குடும்ப பெட்டக சேமிப்பு.',
      fee_lock: 'EC Search ₹0 online view | Free Vault Save',
      docs_required: ['Photo or PDF of Deed / Notice / Agreement'],
      official_portals: ['https://tnreginet.gov.in'],
      db_actions: ['POST /api/audit-document', 'POST /api/family/vault'],
      helpline: 'TN Registration Helpline 1800-102-5174 • NALSA Legal Aid 15100',
    },
    keywords: ['deed', 'agreement', 'encumbrance', 'ec', 'sale deed', 'rental', 'notice', 'legal', 'audit', 'பத்திரம்', 'வாடகை', 'வில்லங்கம்', 'நோட்டீஸ்', 'ஒப்பந்தம்'],
  },
  {
    id: 'local_ride_emergency',
    hub: 'family',
    title_en: 'Zero-Surge Village RideO & Emergency SOS Helplines',
    title_ta: '0% கூடுதல் கட்டண ஆட்டோ/கார் (RideO) & அவசர SOS எண்கள்',
    problem_en: 'Hospital night emergency transport, school drop auto, or urgent help for women/children/ambulance in semi-urban & village pincodes.',
    problem_ta: 'மருத்துவமனை அவசர பயணம், ஆட்டோ/கார் முன்பதிவு அல்லது பெண்கள்/குழந்தைகள்/ஆம்புலன்ஸ் அவசர உதவி.',
    input_types: ['text', 'pincode', 'voice'],
    sample_inputs: {
      text_en: 'Drivers near me & TN emergency helpline numbers',
      text_ta: 'என் பின்கோடில் உள்ள ஆட்டோ / கார் ஓட்டுநர்கள் & SOS எண்கள்',
      whatsapp_cmd: 'auto',
    },
    expected_output: {
      summary_en: 'Verified Pincode Drivers list with direct Cell/WA numbers (0% surge) + instant TN SOS grid: Police 100, Ambulance 108, Emergency 112, Women 181, Child 1098.',
      summary_ta: 'பின்கோட் ஓட்டுநர் தொலைபேசி எண்கள் (0% கமிஷன்) + காவல்துறை 100, ஆம்புலன்ஸ் 108, பெண்கள் 181, குழந்தைகள் 1098.',
      fee_lock: '₹0 Booking / Platform Surge',
      docs_required: ['6-Digit Pincode or GPS Location Pin'],
      official_portals: ['https://crm.aisology.win/'],
      db_actions: ['GET /api/family/hub (local_services.drivers)'],
      helpline: 'Emergency 112 • Ambulance 108 • Police 100 • Women 181 • Child 1098',
    },
    keywords: ['sos', 'emergency', 'ambulance', 'police', '108', '100', '112', '181', '1098', 'auto', 'cab', 'taxi', 'ride', 'rideo', 'driver', 'ஆட்டோ', 'கார்', 'அவசரம்', 'ஆம்புலன்ஸ்'],
  },

  // ─── HUB 2: STUDENT & YOUTH ARENA ─────────────────────────────────────────
  {
    id: 'homework_photo_tutor',
    hub: 'student',
    title_en: 'Samacheer / CBSE Photo & Voice Homework Doubt Solver',
    title_ta: 'புகைப்படம் / PDF மூலம் கணிதம், அறிவியல் பாட சந்தேகம் தீர்வு',
    problem_en: 'Students stuck on Class 6–12 Maths equations, Physics numericals, Organic Chemistry reactions, or English/Tamil essays without affordable private tuition.',
    problem_ta: '6 முதல் 12-ஆம் வகுப்பு கணிதம், இயற்பியல், வேதியியல் கணக்குகள் & கேள்விகளுக்கு எளிய தமிழ்/ஆங்கில தீர்வு.',
    input_types: ['photo', 'pdf', 'text', 'voice'],
    sample_inputs: {
      text_en: 'Solve quadratic equation 2x^2 - 5x + 2 = 0 step by step',
      text_ta: '10-ஆம் வகுப்பு இருபடிச் சமன்பாடு கணக்கை படிப்படியாக தீர்க்கவும்',
      whatsapp_cmd: 'Send Photo of textbook sum directly on WhatsApp',
      photo_hint: 'Camera snap of handwritten sum / textbook question / question paper PDF',
    },
    expected_output: {
      summary_en: 'Transcribed question -> Given data -> Formula -> Step-by-step working -> Highlighted Final Answer -> 1 Exam Shortcut + Voiceover option.',
      summary_ta: 'கொடுக்கப்பட்ட விவரம் -> சூத்திரம் -> படிப்படியான தீர்வு -> இறுதி விடை -> தேர்வு சுருக்கு வழி & தமிழ் குரல் விளக்கம்.',
      fee_lock: '₹0 Free AI Tutor (Meta Vision + Gemini Voice/PDF)',
      docs_required: ['Question Photo, Typed Problem, or Question Paper PDF'],
      official_portals: ['https://cdn.aisology.win/testo/', 'https://tnschools.gov.in'],
      db_actions: ['POST /api/education/learn', 'POST /api/ai (logged in sia_query_logs)'],
      helpline: 'TN School Education Helpline 14417',
    },
    keywords: ['math', 'maths', 'equation', 'physics', 'chemistry', 'biology', 'science', 'homework', 'solve', 'samacheer', '10th', '12th', 'sslc', 'hsc', 'கணக்கு', 'சமன்பாடு', 'அறிவியல்', 'பாடம்', 'டியூஷன்'],
  },
  {
    id: 'neet_tnpsc_quiz',
    hub: 'student',
    title_en: 'NEET, JEE & TNPSC Group 2 / 4 Practice & TestO 30k+ Bank',
    title_ta: 'NEET, JEE & TNPSC Group 2 / 4 தினசரி பயிற்சி & TestO தேர்வு',
    problem_en: 'Rural/semi-urban students needing daily bilingual MCQ drills, previous-year explanations, and free online mock tests for competitive exams.',
    problem_ta: 'கிராமப்புற மாணவர்களுக்கு தினசரி TNPSC & NEET மாதிரி வினா-விடை மற்றும் இலவச ஆன்லைன் தேர்வுகள்.',
    input_types: ['text', 'voice'],
    sample_inputs: {
      text_en: 'QUIZ TNPSC Group 4 History / NEET Biology preparation plan',
      text_ta: 'TNPSC Group 4 மற்றும் NEET 2026 தினசரி மாதிரி கேள்வி',
      whatsapp_cmd: 'QUIZ',
    },
    expected_output: {
      summary_en: 'Instant 4-option MCQ from AISOLOGY 30,145+ Question Bank with interactive A/B/C/D evaluation, bilingual explanation, streak score, and TestO portal link.',
      summary_ta: '30,145+ வினா வங்கியிலிருந்து உடனடி A/B/C/D கேள்வி, தமிழ் விளக்கம் & TestO ஆன்லைன் தேர்வு இணைப்பு.',
      fee_lock: '₹0 Free 30,145+ QBank Mock Exams',
      docs_required: ['Student Class/Target Exam (MY CLASS 12th NEET or MY EXAM TNPSC G4)'],
      official_portals: ['https://cdn.aisology.win/testo/', 'https://www.tnpsc.gov.in'],
      db_actions: ['GET /api/family/quiz (question_bank DB)', 'UPDATE profiles.academic_class'],
      helpline: 'TNPSC Helpline 1800-419-0958',
    },
    keywords: ['quiz', 'testo', 'neet', 'jee', 'tnpsc', 'vao', 'exam', 'group 4', 'group 2', 'mock test', 'தேர்வு', 'வினாடி வினா', 'நெட்'],
  },
  {
    id: 'tn_scholarships_quota',
    hub: 'student',
    title_en: 'Pudhumai Penn, Tamil Pudhalvan, First Graduate & 7.5% Quota',
    title_ta: 'புதுமைப் பெண் ₹1,000, தமிழ்ப் புதல்வன் ₹1,000, முதல் பட்டதாரி & 7.5% ஒதுக்கீடு',
    problem_en: 'Families missing ₹1,000/month college stipends, 100% First Graduate tuition waivers, TNEA/Medical counseling deadlines, or 7.5% Govt school seats.',
    problem_ta: 'கல்லூரி உதவித்தொகை ₹1,000, முதல் பட்டதாரி கட்டண விலக்கு மற்றும் 7.5% அரசுப் பள்ளி இட ஒதுக்கீடு விவரங்கள் தெரியாமல் தவறவிடுதல்.',
    input_types: ['text', 'photo', 'voice', 'pdf'],
    sample_inputs: {
      text_en: 'Check eligibility for Pudhumai Penn, Tamil Pudhalvan & First Graduate',
      text_ta: 'புதுமைப் பெண், தமிழ்ப் புதல்வன் ₹1,000 & முதல் பட்டதாரி சான்றிதழ்',
      whatsapp_cmd: 'scholarship',
      photo_hint: '12th Marksheet / Transfer Certificate (TC) / Income Certificate',
    },
    expected_output: {
      summary_en: 'Complete match across Pudhumai Penn (₹1,000/mo), Tamil Pudhalvan (₹1,000/mo), First Graduate Waiver (₹60 e-Sevai), 7.5% Govt Quota & Naan Mudhalvan.',
      summary_ta: 'UMIS ₹1,000 உதவித்தொகை, முதல் பட்டதாரி சான்றிதழ் (₹60), 7.5% முழு கல்வி+விடுதி இலவச இட ஒதுக்கீடு & நான் முதல்வன்.',
      fee_lock: '₹0 UMIS Scholarships | ₹60 First Graduate Certificate (e-Sevai)',
      docs_required: ['10th & 12th Marksheet', 'School Bonafide / EMIS ID (Class 6–12 Govt School)', 'Community, Income & First Graduate Certificate'],
      official_portals: ['https://umis.tn.gov.in', 'https://www.tneaonline.org', 'https://tnesevai.tn.gov.in'],
      db_actions: ['GET /api/student/scholarships'],
      helpline: 'UMIS / Higher Education Helpline 14417 / 044-22351014',
    },
    keywords: ['scholarship', 'stipend', 'pudhumai', 'pudhalvan', 'first graduate', 'tnea', 'counseling', '7.5%', 'naan mudhalvan', 'umis', 'உதவித்தொகை', 'புதுமைப் பெண்', 'தமிழ்ப் புதல்வன்', 'முதல் பட்டதாரி'],
  },

  // ─── HUB 3: AGRICULTURE / FARMER PRECISION ─────────────────────────────────
  {
    id: 'crop_disease_vision',
    hub: 'agriculture',
    title_en: 'Leaf & Crop Pest Vision Doctor + SDRF Crop Loss Relief',
    title_ta: 'பயிர் இலை நோய், பூச்சி புகைப்படம் AI மருத்துவம் & பயிர் இழப்பீடு',
    problem_en: 'Sudden brown spot, leaf curl, stem borer, rhizome rot, or flood/drought crop damage requiring urgent TNAU dosage & crop loss compensation.',
    problem_ta: 'நெல், தக்காளி, மஞ்சள், வாழை, பருத்தி பயிர்களில் பூச்சி/நோய் தாக்குதல் மற்றும் புயல்/வறட்சி பயிர் சேதம்.',
    input_types: ['photo', 'text', 'voice', 'pincode'],
    sample_inputs: {
      text_en: 'Yellow leaf spot & stem borer in paddy crop remedy',
      text_ta: 'நெல் இலை கருகல் & குருத்துப்பூச்சிக்கு இயற்கை/மருந்து அளவு',
      whatsapp_cmd: 'Send Crop Leaf Photo on WhatsApp or type: paddy leaf spot',
      photo_hint: 'Close-up photo of affected crop leaf, stem, or damaged field',
    },
    expected_output: {
      summary_en: 'Disease/pest identification + TNAU organic spray & chemical dosage per liter/acre + 1-tap SDRF / PMFBY Collector Crop Loss Petition if crop damage >33%.',
      summary_ta: 'நோய் கண்டறிதல் + TNAU இயற்கை & பாதுகாப்பான மருந்து அளவு (1 லிட்டர்/ஏக்கர்) + 33% மேல் சேதத்திற்கு இழப்பீட்டு மனு.',
      fee_lock: '₹0 TNAU AI Diagnosis & Collector Relief Petition',
      docs_required: ['Affected Leaf Photo', 'Survey No & Chitta/Adangal (for Crop Loss Relief)'],
      official_portals: ['https://www.tnagrisnet.tn.gov.in', 'https://pmfby.gov.in'],
      db_actions: ['POST /api/agriculture/diagnose-crop', 'POST /api/agriculture/generate-crop-loss-petition'],
      helpline: 'Kisan Call Centre 1800-180-1551 • PMFBY 14447',
    },
    keywords: ['crop', 'leaf', 'pest', 'disease', 'insect', 'fungus', 'paddy', 'turmeric', 'tomato', 'banana', 'cotton', 'sugarcane', 'fertilizer', 'urea', 'tnau', 'பயிர்', 'இலை', 'நோய்', 'பூச்சி', 'நெல்', 'மஞ்சள்', 'வாழை', 'தக்காளி', 'உரம்'],
  },
  {
    id: 'mandi_dealo_sell',
    hub: 'agriculture',
    title_en: 'Daily TN Mandi Rates & 0%-Commission Harvest Selling',
    title_ta: 'உழவர் சந்தை தினசரி விலை நிலவரம் & 0% கமிஷன் நேரடி விற்பனை',
    problem_en: 'Farmers forced to sell harvest below market rate because they lack district price visibility and direct village/town buyers.',
    problem_ta: 'விளைபொருட்களுக்கு அன்றைய மண்டி விலை தெரியாமல் இடைத்தரகர்களிடம் குறைந்த விலைக்கு விற்கும் நிலை.',
    input_types: ['text', 'voice', 'pincode'],
    sample_inputs: {
      text_en: 'Today mandi prices for Paddy Turmeric Coconut & sell 20kg rice',
      text_ta: 'இன்றைய நெல், மஞ்சள், தேங்காய், வெங்காயம் மண்டி விலை',
      whatsapp_cmd: 'SELL Organic Ponni Rice 1450',
    },
    expected_output: {
      summary_en: 'Live commodity snapshot (Ponni Paddy ₹2,850/100kg, Turmeric ₹14,200, Coconut ₹18,500/1000, Shallots ₹65/kg) + 1-line SELL command publishing straight to Pincode DealO DB.',
      summary_ta: 'இன்றைய மண்டி விலை பட்டியல் + உங்கள் பின்கோடில் 0% கமிஷன் நேரடி விற்பனை பதிவு (`SELL பயிர் விலை`).',
      fee_lock: '0% Commission Direct Buyer-Farmer Listing',
      docs_required: ['Crop/Item Name, Price, Pincode & Cell=WA'],
      official_portals: ['https://agmarknet.gov.in', 'https://crm.aisology.win/'],
      db_actions: ['GET /api/agriculture/mandi-prices', 'POST /api/family/deal (market_listings DB)'],
      helpline: 'e-NAM Toll-Free 1800-270-0224',
    },
    keywords: ['mandi', 'market', 'price', 'rate', 'uzhavar', 'sandhai', 'sell', 'harvest', 'coconut', 'shallots', 'onion', 'மண்டி', 'விலை', 'உழவர் சந்தை', 'தேங்காய்', 'வெங்காயம்', 'விற்பனை'],
  },
  {
    id: 'tractor_rento_schemes',
    hub: 'agriculture',
    title_en: 'RentO Tractor Hire, PM-KISAN, PMFBY & Solar / Free Farm EB',
    title_ta: 'டிராக்டர் வாடகை (RentO), PM-KISAN, பயிர் காப்பீடு & சோலார் பம்ப்',
    problem_en: 'Finding nearby tractors/harvesters during peak sowing/harvest, PM-KISAN e-KYC stops, PMFBY insurance enrollment, and TN Free EB / Solar Pump subsidy.',
    problem_ta: 'அருகிலுள்ள டிராக்டர்/அறுவடை இயந்திரம் வாடகை, PM-KISAN தவணை நிறுத்தம், பயிர் காப்பீடு & இலவச விவசாய மின் இணைப்பு.',
    input_types: ['text', 'pincode', 'voice'],
    sample_inputs: {
      text_en: 'Tractors near me & PM-KISAN / PMFBY / Free EB pump schemes',
      text_ta: 'டிராக்டர் வாடகை & PM-KISAN / பயிர் காப்பீடு / சோலார் பம்ப் மானியம்',
      whatsapp_cmd: 'tractor',
    },
    expected_output: {
      summary_en: 'Nearby RentO Machinery rates + operator phones from PostgreSQL + PM-KISAN ₹6,000/yr e-KYC steps, PMFBY crop premium rules & TN AED 60%–70% Solar Pump guide.',
      summary_ta: 'பின்கோட் டிராக்டர் வாடகை எண்கள் + PM-KISAN ₹6,000 e-KYC, PMFBY பயிர் காப்பீடு & சோலார் பம்ப் 70% மானியம்.',
      fee_lock: '0% RentO Booking Fee | Official PM-KISAN / PMFBY Subsidy',
      docs_required: ['Land Chitta / Adangal, Aadhaar, Bank Passbook (PM-KISAN/PMFBY)'],
      official_portals: ['https://pmkisan.gov.in', 'https://pmfby.gov.in', 'https://mis.aed.tn.gov.in'],
      db_actions: ['GET /api/family/hub (local_services.machinery)', 'GET /api/agriculture/schemes'],
      helpline: 'PM-KISAN 155261 • Kisan Call Centre 1800-180-1551',
    },
    keywords: ['tractor', 'rento', 'harvester', 'rotavator', 'pmkisan', 'pm kisan', 'pmfby', 'crop insurance', 'solar pump', 'kusum', 'free eb', 'paccs', 'டிராக்டர்', 'அறுவடை', 'மானியம்', 'காப்பீடு', 'சோலார்', 'விவசாய'],
  },

  // ─── HUB 4: ENTREPRENEUR, SHG & MSME ───────────────────────────────────────
  {
    id: 'udyam_msme_loans',
    hub: 'entrepreneur',
    title_en: 'Udyam Free MSME, UYEGP (25%), PMEGP (35%) & MUDRA (₹20L)',
    title_ta: 'உத்யம் MSME (₹0), UYEGP 25%, PMEGP 35% & MUDRA ₹20 லட்சம் கடன்',
    problem_en: 'Youth, women founders & rural shops paying ₹2,000 touts for free Udyam registration or struggling to choose between UYEGP, PMEGP, StartupTN & MUDRA loans.',
    problem_ta: 'இலவச Udyam பதிவுக்கு பணம் கேட்கும் இடைத்தரகர்கள் & எந்த தொழில் கடன்/மானியம் சிறந்தது என குழப்பம்.',
    input_types: ['text', 'voice', 'pincode'],
    sample_inputs: {
      text_en: 'Startup loan & 25-35% subsidy for ₹5 Lakh millet unit',
      text_ta: '₹5 லட்சம் சிறுதானிய/தொழில் தொடங்க அரசு மானியம் & MUDRA கடன்',
      whatsapp_cmd: 'startup',
    },
    expected_output: {
      summary_en: 'Udyam MSME ₹0 shield + side-by-side UYEGP (25% up to ₹3.75L), PMEGP (up to 35% rural), MUDRA 2.0 (₹20L no-collateral), StartupTN TANSEED + AI 6-point DPR.',
      summary_ta: 'Udyam ₹0 இலவச பதிவு + UYEGP (25% மானியம்), PMEGP (35% கிராம மானியம்), MUDRA (₹20L பிணையில்லா கடன்) & AI திட்ட அறிக்கை.',
      fee_lock: '₹0 Udyam Registration | 15%–35% Subsidy',
      docs_required: ['Aadhaar (mobile linked), PAN, Bank IFSC', 'Project Report / Machinery Quotation (for UYEGP/PMEGP)'],
      official_portals: ['https://udyamregistration.gov.in', 'https://www.msmeonline.tn.gov.in/uyegp', 'https://www.kviconline.gov.in/pmegp', 'https://startuptn.in'],
      db_actions: ['GET /api/startup/schemes', 'POST /api/startup/pitch-plan', 'POST /api/family/vault'],
      helpline: 'StartupTN 155343 • DIC Office Helpline 1800-425-7060',
    },
    keywords: ['udyam', 'msme', 'uyegp', 'pmegp', 'mudra', 'startup', 'tanseed', 'loan', 'subsidy', 'business', 'shop', 'dpr', 'உத்யம்', 'தொழில்', 'கடன்', 'முத்ரா', 'ஸ்டார்ட்அப்'],
  },
  {
    id: 'invoice_gst_shg',
    hub: 'entrepreneur',
    title_en: 'GST/Invoice Photo Audit, DealO 0%-Fee Store & SHG GroupO',
    title_ta: 'பில்/GST AI சரிபார்ப்பு, DealO உள்ளூர் கடை & மகளிர் சுயஉதவி குழு (GroupO)',
    problem_en: 'Small shopkeepers, food makers & Women SHGs losing margin to delivery apps (20-30% commission), GST billing confusion, or manual SHG savings books.',
    problem_ta: 'சிறு வியாபாரிகள்/மகளிர் குழுக்களுக்கு ஆன்லைன் கமிஷன் இழப்பு, GST பில் சந்தேகம் & குழு கணக்கு பராமரிப்பு.',
    input_types: ['photo', 'pdf', 'text', 'pincode'],
    sample_inputs: {
      text_en: 'FSSAI registration, GST bill check & post products free in Pincode',
      text_ta: 'மகளிர் குழு கடன் / உணவு தொழில் FSSAI & DealO இலவச விற்பனை',
      whatsapp_cmd: 'shg',
      photo_hint: 'Supplier Invoice / Shop Bill / Product photo for instant listing',
    },
    expected_output: {
      summary_en: 'GST/Invoice line-item calculation & FSSAI Basic (`₹100/yr` if turnover <₹12L), local Pincode Women SHG GroupO contacts & 0%-commission DealO storefront.',
      summary_ta: 'GST/பில் கணக்கீடு, FSSAI ₹100/வருடம் உரிமம், உங்கள் ஊர் மகளிர் குழு (GroupO) விவரம் & DealO 0% கமிஷன் கடை.',
      fee_lock: '₹100/yr Basic FSSAI (<₹12L) | 0% DealO Commission',
      docs_required: ['Shop Address Proof, Aadhaar, Supplier Bill Photo or Product Rate'],
      official_portals: ['https://foscos.fssai.gov.in', 'https://www.gst.gov.in', 'https://crm.aisology.win/'],
      db_actions: ['POST /api/audit-document', 'POST /api/family/deal', 'GET /api/family/hub (local_services.groups)'],
      helpline: 'FSSAI 1800-112-100 • Mahalir Thittam (TNSRLM) Helpline 155330',
    },
    keywords: ['gst', 'fssai', 'invoice', 'bill', 'receipt', 'shg', 'groupo', 'dealo', 'mahalir thittam', 'கடை', 'பில்', 'மகளிர் குழு', 'சுயஉதவி'],
  },
];

const SUPPORTED_INPUT_CHANNELS = [
  { type: 'text', label_en: 'Text (Tamil / Tanglish / English)', label_ta: 'தமிழ் / Tanglish / ஆங்கில உரை' },
  { type: 'photo', label_en: 'Camera / Gallery Photo (Crop Leaf, Math Sum, EB Bill, Patta, Deed)', label_ta: 'புகைப்படம் (பயிர் இலை, கணிதம், EB பில், பட்டா, பத்திரம்)' },
  { type: 'pdf', label_en: 'PDF Document / Govt Notice / Question Paper', label_ta: 'PDF ஆவணம் / அரசு நோட்டீஸ் / வினாத்தாள்' },
  { type: 'voice', label_en: 'Voice Note / Speech Mic + Tamil/EN Audio Reply', label_ta: 'குரல் பதிவு + தமிழ்/ஆங்கில குரல் பதில்' },
  { type: 'pincode', label_en: '6-Digit TN Pincode / WhatsApp GPS Pin', label_ta: '6 இலக்க பின்கோட் / GPS இடம்' },
];

function getScenarioCatalog({ hub = 'all', lang = 'ta', q = '' } = {}) {
  const cleanHub = String(hub || 'all').toLowerCase().trim();
  const cleanQ = String(q || '').toLowerCase().trim();
  let items = TN_REAL_WORLD_SCENARIOS;

  if (cleanHub && cleanHub !== 'all') {
    items = items.filter((s) => s.hub === cleanHub);
  }
  if (cleanQ) {
    items = items.filter((s) => {
      const hay = [
        s.id,
        s.hub,
        s.title_en,
        s.title_ta,
        s.problem_en,
        s.problem_ta,
        ...(s.keywords || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(cleanQ);
    });
  }

  return {
    total: items.length,
    hub: cleanHub,
    lang: lang === 'en' ? 'en' : 'ta',
    input_channels: SUPPORTED_INPUT_CHANNELS,
    scenarios: items,
  };
}

function matchScenario(text = '', hubHint = '') {
  const raw = String(text || '').toLowerCase().trim();
  if (!raw && hubHint) {
    return TN_REAL_WORLD_SCENARIOS.find((s) => s.hub === hubHint) || TN_REAL_WORLD_SCENARIOS[0];
  }
  if (!raw) return null;

  let best = null;
  let bestScore = 0;

  for (const sc of TN_REAL_WORLD_SCENARIOS) {
    let score = 0;
    if (sc.id === raw) score += 20;
    for (const kw of sc.keywords || []) {
      const k = kw.toLowerCase();
      if (raw.includes(k)) {
        score += k.length >= 5 ? 3 : 2;
      }
    }
    if (hubHint && sc.hub === hubHint) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = sc;
    }
  }

  return bestScore >= 2 ? best : null;
}

function buildRichFallbackFromScenario(scenario, cleanMsg = '', context = {}) {
  const sc = scenario || matchScenario(cleanMsg, context.active_hub);
  const locLine = context.pincode
    ? `📍 *${context.village || context.district || 'Tamil Nadu'} (${context.pincode})*`
    : '📍 *Tamil Nadu*';

  if (sc) {
    const out = sc.expected_output || {};
    const portals = (out.official_portals || []).slice(0, 2).join(' | ');
    const docs = (out.docs_required || []).slice(0, 3).map((d) => `• ${d}`).join('\n');
    return {
      source: `supro_playbook_${sc.id}`,
      reply:
        `⚡ *${sc.title_ta}*\n${locLine}\n\n` +
        `${out.summary_ta}\n` +
        `💰 *Fee Shield:* ${out.fee_lock}\n\n` +
        (docs ? `📋 *தேவையான ஆவணங்கள்:*\n${docs}\n\n` : '') +
        (portals ? `🌐 ${portals}\n` : '') +
        (out.helpline ? `📞 *Helpline:* ${out.helpline}` : ''),
    };
  }

  if (String(cleanMsg || '').toLowerCase().match(/gold|தங்கம்|silver|வெள்ளி/)) {
    const kb = getKb();
    const firstMarket = (kb?.mandi_prices?.markets || [])[0];
    const itemsLine = (firstMarket?.items || []).slice(0, 2).map((x) => `${x.name_ta}: ${x.price_retail}`).join(' | ');
    return {
      source: 'sia_engine',
      reply:
        `🥇 *இன்றைய சந்தை நிலவரம்*\n${locLine}\n` +
        `• 24K தங்கம் (10g): *₹1,06,850* | 22K பவுன்: *₹78,500*\n` +
        `• வெள்ளி 1kg: *₹1,04,200*\n` +
        `🌾 ${firstMarket?.market_name_ta || 'உழவர் சந்தை'}: ${itemsLine || 'பொன்னி நெல் ₹2,850/100kg • மஞ்சள் ₹14,200'}`,
    };
  }

  return {
    source: 'supro_tn_engine',
    reply:
      `வணக்கம்! நான் *SIA (மக்கள் AI)* — AISOLOGY உதவியாளர்.\n${locLine}\n` +
      `👨‍👩‍👧 *குடும்பம்:* பட்டா (₹0/₹60), ரேஷன், EB 1912, மகளிர் ₹1,000, MLA/ஆட்சியர் மனு\n` +
      `🎓 *மாணவர்:* கணிதம்/NEET புகைப்பட தீர்வு, QUIZ, ₹1,000 உதவித்தொகை\n` +
      `🌾 *விவசாயம்:* இலை நோய் புகைப்படம், மண்டி விலை, டிராக்டர் (RentO)\n` +
      `🚀 *தொழில்:* Udyam ₹0, UYEGP/MUDRA ₹20L, SHG, DealO (*SELL பொருள் விலை*)`,
  };
}

function summarizeLocalMatches(hubData, scenarioId) {
  const svc = hubData?.local_services || {};
  return {
    drivers_count: (svc.drivers || []).length,
    drivers: (svc.drivers || []).slice(0, 3),
    machinery_count: (svc.machinery || []).length,
    machinery: (svc.machinery || []).slice(0, 3),
    deals_count: (svc.deals || []).length,
    deals: (svc.deals || []).slice(0, 3),
    groups_count: (svc.groups || []).length,
    groups: (svc.groups || []).slice(0, 3),
    spotlight:
      scenarioId === 'local_ride_emergency'
        ? (svc.drivers || []).slice(0, 3)
        : scenarioId === 'tractor_rento_schemes'
          ? (svc.machinery || []).slice(0, 3)
          : scenarioId === 'mandi_dealo_sell' || scenarioId === 'invoice_gst_shg'
            ? (svc.deals || []).slice(0, 3)
            : [],
  };
}

async function solveRealWorldProblem({
  phone = '',
  hub = '',
  scenario_id = '',
  input_type = '',
  prompt = '',
  pincode = '',
  district = '',
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  audioBase64 = '',
  audioMimeType = 'audio/ogg',
  docBase64 = '',
  docMimeType = 'application/pdf',
  userGeminiKey = '',
  generateVoice = false,
  lang = 'ta',
  channel = 'web',
} = {}) {
  const { clean10 } = normalizePhone(phone);
  let hubData = null;
  if (clean10 && clean10.length === 10) {
    hubData = await getFamilyHub(clean10).catch(() => null);
  }

  let geo = hubData?.geo || null;
  const effPin = String(pincode || geo?.pincode || '').replace(/\D/g, '').slice(0, 6);
  if ((!geo || !geo.pincode) && effPin.length === 6) {
    geo = await resolvePincode(effPin).catch(() => null);
  }
  const effDistrict = district || geo?.district || 'Tamil Nadu';
  const effHub = hub || hubData?.active_hub || 'family';

  const explicitScenario = scenario_id
    ? TN_REAL_WORLD_SCENARIOS.find((s) => s.id === scenario_id) || null
    : null;
  const scenario = explicitScenario || matchScenario(prompt, effHub);

  const rawQuestion = String(prompt || '').trim() ||
    (scenario ? scenario.sample_inputs?.text_en || scenario.title_en : 'How can AISOLOGY solve this Tamil Nadu family problem?');

  const authority = await resolveAuthorityAndReps({
    query: `${rawQuestion} ${geo?.taluk || ''} ${geo?.village || ''}`.trim(),
    district: effDistrict,
    pincode: effPin,
    tierId: scenario?.id === 'eb_tangedco_civic' ? 'tangedco' : 'collector',
  }).catch(() => null);

  const effectiveInputType = docBase64
    ? 'pdf'
    : imageBase64
      ? 'photo'
      : audioBase64
        ? 'voice'
        : input_type || 'text';

  const scenarioContext = scenario
    ? `Matched Playbook: ${scenario.title_en} (${scenario.id}). ` +
      `Verified Fee Lock: ${scenario.expected_output.fee_lock}. ` +
      `Portals: ${(scenario.expected_output.official_portals || []).join(', ')}. ` +
      `Helpline: ${scenario.expected_output.helpline}.`
    : 'General 360-degree Tamil Nadu Family / Student / Farmer / MSME advisory.';

  const geoContext = effPin
    ? `Location: ${geo?.village || ''}, ${geo?.taluk || ''}, ${effDistrict} (${effPin}). ` +
      (authority?.collector?.email ? `Collector: ${authority.collector.email}. ` : '') +
      (authority?.mla?.mla_name_en ? `MLA (${authority.mla.name_en}): ${authority.mla.mla_name_en}. ` : '')
    : `Location: ${effDistrict}.`;

  const systemPrompt =
    `You are SIA (மக்கள் AI) — AISOLOGY Tamil Nadu Family Problem Solver.\n` +
    `${geoContext}\n${scenarioContext}\n` +
    `Input type: ${effectiveInputType}. Reply in clear bilingual Tamil + English bullets: ` +
    `1) Exact immediate fix/answer, 2) Verified Official Fee / Subsidy (anti-tout warning), 3) Mandatory documents, 4) Next action / Portal / Helpline. Max 8 lines.`;

  const ai = await askAiCascade({
    prompt: rawQuestion,
    systemPrompt,
    phone: clean10 || '',
    userGeminiKey: userGeminiKey || hubData?.profile?.gemini_api_key || '',
    imageBase64,
    imageMimeType,
    audioBase64,
    audioMimeType,
    docBase64,
    docMimeType,
    prefer: audioBase64 || docBase64 || userGeminiKey ? 'gemini' : 'meta',
    fallbackBuilder: (p) => buildRichFallbackFromScenario(scenario, p || rawQuestion, {
      pincode: effPin,
      district: effDistrict,
      village: geo?.village,
      active_hub: scenario?.hub || effHub,
    }),
  });

  let voiceUrl = null;
  if (generateVoice && ai?.reply && !ai.needs_gemini_key) {
    const tts = await synthesizeVoiceover(ai.reply, lang || 'ta').catch(() => null);
    voiceUrl = tts?.voiceUrl || null;
  }

  logSiaQuery({
    phone: clean10 || '',
    channel,
    activeHub: scenario?.hub || effHub,
    inputType: effectiveInputType,
    prompt: rawQuestion,
    reply: ai.reply,
    provider: ai.provider,
    model: ai.model,
    voiceUrl,
    pincode: effPin || null,
    district: effDistrict || null,
    metadata: { scenario_id: scenario?.id || null },
  });

  return {
    status: 'success',
    scenario: scenario || null,
    input_type: effectiveInputType,
    geo: geo || (effPin ? { pincode: effPin, district: effDistrict } : null),
    authority: authority
      ? {
          district: authority.district,
          collector: authority.collector,
          mla: authority.mla,
          mp: authority.mp,
          tangedco: authority.tangedco,
        }
      : null,
    expected_output: scenario?.expected_output || null,
    local_matches: summarizeLocalMatches(hubData, scenario?.id),
    extra_catalog:
      scenario?.id === 'udyam_msme_loans'
        ? getStartupSchemes()
        : scenario?.id === 'tn_scholarships_quota'
          ? getStudentScholarships()
          : undefined,
    ai_reply: ai.reply,
    reply: ai.reply,
    provider: ai.provider,
    model: ai.model,
    source: ai.source,
    voice_url: voiceUrl,
    needs_gemini_key: Boolean(ai.needs_gemini_key),
    gemini_key_url: GEMINI_KEY_ACCESS_URL,
  };
}

module.exports = {
  TN_REAL_WORLD_SCENARIOS,
  SUPPORTED_INPUT_CHANNELS,
  getScenarioCatalog,
  matchScenario,
  buildRichFallbackFromScenario,
  solveRealWorldProblem,
};
