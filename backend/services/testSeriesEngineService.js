const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { ensureEducationV4Tables, getIstDateIso } = require('./educationSchemaV4');
const { logStudyActivity, recordSubjectMastery } = require('./educationDashboardService');
const { resolveExamTrack, fetchMockQuestionsForTrack } = require('./waExamCoachingService');
const { awardStudentQuizXp } = require('./autoBotEngine');

let _seriesSeeded = false;

const SERIES_CATALOG_SEEDS = [
  {
    series_code: 'UPSC_PREFIT_DAILY_2027',
    track_key: 'upsc',
    series_type: 'prefit_daily',
    title_en: 'PREFIT Daily Prelims Series (NCERT + CA Integrated)',
    title_ta: 'PREFIT தினசரி முதல்நிலைத் தேர்வுத் தொடர்',
    description: 'Calendar-aligned daily tasks integrating Polity, Economy, Environment & IAS Parliament Prelim Bits.',
    items: [
      { test_number: 1, title_en: 'PREFIT Day 1: Constitutional Framework & Federalism', syllabus_scope: 'Historical Underpinnings, Preamble, Finance Commission & Centre-State Relations', book_references: ['Indian Polity · M. Laxmikanth Ch. 1–4', 'NCERT Class 11 Indian Constitution at Work Ch. 1'], duration_minutes: 20, question_count: 10, positive_mark: 2.0, negative_mark: 0.66, subject_filter: 'Polity' },
      { test_number: 2, title_en: 'PREFIT Day 2: Monetary Policy, RBI & Fiscal Deficit', syllabus_scope: 'Repo Rate, MPC, FRBM Act & Union Budget Classifications', book_references: ['NCERT Class 12 Introductory Macroeconomics Ch. 3 & 5', 'Class 11 Samacheer Economics Ch. 8'], duration_minutes: 20, question_count: 10, positive_mark: 2.0, negative_mark: 0.66, subject_filter: 'Economy' },
      { test_number: 3, title_en: 'PREFIT Day 3: Biodiversity, Ramsar Sites & Climate Treaties', syllabus_scope: 'Protected Areas, UNFCCC COP Milestones & Species Conservation', book_references: ['NCERT Class 12 Biology Ch. 15', 'Shankar IAS Environment Ch. 9'], duration_minutes: 20, question_count: 10, positive_mark: 2.0, negative_mark: 0.66, subject_filter: 'Science' },
    ],
  },
  {
    series_code: 'UPSC_PRESTORMING_WEEKLY_2027',
    track_key: 'upsc',
    series_type: 'prestorming_weekly',
    title_en: 'PRESTORMING Weekly Full-Length GS & CSAT Series',
    title_ta: 'PRESTORMING வாராந்திர முழுத் தேர்வுத் தொடர்',
    description: 'Full-syllabus UPSC Prelims + CSAT analytical simulation with Negative-Mark Leakage telemetry.',
    items: [
      { test_number: 1, title_en: 'Prestorming Mock 1: Polity + Economy + Current Affairs', syllabus_scope: 'Full Fundamental Rights, Parliament, Banking & CA Last 3 Months', book_references: ['NCERT Class 11–12 Polity & Economy', 'IAS Parliament Monthly Compilation'], duration_minutes: 45, question_count: 15, positive_mark: 2.0, negative_mark: 0.66, subject_filter: '' },
      { test_number: 2, title_en: 'Prestorming Mock 2: CSAT Comprehension & Quantitative Aptitude', syllabus_scope: 'Inference Passages, Number System, Syllogisms & Data Interpretation', book_references: ['UPSC CSAT Previous Papers (2018–2025)'], duration_minutes: 40, question_count: 10, positive_mark: 2.5, negative_mark: 0.83, subject_filter: 'Mathematics' },
    ],
  },
  {
    series_code: 'TNPSC_IM_TOP_STATE_2027',
    track_key: 'tnpsc_4',
    series_type: 'im_top_tnpsc',
    title_en: "I'M TOP TNPSC Series (Unit 8, Unit 9, Tamil & Samacheer)",
    title_ta: "I'M TOP TNPSC தேர்வுத் தொடர் (Unit 8, Unit 9 & சமச்சீர்)",
    description: 'Strict TNPSC Group 1/2/4 blueprint series citing exact Class 6–12 Samacheer Kalvi chapters.',
    items: [
      { test_number: 1, title_en: 'TNPSC Unit 8 Special: Sangam Era, Keezhadi & Thirukkural', syllabus_scope: 'Sangam Polity, Archaeological Excavations, Justice & Self-Respect Movements', book_references: ['Class 6 Term 3 Social Science Ch. 1', 'Class 11 History Vol 1 Ch. 5', 'Class 12 Ethics Ch. 4'], duration_minutes: 25, question_count: 10, positive_mark: 1.5, negative_mark: 0, subject_filter: 'TNPSC' },
      { test_number: 2, title_en: 'TNPSC Unit 9 Special: TN Development Admin & Social Justice', syllabus_scope: 'HDI Indicators, Welfare Schemes, E-Governance & Reservation Heritage', book_references: ['Class 10 Social Science Civics Ch. 1–2', 'Class 11 Political Science Vol 2 Ch. 14'], duration_minutes: 25, question_count: 10, positive_mark: 1.5, negative_mark: 0, subject_filter: '' },
      { test_number: 3, title_en: 'General Tamil Compulsory Eligibility & Aptitude (25 Marks)', syllabus_scope: 'இலக்கணம், திருக்குறள், பிரித்தெழுதுதல் & Percentage / HCF-LCM', book_references: ['Samacheer Class 6–10 Tamil & Mathematics'], duration_minutes: 25, question_count: 10, positive_mark: 1.5, negative_mark: 0, subject_filter: 'Tamil' },
    ],
  },
  {
    series_code: 'NEET_NTA_CONCEPT_2027',
    track_key: 'neet',
    series_type: 'nta_entrance',
    title_en: 'NTA NEET UG Line-by-Line NCERT & Assertion Series',
    title_ta: 'NEET UG NCERT வரிக்கு வரி & Assertion தேர்வுத் தொடர்',
    description: 'Exam-pattern +4 / -1 Botany, Zoology, Physics & Chemistry tests with NCERT line citations.',
    items: [
      { test_number: 1, title_en: 'NEET Cycle 1: Photosynthesis (C3/C4), Cell Cycle & Electrostatics', syllabus_scope: 'Plant Physiology C4 Cycle, Mitosis Checkpoints & Gauss Law', book_references: ['NCERT Class 11 Biology Ch. 10 & 13', 'NCERT Class 12 Physics Ch. 1'], duration_minutes: 25, question_count: 10, positive_mark: 4.0, negative_mark: 1.0, subject_filter: 'Biology' },
      { test_number: 2, title_en: 'NEET Cycle 2: Thermodynamics, Chemical Bonding & Organic Mechanisms', syllabus_scope: 'Hybridisation, VSEPR, First Law & SN1/SN2 Kinetics', book_references: ['NCERT Class 11 Chemistry Ch. 4 & 12'], duration_minutes: 25, question_count: 10, positive_mark: 4.0, negative_mark: 1.0, subject_filter: 'Chemistry' },
    ],
  },
  {
    series_code: 'JEE_NTA_MAIN_2027',
    track_key: 'jee',
    series_type: 'nta_entrance',
    title_en: 'JEE Main Conceptual + Numerical Value Sprint',
    title_ta: 'JEE Main கணிதம், இயற்பியல் & வேதியியல் தேர்வுத் தொடர்',
    description: 'Integer-type & analytical PCM problems modeled on NTA JEE Main shifts (+4 / -1).',
    items: [
      { test_number: 1, title_en: 'JEE PCM Sprint 1: Electrostatics, Quadratic Equations & Equilibrium', syllabus_scope: 'Roots & Discriminant, Gauss Flux & Ionic Equilibrium', book_references: ['NCERT Class 11 Maths Ch. 5', 'HC Verma Vol 2 Ch. 30'], duration_minutes: 30, question_count: 10, positive_mark: 4.0, negative_mark: 1.0, subject_filter: 'Physics' },
    ],
  },
  {
    series_code: 'SCHOOL_BOARD_BLUEPRINT_2027',
    track_key: 'class_10',
    series_type: 'board_blueprint',
    title_en: 'Samacheer & CBSE Board Chapter Blueprint Series',
    title_ta: 'சமச்சீர் & CBSE பொதுத் தேர்வு பாடவாரியான பயிற்சி',
    description: 'Full textbook chapter progression tests covering Maths, Science, Social & Languages.',
    items: [
      { test_number: 1, title_en: 'Chapter Blueprint 1: Relations, Quadratics & Optics / Electricity', syllabus_scope: 'Polynomials, Quadratic Discriminant, Snell Law & Ohm Law', book_references: ['Class 10 Samacheer Maths Ch. 1 & 3', 'Class 10 Science Ch. 2 & 4'], duration_minutes: 20, question_count: 10, positive_mark: 1.0, negative_mark: 0.0, subject_filter: 'Mathematics' },
      { test_number: 2, title_en: 'Chapter Blueprint 2: Nationalism in India, Tamil Culture & Grammar', syllabus_scope: 'Freedom Movement Dates, Constitutional Principles & இலக்கணம்', book_references: ['Class 10 Social Science History Ch. 7–8', 'Class 10 Tamil Unit 1'], duration_minutes: 20, question_count: 10, positive_mark: 1.0, negative_mark: 0.0, subject_filter: 'Science' },
    ],
  },
];

