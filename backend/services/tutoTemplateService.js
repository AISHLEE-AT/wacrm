const {
  resolveExamTrack,
  EXAM_TRACK_CATALOG,
  getAllKnownCatalogEntries,
  getHourlySlotsForTrack,
} = require('./waExamCoachingService');

const SCHOOL_TERM_WINDOWS = [
  {
    id: 'quarterly',
    label: 'Quarterly Exam (Term 1)',
    label_ta: 'காலாண்டுத் தேர்வு (பருவம் 1)',
    days_label: 'Days 1 – 90',
    start_day: 1,
    end_day: 90,
    focus: 'Units 1–3 Foundation, Concept Clarity & Term-1 Model Paper',
  },
  {
    id: 'half_yearly',
    label: 'Half-Yearly Exam (Term 2)',
    label_ta: 'அரையாண்டுத் தேர்வு (பருவம் 2)',
    days_label: 'Days 91 – 195',
    start_day: 91,
    end_day: 195,
    focus: 'Full Mid-Year Syllabus, Worked Numericals & Pre-Board Mock',
  },
  {
    id: 'annual',
    label: 'Annual / Public Board Exam',
    label_ta: 'முழு ஆண்டு / பொதுத் தேர்வு',
    days_label: 'Days 196 – 365',
    start_day: 196,
    end_day: 365,
    focus: 'Complete Syllabus Revision, Previous 10-Yr PYQs & 100% Centum Practice',
  },
];

const COLLEGE_TERM_WINDOWS = [
  {
    id: 'odd_sem',
    label: 'Odd Semester (Sem 1/3/5/7)',
    label_ta: 'ஒற்றை செமஸ்டர் பாடங்கள்',
    days_label: 'Days 1 – 120',
    start_day: 1,
    end_day: 120,
    focus: 'Core Theory Modules, Lab Experiments & Internal Tests',
  },
  {
    id: 'even_sem',
    label: 'Even Semester (Sem 2/4/6/8)',
    label_ta: 'இரட்டை செமஸ்டர் பாடங்கள்',
    days_label: 'Days 121 – 245',
    start_day: 121,
    end_day: 245,
    focus: 'Applied Problem Solving, Mini Projects & Model Exams',
  },
  {
    id: 'end_sem',
    label: 'End-Sem Exam + GATE / Placement',
    label_ta: 'பல்கலைக்கழகத் தேர்வு + வேலைவாய்ப்பு',
    days_label: 'Days 246 – 365',
    start_day: 246,
    end_day: 365,
    focus: 'University Question Banks, DSA/Aptitude & GATE/Interview Prep',
  },
];

const COMPETITIVE_TERM_WINDOWS = [
  {
    id: 'foundation',
    label: 'Stage 1 · NCERT & Core Syllabus',
    label_ta: 'நிலை 1 · அடிப்படைப் பாடத்திட்டம்',
    days_label: 'Days 1 – 120',
    start_day: 1,
    end_day: 120,
    focus: 'Complete Syllabus Concept Building & Chapter Notes',
  },
  {
    id: 'pyq_drills',
    label: 'Stage 2 · Topicwise & PYQ Mastery',
    label_ta: 'நிலை 2 · முந்தைய வினாத்தாள் பயிற்சி',
    days_label: 'Days 121 – 250',
    start_day: 121,
    end_day: 250,
    focus: '10-Year Solved Papers, Timed Sectional CBT & Error Log',
  },
  {
    id: 'full_mocks',
    label: 'Stage 3 · Full Mock & Rank Booster',
    label_ta: 'நிலை 3 · முழு மாதிரித் தேர்வு & தரவரிசை',
    days_label: 'Days 251 – 365',
    start_day: 251,
    end_day: 365,
    focus: 'Full-Length Rank Tests, High-Yield Revision & Exam Temperament',
  },
];

function resolveLevelDomain(trackKey = '') {
  const k = String(trackKey || '').toLowerCase();
  if (['lkg', 'ukg', 'international'].includes(k) || /^class_\d+$/.test(k)) return 'school';
  if (k.startsWith('college')) return 'college';
  if (['neet', 'jee', 'nda', 'gate', 'cuet', 'clat'].includes(k)) return 'entrance';
  return 'career';
}