const SHANKAR_GRADE_QUESTIONS = [
  {
    uid: 'aisology_v4_upsc_polity_01',
    seq: 90001,
    subject: 'Polity',
    subject_code: 'POL',
    domain: 'Constitutional Governance',
    domain_code: 'CG',
    topic: 'Finance Commission',
    topic_code: 'FC',
    subtopic: 'Assertion-Reason & Articles',
    subtopic_code: 'AR',
    microtopic: 'Article 280',
    microtopic_code: 'A280',
    difficulty: 'Hard',
    exam_category: 'TNPSC / UPSC / Govt Exams',
    question_format: 'assertion_reason',
    question_text: 'Assertion (A): The recommendations made by the Finance Commission under Article 280 are strictly binding upon the Union Government.\nReason (R): Article 280 empowers the President of India to constitute a Finance Commission every five years.',
    question_text_ta: 'கூற்று (A): சரத்து 280-ன் கீழ் நிதி ஆணையம் வழங்கும் பரிந்துரைகள் மத்திய அரசை கட்டாயமாகக் கட்டுப்படுத்தும்.\nகாரணம் (R): குடியரசுத் தலைவர் ஐந்தாண்டுகளுக்கு ஒருமுறை நிதி ஆணையத்தை அமைக்கிறார்.',
    options: {
      A: 'Both A and R are true, and R is the correct explanation of A',
      B: 'Both A and R are true, but R is NOT the correct explanation of A',
      C: 'A is true, but R is false',
      D: 'A is false, but R is true',
    },
    correct_option: 'D',
    explanation: 'Recommendations of the Finance Commission are advisory in nature (not legally binding), though traditionally respected. Hence A is false while R is constitutionally true under Article 280.',
    explanation_ta: 'நிதி ஆணையப் பரிந்துரைகள் ஆலோசனைத் தன்மை கொண்டவை; சட்டப்படி கட்டாயமல்ல. எனவே A தவறு, R சரி.',
    book_source_ref: 'Indian Polity · Ch. Finance Commission · Class 12 Polity NCERT Ch. 5',
    pyq_year: 2024,
    pyq_exam: 'UPSC_CSE',
  },
  {
    uid: 'aisology_v4_tnpsc_unit8_01',
    seq: 90002,
    subject: 'TNPSC',
    subject_code: 'TNP',
    domain: 'TNPSC Unit 8',
    domain_code: 'U8',
    topic: 'Keezhadi & Sangam Archaeology',
    topic_code: 'KH',
    subtopic: 'Tamil-Brahmi Inscriptions',
    subtopic_code: 'TB',
    microtopic: 'Vaigai Urbanisation',
    microtopic_code: 'VU',
    difficulty: 'Medium',
    exam_category: 'TNPSC',
    question_format: 'statement_pair',
    question_text: 'Consider the following statements regarding Keezhadi Excavations:\nI. Keezhadi is situated along the Vaigai river basin in Sivagangai district.\nII. AMS radiocarbon dating places urban habitation layers around the 6th Century BCE.\nWhich of the statements given above is/are correct?',
    question_text_ta: 'கீழடி அகழ்வாராய்ச்சி தொடர்பான கூற்றுகளில் சரியானது எது?\nI. கீழடி சிவகங்கை மாவட்டத்தில் வைகை ஆற்றங்கரையில் அமைந்துள்ளது.\nII. கதிரியக்கக் கார்பன் சோதனை இதன் நகர நாகரிகத்தை கி.மு. 6-ஆம் நூற்றாண்டு எனக் காட்டுகிறது.',
    options: { A: 'I only', B: 'II only', C: 'Both I and II', D: 'Neither I nor II' },
    correct_option: 'C',
    explanation: 'Both statements are correct. Keezhadi excavations (Vaigai basin, Sivagangai) yielded Tamili scripts and industrial structures dated around 6th Century BCE.',
    explanation_ta: 'இரண்டு கூற்றுகளும் சரியானவை. கீழடி வைகை நதிக்கரையில் கி.மு. 6-ஆம் நூற்றாண்டு நாகரிகத்தை உறுதிப்படுத்துகிறது.',
    book_source_ref: 'Class 6 Samacheer Term 3 Social Science · Unit 1 & Class 11 Ethics',
    pyq_year: 2025,
    pyq_exam: 'TNPSC_G1',
  },
  {
    uid: 'aisology_v4_neet_bio_01',
    seq: 90003,
    subject: 'Biology',
    subject_code: 'BIO',
    domain: 'Plant Physiology',
    domain_code: 'PP',
    topic: 'C4 Hatch-Slack Pathway',
    topic_code: 'C4',
    subtopic: 'Kranz Anatomy',
    subtopic_code: 'KA',
    microtopic: 'PEPcase vs RuBisCO',
    microtopic_code: 'PR',
    difficulty: 'Medium',
    exam_category: 'NEET / JEE',
    question_format: 'assertion_reason',
    question_text: 'Assertion (A): In C4 plants, photorespiration does not occur significantly.\nReason (R): C4 plants possess a mechanism that increases CO2 concentration specifically at the enzyme site of RuBisCO in bundle sheath cells.',
    question_text_ta: 'கூற்று (A): C4 தாவரங்களில் ஒளிச்சுவாசம் குறிப்பிடத்தக்க அளவில் நடைபெறுவதில்லை.\nகாரணம் (R): கற்றை உறை செல்களில் RuBisCO நொதியின் அருகே CO2 செறிவு அதிகரிக்கப்படுகிறது.',
    options: {
      A: 'Both A and R are true, and R is the correct explanation of A',
      B: 'Both A and R are true, but R is NOT the correct explanation of A',
      C: 'A is true, but R is false',
      D: 'Both A and R are false',
    },
    correct_option: 'A',
    explanation: 'NCERT Class 11 Biology Ch. 13: Breakdown of C4 malic acid inside bundle sheath cells releases CO2 right around RuBisCO, preventing oxygenase activity (photorespiration).',
    explanation_ta: 'கற்றை உறை செல்களில் CO2 செறிவு அதிகரிப்பதால் RuBisCO ஆக்ஸிஜனேஸ் செயல்பாடு (ஒளிச்சுவாசம்) தடுக்கப்படுகிறது.',
    book_source_ref: 'NCERT Class 11 Biology · Ch. 13 Photosynthesis in Higher Plants',
    pyq_year: 2024,
    pyq_exam: 'NEET_UG',
  },
  {
    uid: 'aisology_v4_school_math_01',
    seq: 90004,
    subject: 'Mathematics',
    subject_code: 'MAT',
    domain: 'Algebra',
    domain_code: 'ALG',
    topic: 'Quadratic Equations',
    topic_code: 'QE',
    subtopic: 'Discriminant Value',
    subtopic_code: 'DV',
    microtopic: 'Numerical Answer',
    microtopic_code: 'NA',
    difficulty: 'Medium',
    exam_category: '10th',
    question_format: 'numerical',
    question_text: '[Numerical Practice] If the quadratic equation x^2 - 6x + k = 0 has real and equal roots, what is the integer value of k?',
    question_text_ta: '[கணக்கீட்டு வினா] x^2 - 6x + k = 0 என்ற இருபடிச் சமன்பாட்டிற்கு மெய் மற்றும் சம மூலங்கள் இருப்பின், k-ன் மதிப்பு என்ன?',
    options: { A: '6', B: '9', C: '12', D: '36' },
    correct_option: 'B',
    explanation: 'For equal roots, discriminant $b^2 - 4ac = 0 \\implies (-6)^2 - 4(1)(k) = 0 \\implies k = 9$.',
    explanation_ta: 'சம மூலங்களுக்கு $\\Delta = b^2 - 4ac = 0 \\implies 36 - 4k = 0 \\implies k = 9$.',
    book_source_ref: 'Class 10 Samacheer Mathematics Ch. 3 · NCERT Class 10 Maths Ch. 4',
    pyq_year: 2025,
    pyq_exam: 'CLASS_10_BOARD',
  },
  {
    uid: 'aisology_v5_neet_phy_photoelectric',
    seq: 90005,
    subject: 'Physics',
    subject_code: 'PHY',
    domain: 'Modern Physics',
    domain_code: 'MP',
    topic: 'Dual Nature of Radiation',
    topic_code: 'DN',
    subtopic: 'Einstein Photoelectric Equation',
    subtopic_code: 'PE',
    microtopic: 'Stopping Potential & Threshold',
    microtopic_code: 'SP',
    difficulty: 'Medium',
    exam_category: 'NEET / JEE',
    question_format: 'single_choice',
    question_text: 'According to Einstein’s photoelectric equation $K_{\\max} = h\\nu - \\phi_0$, what happens to the stopping potential if incident light frequency doubles while intensity stays constant?',
    question_text_ta: 'ஐன்ஸ்டீனின் ஒளிமின் சமன்பாடு $K_{\\max} = h\\nu - \\phi_0$ படி, ஒளியின் அதிர்வெண் இரட்டிப்பாகும்போது நிறுத்து மின்னழுத்தம் எவ்வாறு மாறும்?',
    options: { A: 'Decreases', B: 'More than doubles', C: 'Remains unchanged', D: 'Becomes zero' },
    correct_option: 'B',
    explanation: 'Since $eV_s = h\\nu - \\phi_0$, doubling frequency $\\nu$ with $\\phi_0 > 0$ yields $eV_s\' = 2h\\nu - \\phi_0 > 2(h\\nu - \\phi_0)$, so stopping potential more than doubles.',
    explanation_ta: '$eV_s = h\\nu - \\phi_0$ என்பதால் $\\nu$ இரட்டிப்பாகும்போது $V_s$ இருமடங்கை விட அதிகமாகும்.',
    book_source_ref: 'NCERT Class 12 Physics Ch. 11 · Dual Nature of Radiation & Matter',
    pyq_year: 2025,
    pyq_exam: 'NEET_UG',
  },
  {
    uid: 'aisology_v5_neet_chem_thermo',
    seq: 90006,
    subject: 'Chemistry',
    subject_code: 'CHE',
    domain: 'Physical Chemistry',
    domain_code: 'PC',
    topic: 'Chemical Thermodynamics',
    topic_code: 'TD',
    subtopic: 'Gibbs Free Energy',
    subtopic_code: 'GE',
    microtopic: 'Spontaneity Condition',
    microtopic_code: 'SC',
    difficulty: 'Easy',
    exam_category: 'NEET / JEE',
    question_format: 'single_choice',
    question_text: 'Under constant temperature and pressure, a reaction with $\\Delta H > 0$ and $\\Delta S > 0$ is spontaneous ($\\Delta G < 0$) at:',
    question_text_ta: '$\\Delta H > 0$ மற்றும் $\\Delta S > 0$ கொண்ட வினை எப்போது தன்னிச்சையாக ($\Delta G < 0$) நடைபெறும்?',
    options: { A: 'Low temperature', B: 'High temperature ($T > \\Delta H / \\Delta S$)', C: 'All temperatures', D: 'Never spontaneous' },
    correct_option: 'B',
    explanation: '$\\Delta G = \\Delta H - T\\Delta S$. When both $\\Delta H > 0$ and $\\Delta S > 0$, $\\Delta G < 0$ only when $T\\Delta S > \\Delta H$, i.e. high temperature.',
    explanation_ta: '$\\Delta G = \\Delta H - T\\Delta S$ படி அதிக வெப்பநிலையில் மட்டுமே $T\\Delta S > \\Delta H$ ஆகி வினை தன்னிச்சையாகும்.',
    book_source_ref: 'NCERT Class 11 Chemistry · Ch. 6 Thermodynamics',
    pyq_year: 2024,
    pyq_exam: 'NEET_UG',
  },
  {
    uid: 'aisology_v5_jee_math_integral',
    seq: 90007,
    subject: 'Mathematics',
    subject_code: 'MAT',
    domain: 'Calculus',
    domain_code: 'CAL',
    topic: 'Definite Integrals',
    topic_code: 'DI',
    subtopic: 'Integration by Parts',
    subtopic_code: 'IBP',
    microtopic: 'Standard Definite Value',
    microtopic_code: 'SDV',
    difficulty: 'Medium',
    exam_category: 'JEE Main',
    question_format: 'single_choice',
    question_text: 'Evaluate the definite integral: $\\int_0^1 x e^x\\,dx = ?$',
    question_text_ta: 'மதிப்பிடுக: $\\int_0^1 x e^x\\,dx = ?$',
    options: { A: '$e$', B: '$1$', C: '$e - 1$', D: '$0$' },
    correct_option: 'B',
    explanation: 'Using integration by parts, $\\int x e^x dx = (x - 1)e^x$. Evaluating from $0$ to $1$: $(1-1)e^1 - (0-1)e^0 = 0 - (-1) = 1$.',
    explanation_ta: 'பகுதித் தொகையிடல் மூலம் $[(x-1)e^x]_0^1 = 0 - (-1) = 1$.',
    book_source_ref: 'NCERT Class 12 Maths · Ch. 7 Integrals (JEE PYQ Pattern)',
    pyq_year: 2025,
    pyq_exam: 'JEE_MAIN',
  },
  {
    uid: 'aisology_v5_tnpsc_tamil_thirukkural',
    seq: 90008,
    subject: 'Tamil',
    subject_code: 'TAM',
    domain: 'General Tamil & Unit 8',
    domain_code: 'GT',
    topic: 'Thirukkural Governance',
    topic_code: 'TK',
    subtopic: 'Nadu Nalan (Arasiyal)',
    subtopic_code: 'NN',
    microtopic: 'Five Elements of a Nation',
    microtopic_code: 'FES',
    difficulty: 'Easy',
    exam_category: 'TNPSC',
    question_format: 'single_choice',
    question_text: 'Which Adhikaram (Chapter) of Thirukkural enumerates absence of excessive disease, rich yield, wealth, joy and security as marks of an ideal state?',
    question_text_ta: '"பிணியின்மை செல்வம் விளைவின்பம் ஏமம் அணியென்ப நாட்டிற்கிவ் வைந்து" என்ற குறள் எந்த அதிகாரத்தில் இடம்பெற்றுள்ளது?',
    options: { A: 'இறைமாட்சி', B: 'நாடு (738)', C: 'அமைச்சு', D: 'கல்வி' },
    correct_option: 'B',
    explanation: 'Kural 738 in அதிகாரம் 74 (நாடு) identifies freedom from disease, wealth, harvest, joy, and security as the 5 ornaments of a prosperous nation.',
    explanation_ta: 'திருக்குறள் 738 (நாடு அதிகாரம்) ஒரு சிறந்த நாட்டின் 5 அணிகளைக் கூறுகிறது.',
    book_source_ref: 'Class 9 & 11 Samacheer Tamil · திருக்குறள் (TNPSC Group 2/4 PYQ)',
    pyq_year: 2024,
    pyq_exam: 'TNPSC_G4',
  },
  {
    uid: 'aisology_v5_tnpsc_unit9_hdi',
    seq: 90009,
    subject: 'TNPSC',
    subject_code: 'TNP',
    domain: 'TNPSC Unit 9',
    domain_code: 'U9',
    topic: 'Social Justice & Welfare',
    topic_code: 'SJ',
    subtopic: 'Mid-Day Meal Evolution',
    subtopic_code: 'MDM',
    microtopic: 'Justice Party to Dravidian Welfare',
    microtopic_code: 'JPD',
    difficulty: 'Medium',
    exam_category: 'TNPSC',
    question_format: 'single_choice',
    question_text: 'Who first introduced free mid-day meals in Madras Corporation schools in 1920, laying the historical root for Tamil Nadu’s Nutritious Meal Scheme?',
    question_text_ta: '1920-இல் சென்னை மாநகராட்சிப் பள்ளிகளில் மதிய உணவுத் திட்டத்தை முதன்முதலில் அறிமுகப்படுத்தியவர் யார்?',
    options: { A: 'C. Natesa Mudaliar', B: 'Sir P. Theagaraya Chetty', C: 'K. Kamaraj', D: 'M.G. Ramachandran' },
    correct_option: 'B',
    explanation: 'Sir P. Theagaraya Chetty (Justice Party) launched free mid-day tiffin at Thousand Lights Corporation school in 1920; later scaled statewide by K. Kamaraj & MGR.',
    explanation_ta: 'சர் பி. தியாகராய செட்டியார் (நீதிக்கட்சி, 1920) ஆயிரம் விளக்குப் பள்ளியில் இத்திட்டத்தைத் தொடங்கினார்.',
    book_source_ref: 'Class 10 Samacheer Social Science Civics & Unit 9 TNPSC PYQ',
    pyq_year: 2024,
    pyq_exam: 'TNPSC_G2',
  },
  {
    uid: 'aisology_v5_class10_ohm',
    seq: 90010,
    subject: 'Science',
    subject_code: 'SCI',
    domain: 'Electricity',
    domain_code: 'EL',
    topic: 'Ohm Law & Circuits',
    topic_code: 'OL',
    subtopic: 'Parallel Resistance',
    subtopic_code: 'PR',
    microtopic: 'Equivalent Resistance',
    microtopic_code: 'ER',
    difficulty: 'Easy',
    exam_category: '10th',
    question_format: 'numerical',
    question_text: 'Two resistors of $4\\,\\Omega$ and $12\\,\\Omega$ are connected in parallel across a $12\\,\\text{V}$ battery. Find the equivalent resistance $R_{eq}$ and total current $I$.',
    question_text_ta: '$4\\,\\Omega$ மற்றும் $12\\,\\Omega$ மின்தடையாக்கிகள் பக்க இணைப்பில் $12\\,\\text{V}$ மின்கலத்துடன் இணைக்கப்பட்டால், தொகுபயன் மின்தடை மற்றும் மின்னோட்டம் என்ன?',
    options: { A: '$3\\,\\Omega,\\; 4\\,\\text{A}$', B: '$16\\,\\Omega,\\; 0.75\\,\\text{A}$', C: '$6\\,\\Omega,\\; 2\\,\\text{A}$', D: '$3\\,\\Omega,\\; 12\\,\\text{A}$' },
    correct_option: 'A',
    explanation: '$\\frac{1}{R_{eq}} = \\frac{1}{4} + \\frac{1}{12} = \\frac{4}{12} \\implies R_{eq} = 3\\,\\Omega$. By Ohm Law $I = V/R_{eq} = 12/3 = 4\\,\\text{A}$.',
    explanation_ta: 'பக்க இணைப்பில் $R_{eq} = 3\\,\\Omega$ மற்றும் $I = 12/3 = 4\\,\\text{A}$.',
    book_source_ref: 'Class 10 Samacheer Science Unit 4 Electricity · NCERT Ch. 12',
    pyq_year: 2025,
    pyq_exam: 'CLASS_10_BOARD',
  },
  {
    uid: 'aisology_v5_class12_math_det',
    seq: 90011,
    subject: 'Mathematics',
    subject_code: 'MAT',
    domain: 'Matrices & Determinants',
    domain_code: 'MD',
    topic: 'Singular Matrix',
    topic_code: 'SM',
    subtopic: 'Zero Determinant Condition',
    subtopic_code: 'ZD',
    microtopic: 'Board 2-Mark Objective',
    microtopic_code: 'BMO',
    difficulty: 'Easy',
    exam_category: '12th',
    question_format: 'single_choice',
    question_text: 'If matrix $A = \\begin{pmatrix} k & 6 \\\\ 2 & 3 \\end{pmatrix}$ is singular ($\\det(A) = 0$), then the value of $k$ is:',
    question_text_ta: '$A = \\begin{pmatrix} k & 6 \\\\ 2 & 3 \\end{pmatrix}$ ஒரு பூச்சியக் கோவை அணி எனில், $k$-ன் மதிப்பு என்ன?',
    options: { A: '2', B: '4', C: '9', D: '12' },
    correct_option: 'B',
    explanation: 'For a singular matrix, $3k - (6 \\times 2) = 0 \\implies 3k = 12 \\implies k = 4$.',
    explanation_ta: 'பூச்சியக் கோவை அணிக்கு $3k - 12 = 0 \\implies k = 4$.',
    book_source_ref: 'Class 12 Samacheer Mathematics Ch. 1 · NCERT Ch. 4',
    pyq_year: 2025,
    pyq_exam: 'CLASS_12_BOARD',
  },
];