function getSyllabusUnitsForTrack(trackKey = '', board = 'TNSB') {
  const k = String(trackKey || '').toLowerCase();
  const boardTag = board === 'CBSE' ? 'CBSE / NCERT' : (board === 'INTL' ? 'ICSE / Cambridge' : 'TN Samacheer Kalvi');

  if (k === 'lkg' || k === 'ukg') {
    const isUkg = k === 'ukg';
    return [
      { code: 'ENG', title: isUkg ? 'Phonics, Two-Letter & Sight Words' : 'Alphabet Phonics, Rhymes & Pre-Writing', title_ta: 'ஆங்கில எழுத்து ஒலி & பாடல்கள்', weightage: 'Daily 2 hrs', key_topics: isUkg ? 'Vowels, blending, short sentences, storytelling' : 'A–Z recognition, tracing curves, picture words' },
      { code: 'MAT', title: isUkg ? 'Numbers 1–100, Skip Count & Shapes' : 'Numbers 1–50, Counting & Colors', title_ta: 'எண்கள், வடிவங்கள் & வண்ணங்கள்', weightage: 'Daily 2 hrs', key_topics: isUkg ? 'Single-digit add/sub objects, clock & comparison' : 'Counting objects, big/small, circle/square' },
      { code: 'EVS', title: 'My Body, Family, Fruits & Animals', title_ta: 'சுற்றுச்சூழல், விலங்குகள் & நல்ல பழக்கங்கள்', weightage: 'Daily 2 hrs', key_topics: 'Good manners, seasons, nature discovery' },
      { code: 'ACT', title: `Creative Art, Clay, Tamil Rhymes (${boardTag})`, title_ta: 'தமிழ் பாடல்கள், ஓவியம் & செயல்பாடுகள்', weightage: 'Daily 2 hrs', key_topics: 'Motor skills, oral storytelling & joyful quiz' },
    ];
  }

  if (/^class_[1-5]$/.test(k)) {
    return [
      { code: 'TAM/ENG', title: `Tamil & English (${boardTag})`, title_ta: 'தமிழ் & ஆங்கிலம்', weightage: 'Quarterly / Half / Annual', key_topics: 'Reading fluency, grammar, cursive handwriting & Tirukkural' },
      { code: 'MAT', title: 'Primary Mathematics & Mental Math', title_ta: 'அடிப்படைக் கணிதம் & மனக்கணக்கு', weightage: '2 hrs/day', key_topics: 'Arithmetic operations, fractions, measurement & puzzles' },
      { code: 'EVS', title: 'Environmental Science (EVS / Science)', title_ta: 'சூழ்நிலையியல் / அறிவியல்', weightage: '2 hrs/day', key_topics: 'Plants, water cycle, nutrition, our India & experiments' },
      { code: 'GK', title: 'General Knowledge, Logic & Moral Habits', title_ta: 'பொது அறிவு & நற்பண்புகள்', weightage: '2 hrs/day', key_topics: 'Everyday science, creative projects & term test readiness' },
    ];
  }

  if (/^class_[6-9]$/.test(k) || k === 'class_10' || k === 'international') {
    const isBoard = k === 'class_9' || k === 'class_10';
    return [
      { code: 'MAT', title: `Mathematics (${boardTag})`, title_ta: 'கணிதம் (இயற்கணிதம், வடிவியல்)', weightage: '100 Marks', key_topics: isBoard ? 'Relations, Algebra, Geometry, Trigonometry, Mensuration & Statistics' : 'Integers, linear equations, triangles & practical geometry' },
      { code: 'SCI', title: `Science — Physics, Chemistry & Biology`, title_ta: 'அறிவியல் (இயற்பியல், வேதியியல், உயிரியல்)', weightage: '100 Marks', key_topics: isBoard ? 'Laws of Motion, Optics, Carbon Compounds, Genetics & Life Processes' : 'Force, acids/bases, cell structure & magnetism' },
      { code: 'SOC', title: 'Social Science (History, Geography, Civics, Econ)', title_ta: 'சமூக அறிவியல்', weightage: '100 Marks', key_topics: 'Freedom movement, Indian Constitution, TN Geography & Economy' },
      { code: 'LANG', title: 'Tamil & English Compulsory Papers + PYQs', title_ta: 'தமிழ் & ஆங்கிலம்', weightage: '200 Marks', key_topics: 'Ilakkanam, Essay/Letter drafting, Prose & Board blueprint drills' },
    ];
  }

  if (k === 'class_11' || k === 'class_12') {
    return [
      { code: 'PHY', title: `Physics (${boardTag} + JEE/NEET Link)`, title_ta: 'இயற்பியல்', weightage: '100 Marks', key_topics: 'Electrostatics, Current Electricity, Magnetism, Optics & Dual Nature' },
      { code: 'CHE', title: 'Chemistry (Physical, Inorganic, Organic)', title_ta: 'வேதியியல்', weightage: '100 Marks', key_topics: 'Coordination compounds, Electrochemistry, Carbonyls & Polymers' },
      { code: 'MAT/BIO', title: 'Mathematics / Biology (Stream Core)', title_ta: 'கணிதம் / உயிரியல்', weightage: '100 Marks', key_topics: 'Calculus, Vectors / Botany & Zoology NCERT/Samacheer mastery' },
      { code: 'CS/ACC', title: 'Computer Science / Accountancy & Languages', title_ta: 'கணினி அறிவியல் / வணிகவியல் & மொழிகள்', weightage: '300 Marks', key_topics: 'Python/SQL, Corporate Accounting, English & Tamil centum prep' },
    ];
  }

  if (k === 'tnpsc_4') {
    return [
      { code: 'PART A', title: 'பொதுத்தமிழ் / General English (Eligibility + Merit)', title_ta: 'பகுதி அ — பொதுத்தமிழ் (100 வினாக்கள் · 150 மதிப்பெண்)', weightage: '100 Qs · 150 Marks', key_topics: 'இலக்கணம், திருக்குறள், சங்க இலக்கியம், பாரதியார்/பாரதிதாசன் & சமச்சீர் 6–10' },
      { code: 'PART B', title: 'General Studies + Unit 8 & 9 (TN History & Admin)', title_ta: 'பகுதி ஆ — பொது அறிவு (75 வினாக்கள்)', weightage: '75 Qs · 112.5 Marks', key_topics: 'Polity, Geography, History, Indian Economy, Science & TN Development schemes' },
      { code: 'PART C', title: 'Aptitude & Mental Ability Test', title_ta: 'பகுதி இ — திறனறிவு & புத்திக்கூர்மை (25 வினாக்கள்)', weightage: '25 Qs · 37.5 Marks', key_topics: 'Simplification, % Ratio, SI/CI, HCF-LCM, Mensuration & Logical Reasoning' },
      { code: 'MOCK', title: 'Full 200-Q OMR / CBT Past Papers (2014–2026)', title_ta: 'முழு 200-வினா மாதிரி & முந்தைய வினாத்தாள்கள்', weightage: '300 Marks · 3 Hrs', key_topics: 'Cutoff 165–178+ Qs target strategy & daily 6–12 Samacheer revision' },
    ];
  }

  if (k === 'tnpsc_1' || k === 'tnpsc_2') {
    return [
      { code: 'UNIT I–IV', title: 'General Science, CA, Geography & History', title_ta: 'அறிவியல், நடப்பு நிகழ்வுகள், புவியியல் & வரலாறு', weightage: '75 Qs', key_topics: 'Indus Valley, South Indian Kingdoms, Monsoon & Union Budgets' },
      { code: 'UNIT V–VII', title: 'Indian Polity, Economy & National Movement', title_ta: 'அரசியலமைப்பு, பொருளாதாரம் & விடுதலைப் போராட்டம்', weightage: '50 Qs', key_topics: 'Fundamental Rights, Parliament, RBI Policy & Gandhi/Nehru Era' },
      { code: 'UNIT VIII–IX', title: 'TN History, Heritage & Development Admin (Core)', title_ta: 'தமிழக வரலாறு, திருக்குறள் & வளர்ச்சி நிர்வாகம்', weightage: '50 Qs', key_topics: 'Sangam literature, Justice Party, Social Welfare & e-Governance' },
      { code: 'MAINS/APT', title: 'Aptitude + Mains Translation, Precis & Essay', title_ta: 'திறனறிவு + முதன்மைத் தேர்வு எழுத்துப் பயிற்சி', weightage: 'Prelims + Mains', key_topics: 'TN-to-EN translation, Thirukkural essay & descriptive answer evaluation' },
    ];
  }

  if (k === 'tnusrb') {
    return [
      { code: 'PART I', title: 'பொதுத்தமிழ் தகுதித் தேர்வு (Samacheer 6–10)', title_ta: 'தமிழ் மொழித் தகுதித் தேர்வு', weightage: 'Qualifying 40%+', key_topics: 'இலக்கணம், செய்யுள் & தமிழ் அறிஞர்கள்' },
      { code: 'GS', title: 'General Knowledge & Police Administration', title_ta: 'பொது அறிவு & சட்ட விழிப்புணர்வு', weightage: '45 Marks', key_topics: 'Indian Polity, History, Everyday Science, IT & Civic Laws' },
      { code: 'PSY', title: 'Psychology & Mental Ability (SI / Constable)', title_ta: 'உளவியல் & புத்திக்கூர்மைத் தேர்வு', weightage: '25 Marks', key_topics: 'Coding-Decoding, Syllogisms, Numeric Speed & Analytical Ability' },
      { code: 'PET', title: 'Physical Efficiency Endurance & Chest/Run Prep', title_ta: 'உடற்தகுதித் தேர்வு (1500m ஓட்டம்)', weightage: 'Final Merit', key_topics: 'Morning stamina, 100m/1500m running pace & medical fitness guide' },
    ];
  }

  if (k === 'trb_tet') {
    return [
      { code: 'CDP', title: 'Child Development & Educational Pedagogy', title_ta: 'குழந்தை மேம்பாடு & கற்பித்தல் முறை', weightage: '30 Marks', key_topics: 'Piaget, Vygotsky, Bloom Taxonomy & inclusive classroom methods' },
      { code: 'LANG', title: 'Tamil & English Language Teaching Mastery', title_ta: 'தமிழ் & ஆங்கிலம்', weightage: '60 Marks', key_topics: 'Comprehension, grammar pedagogy & language acquisition' },
      { code: 'CORE', title: 'Maths / Science / Social Subject Specialist', title_ta: 'முதன்மைப் பாடப் பிரிவு', weightage: '60 Marks', key_topics: 'Class 1–10 / PG curriculum depth + problem solving' },
      { code: 'MOCK', title: 'TNTET Paper I / II & TRB PG/BT PYQ Practice', title_ta: 'முந்தைய வினாத்தாள் பயிற்சி', weightage: '150 Marks', key_topics: 'No negative marks — maximize accuracy above 115+' },
    ];
  }

  if (k === 'neet') {
    return [
      { code: 'BIO', title: 'Botany & Zoology (NCERT Line-by-Line)', title_ta: 'உயிரியல் (90 வினாக்கள் · 360 மதிப்பெண்)', weightage: '360 / 720 Marks', key_topics: 'Genetics, Biotechnology, Human Physiology, Plant Ecology & Diagrams' },
      { code: 'PHY', title: 'Physics Mechanics, Electrodynamics & Optics', title_ta: 'இயற்பியல் (45 வினாக்கள் · 180 மதிப்பெண்)', weightage: '180 / 720 Marks', key_topics: 'Rotational Motion, Electrostatics, Current, Ray/Wave Optics & Semiconductors' },
      { code: 'CHE', title: 'Physical, Organic & Inorganic Chemistry', title_ta: 'வேதியியல் (45 வினாக்கள் · 180 மதிப்பெண்)', weightage: '180 / 720 Marks', key_topics: 'Thermodynamics, Equilibrium, Reaction Mechanisms & p/d-Block Trends' },
      { code: 'CBT', title: '+4 / -1 Speed Mocks & Mistake Replay', title_ta: 'நேரக் கணக்கு (+4/-1) & திருப்புதல்', weightage: '650+ Target', key_topics: '180-min exam stamina & SM-2 error deck elimination' },
    ];
  }

  if (k === 'jee') {
    return [
      { code: 'MAT', title: 'JEE Mathematics (Calculus, Algebra, Coordinate)', title_ta: 'கணிதம் (100 மதிப்பெண்)', weightage: '100 / 300 Marks', key_topics: 'Matrices, Definite Integrals, Conic Sections & Vectors/3D' },
      { code: 'PHY', title: 'JEE Physics Derivations & Multi-Concept Problems', title_ta: 'இயற்பியல் (100 மதிப்பெண்)', weightage: '100 / 300 Marks', key_topics: 'Mechanics, Thermodynamics, Electromagnetism & Modern Physics' },
      { code: 'CHE', title: 'Physical Quantitative, Organic Mechanisms & NCERT', title_ta: 'வேதியியல் (100 மதிப்பெண்)', weightage: '100 / 300 Marks', key_topics: 'Chemical Kinetics, Named Organic Reactions & Coordination Chemistry' },
      { code: 'NUM', title: 'Numerical Value Questions & NTA Shift PYQs', title_ta: 'NTA எண் வினாக்கள் & மாதிரித் தேர்வு', weightage: '99+ %ile Target', key_topics: 'Timed CBT integer-type precision & speed solving' },
    ];
  }

  if (k === 'upsc' || k === 'ifs' || k === 'nda') {
    return [
      { code: 'GS I–II', title: 'Polity, Governance, History & Culture', title_ta: 'அரசியலமைப்பு, வரலாறு & நிர்வாகம்', weightage: 'Prelims + Mains', key_topics: 'Laxmikanth Polity, Constitutional Articles, Modern History & IR' },
      { code: 'GS III', title: 'Economy, Environment, Sci-Tech & Security', title_ta: 'பொருளாதாரம், சூழலியல் & அறிவியல்', weightage: 'Core Scoring', key_topics: 'Monetary policy, Climate biodiversity, ISRO/Defense tech & Budget' },
      { code: 'GS IV / CSAT', title: 'CSAT Aptitude, Ethics Case Studies & Essay', title_ta: 'திறனறிவு (CSAT) & அறநெறிப் பாடம்', weightage: 'Qualifying + Merit', key_topics: 'Comprehension, decision-making, Ethics thinkers & answer writing' },
      { code: 'OPTIONAL', title: k === 'nda' ? 'NDA Mathematics & GAT Drills' : 'Optional Paper I/II & Daily Editorial Notes', title_ta: 'விருப்பப் பாடம் & தினசரி விமர்சனம்', weightage: '500 Marks Mains', key_topics: 'Micro-topic daily practice, PIB/Hindu brief & full CBT PYQs' },
    ];
  }

  if (k.startsWith('college')) {
    const isEngg = k === 'college_engg' || k === 'gate';
    return [
      { code: 'SEM CORE', title: isEngg ? 'Engineering Maths, DSA & Core Tech Papers' : 'Core Major Theory Papers & University Units', title_ta: 'கல்லூரி முதன்மைப் பாடங்கள் (Semester 1–8)', weightage: 'University Exam', key_topics: isEngg ? 'Matrices, Calculus, Data Structures, OS, DBMS & Computer Networks' : '5-Unit semester modules, previous university QPs & viva prep' },
      { code: 'LAB', title: 'Practicals, Code Labs & Project Viva Modules', title_ta: 'ஆய்வகம் & திட்டப்பணி வழிகாட்டி', weightage: 'Internals + Ext', key_topics: 'Mini projects, coding implementation, lab observation & clean code' },
      { code: 'APT', title: 'Campus Placement Aptitude, Quant & Interview Prep', title_ta: 'வேலைவாய்ப்புத் திறன் & நேர்காணல்', weightage: 'Placement Ready', key_topics: 'TCS/Zoho/Infosys coding + quantitative drills & mock HR answers' },
      { code: 'PG/GATE', title: isEngg ? 'GATE & Higher Studies Bridge' : 'TNPSC / MBA / PG Entrance Foundation', title_ta: 'உயர்கல்வி & போட்டித் தேர்வு இணைப்பு', weightage: 'Career Track', key_topics: 'Parallel semester + competitive exam readiness without overload' },
    ];
  }

  // Banking, SSC, MBA, GATE, CUET, CLAT, Sports fallback structured units
  return [
    { code: 'QUANT', title: 'Quantitative Aptitude & Problem Solving', title_ta: 'கணிதம் & கணக்கீட்டுத் திறன்', weightage: 'Core Paper', key_topics: 'Speed arithmetic, Data Interpretation, Algebra & Geometry drills' },
    { code: 'REASON', title: 'Logical Reasoning & Analytical Ability', title_ta: 'தர்க்க அறிவு & பகுப்பாய்வு', weightage: 'High Yield', key_topics: 'Puzzles, Seating, Syllogisms, Data Sufficiency & Coding patterns' },
    { code: 'VERBAL/GA', title: 'Verbal Ability, English & General Awareness', title_ta: 'ஆங்கிலம் & பொது அறிவு', weightage: 'Speed Scoring', key_topics: 'Reading comprehension, grammar precision, Banking/Current Affairs' },
    { code: 'MOCK', title: 'Sectional Speed Tests & Past Exam Archives', title_ta: 'முழு நேர மாதிரித் தேர்வு', weightage: '100% Exam Mode', key_topics: 'Strict cutoff tracking, formula cheat-sheets & mistake replay' },
  ];
}