async function ensureV4SeriesAndBankSeeded() {
  await ensureEducationV4Tables();
  if (_seriesSeeded) return;

  const todayIso = getIstDateIso(0);
  for (const ser of SERIES_CATALOG_SEEDS) {
    const sRes = await pool.query(
      `INSERT INTO public.edu_test_series (series_code, track_key, series_type, title_en, title_ta, description, total_tests, schedule_start)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date)
       ON CONFLICT (series_code) DO UPDATE SET
         title_en = EXCLUDED.title_en,
         title_ta = EXCLUDED.title_ta,
         description = EXCLUDED.description
       RETURNING id`,
      [ser.series_code, ser.track_key, ser.series_type, ser.title_en, ser.title_ta, ser.description, ser.items.length, todayIso]
    );
    const seriesId = sRes.rows[0].id;
    for (const item of ser.items) {
      await pool.query(
        `INSERT INTO public.edu_test_series_items (
           series_id, test_number, title_en, title_ta, syllabus_scope, book_references,
           unlock_date, duration_minutes, question_count, positive_mark, negative_mark, subject_filter
         ) VALUES ($1, $2, $3, $4, $5, $6::text[], $7::date, $8, $9, $10, $11, $12)
         ON CONFLICT (series_id, test_number) DO UPDATE SET
           title_en = EXCLUDED.title_en,
           syllabus_scope = EXCLUDED.syllabus_scope,
           book_references = EXCLUDED.book_references`,
        [
          seriesId,
          item.test_number,
          item.title_en,
          item.title_ta,
          item.syllabus_scope,
          item.book_references,
          todayIso,
          item.duration_minutes,
          item.question_count,
          item.positive_mark,
          item.negative_mark,
          item.subject_filter || '',
        ]
      ).catch(() => {});
    }
  }

  for (const q of SHANKAR_GRADE_QUESTIONS) {
    await pool.query(
      `INSERT INTO public.edu_question_bank (
         question_uid, sequence_number, subject, subject_code, domain, domain_code,
         topic, topic_code, subtopic, subtopic_code, microtopic, microtopic_code,
         difficulty, exam_category, question_format, question_text, question_text_ta,
         options, correct_option, explanation, explanation_ta, book_source_ref, pyq_year, pyq_exam
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20,$21,$22,$23,$24)
       ON CONFLICT (question_uid) DO UPDATE SET
         question_format = EXCLUDED.question_format,
         book_source_ref = EXCLUDED.book_source_ref,
         pyq_year = EXCLUDED.pyq_year,
         pyq_exam = EXCLUDED.pyq_exam`,
      [
        q.uid, q.seq, q.subject, q.subject_code, q.domain, q.domain_code,
        q.topic, q.topic_code, q.subtopic, q.subtopic_code, q.microtopic, q.microtopic_code,
        q.difficulty, q.exam_category, q.question_format, q.question_text, q.question_text_ta,
        JSON.stringify(q.options), q.correct_option, q.explanation, q.explanation_ta,
        q.book_source_ref, q.pyq_year, q.pyq_exam,
      ]
    ).catch(() => {});
  }

  _seriesSeeded = true;
}

async function getTestSeriesCatalog({ trackKey = '', phone = '' } = {}) {
  await ensureV4SeriesAndBankSeeded();
  const track = trackKey ? resolveExamTrack(trackKey) : null;
  const { clean10 } = normalizePhone(phone || '');

  const seriesRes = await pool.query(
    `SELECT * FROM public.edu_test_series ORDER BY created_at ASC`
  );
  const itemsRes = await pool.query(
    `SELECT * FROM public.edu_test_series_items ORDER BY test_number ASC`
  );
  let pastMap = new Map();
  if (clean10) {
    const rRes = await pool.query(
      `SELECT test_title, MAX(accuracy_percentage) AS best_acc, COUNT(*)::int AS attempts
       FROM public.tuto_student_test_results WHERE user_phone = $1 GROUP BY test_title`,
      [clean10]
    ).catch(() => ({ rows: [] }));
    pastMap = new Map(rRes.rows.map((r) => [r.test_title, r]));
  }

  const series = (seriesRes.rows || [])
    .filter((s) => !track || s.track_key === track.key || (track.key.startsWith('tnpsc') && s.track_key.startsWith('tnpsc')) || (/^class_/.test(track.key) && s.track_key === 'class_10'))
    .map((s) => {
      const items = (itemsRes.rows || [])
        .filter((it) => it.series_id === s.id)
        .map((it) => ({
          ...it,
          attempt_summary: pastMap.get(it.title_en) || null,
        }));
      return { ...s, items };
    });

  return { series: series.length ? series : seriesRes.rows.map((s) => ({ ...s, items: (itemsRes.rows || []).filter((it) => it.series_id === s.id) })) };
}