function getExamPatternForTrack(trackKey = '', domain = 'school', board = 'TNSB') {
  const k = String(trackKey || '').toLowerCase();
  if (domain === 'school') {
    if (k === 'lkg' || k === 'ukg') {
      return { duration: 'Activity & Oral Checkpoints', marks: 'Joyful Mastery Stars', marking: 'No Negative Marks · Play-Way Progress' };
    }
    if (/^class_[1-8]$/.test(k)) {
      return { duration: 'Quarterly · Half-Yearly · Annual (2.5 Hrs)', marks: '100 Marks / Subject', marking: `${board} Samacheer/NCERT Pattern` };
    }
    return { duration: 'Quarterly · Half-Yearly · Public Board (3 Hrs)', marks: '100 Marks / Paper', marking: 'One-Marks, 2M, 5M & Compulsory PYQs' };
  }
  if (domain === 'college') {
    return { duration: 'Internal Tests + 3-Hr End-Sem Exam', marks: '100 Marks (40 Int + 60 Ext)', marking: 'Credit-Aligned Semester Mastery + Placements' };
  }
  const catalogEntry = EXAM_TRACK_CATALOG.find((t) => t.key === k);
  const pos = catalogEntry?.marks_right ?? 1;
  const neg = catalogEntry?.marks_wrong ?? 0;
  return {
    duration: k === 'tnpsc_4' || k === 'neet' ? '3 Hours Exam Pattern' : 'Timed CBT + Mains Evaluation',
    marks: k === 'neet' ? '720 Marks (180 Qs)' : k === 'tnpsc_4' ? '300 Marks (200 Qs)' : k === 'jee' ? '300 Marks (75 Qs)' : 'Official Competition Pattern',
    marking: neg > 0 ? `+${pos} Correct / -${neg} Negative` : `+${pos} per Question · No Negative Marking`,
  };
}

function buildAdaptiveTutOTemplate({
  trackInput = 'class_10',
  board = '',
  term = '',
  dayNumber = 1,
} = {}) {
  const resolved = resolveExamTrack(trackInput, board || 'TNSB');
  const trackKey = resolved.key;
  const domain = resolveLevelDomain(trackKey);
  const supportedBoards = domain === 'school'
    ? [
        { id: 'TNSB', label: 'TN State Board (Samacheer)', label_ta: 'தமிழ்நாடு சமச்சீர் கல்வி' },
        { id: 'CBSE', label: 'CBSE (NCERT)', label_ta: 'CBSE (NCERT)' },
        { id: 'INTL', label: 'ICSE / Cambridge / IB', label_ta: 'ICSE / சர்வதேசப் பாடத்திட்டம்' },
      ]
    : [
        { id: resolved.school_board || 'CBSE', label: resolved.school_board === 'TNSB' ? 'TN State Standard' : 'National Official Syllabus', label_ta: 'அதிகாரப்பூர்வப் பாடத்திட்டம்' },
      ];

  const rawTermOptions = domain === 'school'
    ? SCHOOL_TERM_WINDOWS
    : domain === 'college'
      ? COLLEGE_TERM_WINDOWS
      : COMPETITIVE_TERM_WINDOWS;
  const termOptions = rawTermOptions.map((t) => ({ ...t, key: t.id }));

  const activeTerm = termOptions.find((t) => t.id === term || t.key === term) || termOptions[0];
  const syllabusUnits = getSyllabusUnitsForTrack(trackKey, resolved.school_board);
  const examPattern = getExamPatternForTrack(trackKey, domain, resolved.school_board);
  const hourlyPairs = getHourlySlotsForTrack(trackKey);

  return {
    track_key: trackKey,
    course_id: resolved.resolved_course_id,
    label: resolved.label,
    portal_tag: resolved.portal_tag,
    domain,
    school_board: resolved.school_board,
    supported_boards: supportedBoards,
    term_options: termOptions,
    active_term: activeTerm,
    exam_pattern: examPattern,
    syllabus_units: syllabusUnits,
    day_number: Math.max(1, Math.min(365, Number(dayNumber) || 1)),
    total_days: 365,
    hours_per_day: 8,
    total_hours_plan: 2920,
    hourly_blueprint: hourlyPairs.map(([slot, mode], i) => ({
      hour: i + 1,
      time_window: slot,
      focus: mode,
    })),
  };
}