async function getPyqQuestions({ exam = '', year = '', subject = '', trackKey = 'class_10', board = 'TNSB', count = 10 } = {}) {
  await ensureV4SeriesAndBankSeeded();
  const limit = Math.max(1, Math.min(40, Number(count) || 10));
  const conds = [];
  const params = [];
  if (exam) {
    params.push(String(exam).toUpperCase());
    conds.push(`UPPER(COALESCE(pyq_exam, '')) = $${params.length}`);
  }
  if (year && Number(year)) {
    params.push(Number(year));
    conds.push(`pyq_year = $${params.length}`);
  }
  if (subject) {
    params.push(`%${subject}%`);
    conds.push(`subject ILIKE $${params.length}`);
  }
  params.push(limit);
  const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : `WHERE pyq_exam IS NOT NULL OR book_source_ref IS NOT NULL`;
  const r = await pool.query(
    `SELECT id, subject, difficulty, exam_category, question_format, question_text, question_text_ta,
            options, options_ta, correct_option, explanation, explanation_ta,
            COALESCE(book_source_ref, subject || ' · Core Reference Chapter') AS book_source_ref,
            pyq_year, pyq_exam
     FROM public.edu_question_bank
     ${whereSql}
     ORDER BY pyq_year DESC NULLS LAST, RANDOM()
     LIMIT $${params.length}`,
    params
  ).catch(() => ({ rows: [] }));

  if (r.rows.length > 0) return { questions: r.rows, source: 'pyq_bank' };
  const fb = await fetchMockQuestionsForTrack({ trackKey, board, subject, count: limit });
  return {
    questions: (fb.questions || []).map((q) => ({
      ...q,
      book_source_ref: q.book_source_ref || `${fb.track?.label || 'Course'} Core Chapter`,
    })),
    source: 'track_fallback',
  };
}

async function submitDetailedCbtTest({
  phone,
  userName = '',
  testTitle = 'AISOLOGY Structured CBT',
  trackKey = 'class_10',
  subject = 'General',
  positiveMark = 2.0,
  negativeMark = 0.66,
  answers = [],
} = {}) {
  await ensureV4SeriesAndBankSeeded();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit learner phone required');
  if (!Array.isArray(answers) || answers.length === 0) throw new Error('At least 1 question response required');

  const track = resolveExamTrack(trackKey);
  const pos = Number(positiveMark ?? track.marks_right ?? 1);
  const neg = Number(negativeMark ?? track.marks_wrong ?? 0);

  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  let totalTimeMs = 0;
  let negativeLost = 0;

  const logsToInsert = [];
  const subjBuckets = {};

  for (const item of answers) {
    const picked = String(item.picked_option || '').trim().toUpperCase();
    const correct = String(item.correct_option || '').trim().toUpperCase();
    const subj = String(item.subject || subject || 'General');
    const timeMs = Math.max(500, Math.min(600000, Number(item.time_spent_ms || 15000)));
    totalTimeMs += timeMs;

    if (!subjBuckets[subj]) subjBuckets[subj] = { att: 0, cor: 0 };

    let isCorrect = false;
    let delta = 0;
    if (!picked || picked === 'SKIP') {
      skippedCount++;
    } else if (picked === correct) {
      correctCount++;
      isCorrect = true;
      delta = pos;
      subjBuckets[subj].att++;
      subjBuckets[subj].cor++;
    } else {
      wrongCount++;
      delta = -neg;
      negativeLost += neg;
      subjBuckets[subj].att++;
    }

    logsToInsert.push({
      question_id: String(item.question_id || `q_${logsToInsert.length}`),
      subject: subj,
      picked_option: picked || null,
      correct_option: correct || null,
      is_correct: isCorrect,
      time_spent_ms: timeMs,
      changed_answer: Boolean(item.changed_answer),
      marks_delta: Number(delta.toFixed(2)),
      question_text: item.question_text || '',
      explanation: item.explanation || '',
      book_source_ref: item.book_source_ref || '',
    });
  }

  const totalQs = answers.length;
  const netScore = Number((correctCount * pos - wrongCount * neg).toFixed(2));
  const accuracy = Number(((correctCount / Math.max(1, totalQs)) * 100).toFixed(1));
  const xpEarned = Math.max(20, Math.round(correctCount * 15 + 20));
  const timeSecs = Math.max(10, Math.round(totalTimeMs / 1000));

  const resIns = await pool.query(
    `INSERT INTO public.tuto_student_test_results (
       user_phone, user_name, test_title, category, subject,
       total_questions, correct_count, wrong_count, skipped_count,
       score, accuracy_percentage, time_spent_seconds
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING *`,
    [clean10, userName || 'Learner', testTitle, track.key, subject, totalQs, correctCount, wrongCount, skippedCount, Math.round(netScore), accuracy, timeSecs]
  );
  const testResultId = resIns.rows[0].id;
  const dueTodayIso = getIstDateIso(0);

  for (const log of logsToInsert) {
    await pool.query(
      `INSERT INTO public.edu_test_question_logs (
         test_result_id, user_phone, question_id, subject, picked_option,
         correct_option, is_correct, time_spent_ms, changed_answer, marks_delta
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [testResultId, clean10, log.question_id, log.subject, log.picked_option, log.correct_option, log.is_correct, log.time_spent_ms, log.changed_answer, log.marks_delta]
    );

    if (log.picked_option && !log.is_correct && log.question_text) {
      await pool.query(
        `INSERT INTO public.edu_revision_queue (
           user_phone, item_kind, ref_id, subject, front_text, back_text,
           source_ref, interval_days, next_due_date
         ) VALUES ($1, 'wrong_mcq', $2, $3, $4, $5, $6, 1, $7::date)
         ON CONFLICT (user_phone, item_kind, ref_id) DO UPDATE SET
           interval_days = 1, next_due_date = EXCLUDED.next_due_date, updated_at = NOW()`,
        [
          clean10,
          log.question_id.slice(0, 120),
          log.subject,
          log.question_text,
          `Correct: ${log.correct_option} | ${log.explanation || 'Review explanation & concept.'}`,
          log.book_source_ref || `${log.subject} Textbook Chapter`,
          dueTodayIso,
        ]
      ).catch(() => {});
    }
  }

  for (const [subjName, bucket] of Object.entries(subjBuckets)) {
    if (bucket.att > 0) {
      await recordSubjectMastery({
        phone: clean10,
        trackKey: track.key,
        subject: subjName,
        totalQuestions: bucket.att,
        correctCount: bucket.cor,
      });
    }
  }
  await Promise.all([
    awardStudentQuizXp(clean10, xpEarned).catch(() => {}),
    logStudyActivity({ phone: clean10, minutes: Math.max(5, Math.ceil(timeSecs / 60)), tests: 1, xp: xpEarned }).catch(() => {}),
  ]);

  return {
    result: resIns.rows[0],
    net_score: netScore,
    negative_marks_lost: Number(negativeLost.toFixed(2)),
    avg_seconds_per_q: Number((timeSecs / Math.max(1, totalQs)).toFixed(1)),
    wrong_queued_for_revision: logsToInsert.filter((l) => l.picked_option && !l.is_correct).length,
    xp_earned: xpEarned,
  };
}

async function getPsychometricAnalytics(rawPhone) {
  await ensureV4SeriesAndBankSeeded();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return null;

  const [aggRes, subjRes] = await Promise.all([
    pool.query(
      `SELECT
         COUNT(*)::int AS total_logged,
         COUNT(*) FILTER (WHERE is_correct)::int AS correct_cnt,
         COUNT(*) FILTER (WHERE picked_option IS NOT NULL AND NOT is_correct)::int AS wrong_cnt,
         COALESCE(AVG(time_spent_ms), 0) AS avg_time_ms,
         COALESCE(SUM(CASE WHEN marks_delta < 0 THEN ABS(marks_delta) ELSE 0 END), 0) AS negative_lost,
         COUNT(*) FILTER (WHERE changed_answer AND is_correct)::int AS changed_right,
         COUNT(*) FILTER (WHERE changed_answer AND NOT is_correct)::int AS changed_wrong,
         COUNT(*) FILTER (WHERE time_spent_ms < 10000 AND NOT is_correct AND picked_option IS NOT NULL)::int AS rushed_errors
       FROM public.edu_test_question_logs WHERE user_phone = $1`,
      [clean10]
    ),
    pool.query(
      `SELECT subject,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE is_correct)::int AS correct,
              COALESCE(AVG(time_spent_ms), 0) AS avg_ms,
              COALESCE(SUM(CASE WHEN marks_delta < 0 THEN ABS(marks_delta) ELSE 0 END), 0) AS neg_lost
       FROM public.edu_test_question_logs WHERE user_phone = $1
       GROUP BY subject ORDER BY total DESC`,
      [clean10]
    ),
  ]);

  const a = aggRes.rows[0] || {};
  const total = Number(a.total_logged || 0);
  const accPct = total > 0 ? Number(((Number(a.correct_cnt || 0) / total) * 100).toFixed(1)) : 0;

  return {
    summary: {
      total_questions_logged: total,
      overall_accuracy_pct: accPct,
      avg_seconds_per_question: Number((Number(a.avg_time_ms || 0) / 1000).toFixed(1)),
      negative_marks_lost: Number(Number(a.negative_lost || 0).toFixed(2)),
      rushed_wrong_count: Number(a.rushed_errors || 0),
      changed_right_count: Number(a.changed_right || 0),
      changed_wrong_count: Number(a.changed_wrong || 0),
    },
    by_subject: (subjRes.rows || []).map((s) => ({
      subject: s.subject,
      total: Number(s.total),
      correct: Number(s.correct),
      accuracy_pct: s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0,
      avg_seconds: Number((Number(s.avg_ms || 0) / 1000).toFixed(1)),
      negative_lost: Number(Number(s.neg_lost || 0).toFixed(2)),
    })),
  };
}

async function getDueRevisionItems(rawPhone) {
  await ensureV4SeriesAndBankSeeded();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return [];
  const todayIso = getIstDateIso(0);
  const res = await pool.query(
    `SELECT * FROM public.edu_revision_queue
     WHERE user_phone = $1 AND next_due_date <= $2::date
     ORDER BY next_due_date ASC, updated_at ASC LIMIT 25`,
    [clean10, todayIso]
  );
  if (res.rows.length > 0) return res.rows;

  // Fallback to all queued cards if nothing due specifically today
  const allRes = await pool.query(
    `SELECT * FROM public.edu_revision_queue WHERE user_phone = $1 ORDER BY next_due_date ASC LIMIT 20`,
    [clean10]
  );
  return allRes.rows || [];
}

async function submitRevisionReview({ phone, revisionId, quality = 'good' } = {}) {
  await ensureV4SeriesAndBankSeeded();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10 || !revisionId) throw new Error('phone and revision_id required');

  const cur = await pool.query(
    `SELECT * FROM public.edu_revision_queue WHERE id = $1 AND user_phone = $2`,
    [revisionId, clean10]
  );
  if (cur.rows.length === 0) throw new Error('Revision item not found');
  const row = cur.rows[0];

  let interval = Number(row.interval_days || 1);
  let ef = Number(row.ease_factor || 2.5);
  let reps = Number(row.repetitions || 0);

  if (quality === 'hard') {
    interval = 1;
    reps = 0;
    ef = Math.max(1.3, Number((ef - 0.2).toFixed(2)));
  } else if (quality === 'easy') {
    reps += 1;
    interval = reps === 1 ? 3 : Math.min(30, Math.round(interval * ef * 1.3));
    ef = Math.min(3.0, Number((ef + 0.15).toFixed(2)));
  } else {
    reps += 1;
    interval = reps === 1 ? 3 : reps === 2 ? 7 : Math.min(21, Math.round(interval * ef));
  }

  const nextDate = getIstDateIso(interval);
  const up = await pool.query(
    `UPDATE public.edu_revision_queue
     SET interval_days = $3, ease_factor = $4, repetitions = $5, next_due_date = $6::date, updated_at = NOW()
     WHERE id = $1 AND user_phone = $2
     RETURNING *`,
    [revisionId, clean10, interval, ef, reps, nextDate]
  );
  await logStudyActivity({ phone: clean10, minutes: 3, xp: 10 }).catch(() => {});
  return up.rows[0];
}

async function computeRealCohortAndCutoff({ trackKey = 'class_10', accuracyPct = 0, scorePct = null } = {}) {
  const effPct = Number(scorePct != null ? scorePct : accuracyPct) || 0;
  const cleanTrack = String(trackKey || 'class_10').toLowerCase();

  let cohortTotal = 0;
  let belowCount = 0;
  try {
    const agg = await pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE accuracy_percentage < $2)::int AS below
       FROM public.tuto_student_test_results
       WHERE ($1 = '' OR LOWER(category) = $1)`,
      [cleanTrack, effPct]
    );
    cohortTotal = Number(agg.rows[0]?.total || 0);
    belowCount = Number(agg.rows[0]?.below || 0);
  } catch {}

  const benchmarkPct = Math.min(99.2, Math.max(12, Number((22 + effPct * 0.76).toFixed(1))));
  const percentile =
    cohortTotal >= 5
      ? Number(Math.min(99.8, Math.max(5, (belowCount / cohortTotal) * 100)).toFixed(1))
      : cohortTotal > 0
        ? Number(((belowCount / cohortTotal) * 60 + benchmarkPct * 0.4).toFixed(1))
        : benchmarkPct;

  let band = 'Foundation Building Zone';
  let detail = `Accuracy ${effPct}% · Practice 5–10 daily PYQs & replay SM-2 mistakes to cross 80%.`;
  if (cleanTrack.includes('neet')) {
    const estScore720 = Math.round((effPct / 100) * 720);
    band = estScore720 >= 610 ? 'NEET Govt MBBS Safe Zone' : estScore720 >= 480 ? 'TN 7.5% / Mgmt Contender' : 'NCERT Revision Needed';
    detail = `Projected ~${estScore720}/720 · Focus NCERT Bio line-by-line & Chem Physics PYQs.`;
  } else if (cleanTrack.includes('jee')) {
    band = effPct >= 75 ? 'NIT / IIT Advanced Contender' : effPct >= 50 ? 'IIIT / State Counseling Contender' : 'Concept & Numerical Drill Needed';
    detail = `Score pace ${effPct}% · Reduce negative marking on numericals.`;
  } else if (cleanTrack.includes('tnpsc') || cleanTrack.includes('upsc')) {
    band = effPct >= 80 ? 'Top Rank / Interview Zone' : effPct >= 62 ? 'Mains / Next Stage Borderline' : 'Samacheer & Unit 8/9 Boost Needed';
    detail = `Accuracy ${effPct}% · Strengthen Thirukkural, Unit 8 & Polity Art. PYQs.`;
  } else if (cleanTrack.includes('class_12') || cleanTrack.includes('12')) {
    const estTnea = Number(((effPct / 100) * 200).toFixed(1));
    band = estTnea >= 185 ? 'Top Tier Anna Univ / TNEA Zone' : estTnea >= 155 ? 'Strong Engineering / Arts Cutoff' : 'Board Blueprint Drill Needed';
    detail = `Projected TNEA scale ~${estTnea}/200 · Master 2-mark & 5-mark textbook steps.`;
  } else {
    band = effPct >= 85 ? 'Distinction / Topper Cohort' : effPct >= 60 ? 'First Class Steady Track' : 'Core Concept Reinforcement';
    detail = `Score ${effPct}% · Complete daily TutO hours & replay SM-2 cards.`;
  }

  return {
    cohort_percentile: percentile,
    cohort_total: cohortTotal,
    cutoff_prediction: { band, detail, evaluated_pct: effPct },
  };
}

module.exports = {
  ensureV4SeriesAndBankSeeded,
  getTestSeriesCatalog,
  getPyqQuestions,
  submitDetailedCbtTest,
  getPsychometricAnalytics,
  getDueRevisionItems,
  submitRevisionReview,
  computeRealCohortAndCutoff,
};