function getAllTracksGroupedForPicker() {
  const all = typeof getAllKnownCatalogEntries === 'function' ? getAllKnownCatalogEntries(false) : EXAM_TRACK_CATALOG;
  const customItems = all.filter((t) => Boolean(t.is_adhoc));
  const groups = [
    {
      group_id: 'school',
      group_title: 'School Curriculum (Quarterly · Half-Yearly · Annual / Boards)',
      group_title_ta: 'பள்ளிப் பாடத்திட்டம் (LKG முதல் 12-ஆம் வகுப்பு வரை)',
      items: all.filter((t) => !t.is_adhoc && resolveLevelDomain(t.key) === 'school'),
    },
    {
      group_id: 'college',
      group_title: 'College Semesters & Campus Placement',
      group_title_ta: 'கல்லூரி செமஸ்டர் & வேலைவாய்ப்பு',
      items: all.filter((t) => !t.is_adhoc && resolveLevelDomain(t.key) === 'college'),
    },
    {
      group_id: 'entrance',
      group_title: 'All-India & TN Entrance Examinations',
      group_title_ta: 'நுழைவுத் தேர்வுகள் (NEET / JEE / GATE / NDA / CUET / CLAT)',
      items: all.filter((t) => !t.is_adhoc && resolveLevelDomain(t.key) === 'entrance'),
    },
    {
      group_id: 'career',
      group_title: 'TN & Central Career / Competitive Exams',
      group_title_ta: 'போட்டி மற்றும் அரசுத் தேர்வுகள் (TNPSC / UPSC / Banking / SSC / Police / TRB)',
      items: all.filter((t) => !t.is_adhoc && resolveLevelDomain(t.key) === 'career'),
    },
  ];
  if (customItems.length > 0) {
    groups.push({
      group_id: 'custom',
      group_title: 'Ad-Hoc & Special Admin Courses',
      group_title_ta: 'சிறப்பு & கூடுதல் பாடத்திட்டங்கள்',
      items: customItems,
    });
  }
  return groups;
}

module.exports = {
  SCHOOL_TERM_WINDOWS,
  COLLEGE_TERM_WINDOWS,
  COMPETITIVE_TERM_WINDOWS,
  resolveLevelDomain,
  getSyllabusUnitsForTrack,
  getExamPatternForTrack,
  buildAdaptiveTutOTemplate,
  getAllTracksGroupedForPicker,
};
