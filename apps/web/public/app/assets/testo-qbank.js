const NEET_QUESTIONS = [
  {
    subject_en: 'Biology - Botany', subject_ta: 'உயிரியல் - தாவரவியல்',
    q_en: 'Which pigment acts as the reaction center in Photosystem II (PS II)?',
    q_ta: 'ஒளித்தொகுதி II (PS II) இல் வினை மையமாக செயல்படும் நிறமி எது?',
    opts_en: { A: 'Chlorophyll a absorbing at 680 nm (P680)', B: 'Chlorophyll a absorbing at 700 nm (P700)', C: 'Carotenoids and Xanthophylls', D: 'Chlorophyll b and Phycobilins' },
    opts_ta: { A: '680 nm அலைநீளத்தை ஏற்கும் குளோரோபில் a (P680)', B: '700 nm அலைநீளத்தை ஏற்கும் குளோரோபில் a (P700)', C: 'கரோட்டினாய்டுகள் மற்றும் சாந்தோபில்கள்', D: 'குளோரோபில் b மற்றும் பைகோபிலின்கள்' },
    correct: 'A',
    exp_en: 'In PS II, reaction center is P680. In PS I, it is P700.',
    exp_ta: 'PS II இல் வினை மையம் P680 ஆகும். PS I இல் வினை மையம் P700 ஆகும்.'
  },
  {
    subject_en: 'Biology - Zoology', subject_ta: 'உயிரியல் - விலங்கியல்',
    q_en: 'Which enzyme is responsible for the conversion of inactive prothrombin into thrombin?',
    q_ta: 'செயலற்ற புரோத்ராம்பினை த்ராம்பினாக மாற்றும் என்சைம் எது?',
    opts_en: { A: 'Thrombokinase', B: 'Fibrinogen', C: 'Heparin', D: 'Plasmin' },
    opts_ta: { A: 'த்ரோம்போகைனேஸ் (Thrombokinase)', B: 'ஃபைப்ரினோஜன் (Fibrinogen)', C: 'ஹெப்பாரின் (Heparin)', D: 'பிளாஸ்மின் (Plasmin)' },
    correct: 'A',
    exp_en: 'Thrombokinase converts prothrombin into active thrombin in blood coagulation cascade.',
    exp_ta: 'இரத்தம் உறைதலின் போது த்ரோம்போகைனேஸ் புரோத்ராம்பினை த்ராம்பினாக மாற்றுகிறது.'
  },
  {
    subject_en: 'Physics', subject_ta: 'இயற்பியல்',
    q_en: 'What is the radius of the first orbit of Hydrogen atom (Bohr radius r1)?',
    q_ta: 'ஹைட்ரஜன் அணுவின் முதல் சுற்றப்பாதையின் ஆரம் (Bohr radius r1) என்ன?',
    opts_en: { A: '0.529 Å', B: '1.058 Å', C: '0.264 Å', D: '2.116 Å' },
    opts_ta: { A: '0.529 Å', B: '1.058 Å', C: '0.264 Å', D: '2.116 Å' },
    correct: 'A',
    exp_en: 'Bohr radius formula is rn = 0.529 * (n^2 / Z) Å. For n=1, Z=1, r1 = 0.529 Å.',
    exp_ta: 'போர் ஆரம் சூத்திரம் rn = 0.529 * (n^2 / Z) Å. n=1 மற்றும் Z=1 க்கு r1 = 0.529 Å ஆகும்.'
  },
  {
    subject_en: 'Chemistry', subject_ta: 'வேதியியல்',
    q_en: 'Which of the following exhibits maximum paramagnetism?',
    q_ta: 'பின்வருவனவற்றுள் அதிக பாரா காந்தத்தன்மை உடையது எது?',
    opts_en: { A: 'Fe2+ (Z=26)', B: 'Fe3+ (Z=26)', C: 'Cu2+ (Z=29)', D: 'Zn2+ (Z=30)' },
    opts_ta: { A: 'Fe2+ (Z=26)', B: 'Fe3+ (Z=26)', C: 'Cu2+ (Z=29)', D: 'Zn2+ (Z=30)' },
    correct: 'B',
    exp_en: 'Fe3+ has electronic configuration [Ar] 3d5 with 5 unpaired electrons, giving maximum paramagnetism.',
    exp_ta: 'Fe3+ அயனி [Ar] 3d5 அமைப்பைக் கொண்டு 5 தனித்த எலக்ட்ரான்களைக் கொண்டுள்ளதால் அதிக காந்தத்தன்மை உடையது.'
  },
  {
    subject_en: 'Biology - Genetics', subject_ta: 'உயிரியல் - மரபியல்',
    q_en: 'What is the phenotypic dihybrid test cross ratio?',
    q_ta: 'இருபண்புக் கலப்பின் சோதனை கலப்பு (Test Cross) புறத்தோற்ற விகிதம் என்ன?',
    opts_en: { A: '1 : 1 : 1 : 1', B: '9 : 3 : 3 : 1', C: '3 : 1', D: '9 : 7' },
    opts_ta: { A: '1 : 1 : 1 : 1', B: '9 : 3 : 3 : 1', C: '3 : 1', D: '9 : 7' },
    correct: 'A',
    exp_en: 'Dihybrid test cross (AaBb x aabb) yields 1:1:1:1 ratio.',
    exp_ta: 'இருபண்பு சோதனை கலப்பு விகிதம் 1:1:1:1 ஆகும்.'
  }
];

const TNPSC_QUESTIONS = [
  {
    subject_en: 'General Tamil', subject_ta: 'பொதுத்தமிழ் - இலக்கியம்',
    q_en: 'Who is the author of "Thirukkural" and how many chapters does it contain?',
    q_ta: '"திருக்குறள்" நூலின் ஆசிரியர் யார் மற்றும் அதில் உள்ள அதிகாரங்களின் எண்ணிக்கை எத்தனை?',
    opts_en: { A: 'Thiruvalluvar, 133 Chapters', B: 'Kambar, 120 Chapters', C: 'Avvaiyar, 100 Chapters', D: 'Bharathiyar, 133 Chapters' },
    opts_ta: { A: 'திருவள்ளுவர், 133 அதிகாரங்கள்', B: 'கம்பர், 120 அதிகாரங்கள்', C: 'ஔவையார், 100 அதிகாரங்கள்', D: 'பாரதியார், 133 அதிகாரங்கள்' },
    correct: 'A',
    exp_en: 'Thirukkural was authored by Thiruvalluvar with 133 chapters and 1330 couplets across 3 sections.',
    exp_ta: 'திருவள்ளுவர் இயற்றிய திருக்குறள் அறத்துப்பால், பொருட்பால், காமத்துப்பால் என்ற 3 பால்களையும் 133 அதிகாரங்களையும் கொண்டது.'
  },
  {
    subject_en: 'General Tamil - Grammar', subject_ta: 'பொதுத்தமிழ் - இலக்கணம்',
    q_en: 'What is the grammatical term for "கற்க கசடற" in Thirukkural?',
    q_ta: '"கசடற" என்ற சொல்லின் பொருள் மற்றும் பிரித்தெழுதுக:',
    opts_en: { A: 'கசடு + அற (குற்றமில்லாமல்)', B: 'கச + டற', C: 'கசடன் + அற', D: 'கசடு + உற' },
    opts_ta: { A: 'கசடு + அற (குற்றமில்லாமல்)', B: 'கச + டற', C: 'கசடன் + அற', D: 'கசடு + உற' },
    correct: 'A',
    exp_en: 'கசடு + அற = கசடற. பொருள்: குற்றம் நீங்க அல்லது பிழையில்லாமல்.',
    exp_ta: 'கசடு + அற = கசடற. இதன் பொருள் குற்றமில்லாமல் பிழையறக் கற்றல் ஆகும்.'
  },
  {
    subject_en: 'Aptitude & Mental Ability', subject_ta: 'கணிதம் & உளவியல்',
    q_en: 'Find the Simple Interest on ₹5,000 at 8% per annum for 3 years:',
    q_ta: 'அசல் ₹5,000-க்கு 8% ஆண்டு வட்டியில் 3 ஆண்டுகளுக்கு கிடைக்கும் தனிவட்டி என்ன?',
    opts_en: { A: '₹1,200', B: '₹1,000', C: '₹1,500', D: '₹800' },
    opts_ta: { A: '₹1,200', B: '₹1,000', C: '₹1,500', D: '₹800' },
    correct: 'A',
    exp_en: 'SI = (P * N * R) / 100 = (5000 * 3 * 8) / 100 = ₹1,200.',
    exp_ta: 'தனிவட்டி = (P * N * R) / 100 = (5000 * 3 * 8) / 100 = ₹1,200.'
  },
  {
    subject_en: 'Tamil Nadu History', subject_ta: 'தமிழ்நாடு வரலாறு',
    q_en: 'Who was the first woman freedom fighter to fight against the British East India Company?',
    q_ta: 'ஆங்கிலேய கிழக்கிந்திய கம்பெனியை எதிர்த்து ஆயுதம் ஏந்திப் போரிட்ட முதல் பெண் விடுதலைப் போராட்ட வீராங்கனை யார்?',
    opts_en: { A: 'Rani Velu Nachiyar', B: 'Jhansi Rani Lakshmi Bai', C: 'Kuyili', D: 'Anjalai Ammal' },
    opts_ta: { A: 'வீரமங்கை வேலு நாச்சியார் (சிவகங்கை)', B: 'ஜான்சி ராணி லட்சுமி பாய்', C: 'குயிலி', D: 'அஞ்சலை அம்மாள்' },
    correct: 'A',
    exp_en: 'Rani Velu Nachiyar of Sivaganga was the first queen in India to wage war against British in 1780.',
    exp_ta: '1780-ல் சிவகங்கை ராணி வேலு நாச்சியார் பிரிட்டிஷாரை எதிர்த்து போரிட்டு சிவகங்கையை மீட்டெடுத்தார்.'
  },
  {
    subject_en: 'Indian Constitution', subject_ta: 'இந்திய அரசியலமைப்பு',
    q_en: 'Which article of the Indian Constitution guarantees the "Right to Equality"?',
    q_ta: 'இந்திய அரசியலமைப்பின் எந்த உறுப்பு "சமத்துவ உரிமை"யை உறுதி செய்கிறது?',
    opts_en: { A: 'Article 14 - 18', B: 'Article 19 - 22', C: 'Article 23 - 24', D: 'Article 25 - 28' },
    opts_ta: { A: 'உறுப்பு 14 முதல் 18 வரை', B: 'உறுப்பு 19 முதல் 22 வரை', C: 'உறுப்பு 23 முதல் 24 வரை', D: 'உறுப்பு 25 முதல் 28 வரை' },
    correct: 'A',
    exp_en: 'Articles 14 to 18 of the Indian Constitution guarantee the fundamental Right to Equality.',
    exp_ta: 'இந்திய அரசியலமைப்பின் பகுதி 3-ல் உறுப்புகள் 14-18 வரை சட்டத்தின் முன் அனைவரும் சமம் என்பதை உறுதி செய்கிறது.'
  }
];

const SCHOOL_QUESTIONS = [
  {
    subject_en: '10th Mathematics', subject_ta: '10-ஆம் வகுப்பு கணிதம்',
    q_en: 'What is the Euclid Division Lemma statement for positive integers a and b?',
    q_ta: 'யூக்ளிடின் வகுத்தல் துணைத் தேற்றத்தின்படி a மற்றும் b மிகை முழுக்களுக்கு:',
    opts_en: { A: 'a = bq + r, where 0 <= r < b', B: 'a = bq - r, where r > b', C: 'a = b + qr', D: 'a = q/b + r' },
    opts_ta: { A: 'a = bq + r, இங்கு 0 <= r < b', B: 'a = bq - r, இங்கு r > b', C: 'a = b + qr', D: 'a = q/b + r' },
    correct: 'A',
    exp_en: 'Euclids Division Lemma: a = bq + r, 0 <= r < b.',
    exp_ta: 'யூக்ளிடின் வகுத்தல் துணைத் தேற்றம் a = bq + r (0 <= r < b).'
  },
  {
    subject_en: '10th Science - Physics', subject_ta: '10-ஆம் வகுப்பு அறிவியல்',
    q_en: 'Newton second law of motion gives the measure of:',
    q_ta: 'நியூட்டனின் இரண்டாம் இயக்க விதி எதனை அளவிட உதவுகிறது?',
    opts_en: { A: 'Force (F = ma)', B: 'Inertia', C: 'Acceleration only', D: 'Momentum only' },
    opts_ta: { A: 'விசை (Force F = ma)', B: 'நிலைமம்', C: 'முடுக்கம் மட்டும்', D: 'உந்தம் மட்டும்' },
    correct: 'A',
    exp_en: 'Newtons second law states that Force is proportional to rate of change of momentum (F = ma).',
    exp_ta: 'நியூட்டனின் 2-ம் விதி விசையின் விதியாகும் (F = ma).'
  }
];

const SKILLS_QUESTIONS = [
  {
    subject_en: 'Spoken English & Grammar', subject_ta: 'ஆங்கில உரையாடல் திறன்',
    q_en: 'Choose the correct sentence to answer an interviewer: "Tell me about yourself":',
    q_ta: 'நேர்காணலில் "Tell me about yourself" என்ற கேள்விக்கு சரியான ஆங்கில வாக்கியம் எது?',
    opts_en: { A: 'Myself Ramesh from Erode', B: 'I am Ramesh, an engineering graduate from Erode', C: 'I Ramesh Erode coming', D: 'Me is Ramesh from Erode' },
    opts_ta: { A: 'Myself Ramesh from Erode (தவறானது)', B: 'I am Ramesh, an engineering graduate from Erode (சரியானது)', C: 'I Ramesh Erode coming', D: 'Me is Ramesh from Erode' },
    correct: 'B',
    exp_en: '"Myself + Name" is grammatically incorrect reflexivity. Always say "I am [Name]" or "My name is [Name]".',
    exp_ta: 'நேர்காணலில் "Myself" என்று ஆரம்பிக்கக்கூடாது. "I am [Name]" அல்லது "My name is [Name]" என்பதே சரியான முறை.'
  },
  {
    subject_en: 'Python & AI Logic', subject_ta: 'கணினி & ஐடி புரோகிராமிங்',
    q_en: 'In Python, what is the output of `[x**2 for x in [1, 2, 3] if x > 1]`?',
    q_ta: 'பைத்தானில் `[x**2 for x in [1, 2, 3] if x > 1]` என்ற பட்டியலின் வெளியீடு என்ன?',
    opts_en: { A: '[4, 9]', B: '[1, 4, 9]', C: '[2, 3]', D: '[1, 4]' },
    opts_ta: { A: '[4, 9]', B: '[1, 4, 9]', C: '[2, 3]', D: '[1, 4]' },
    correct: 'A',
    exp_en: 'Only 2 and 3 are > 1. Their squares are 2**2 = 4 and 3**2 = 9. Output is [4, 9].',
    exp_ta: '1-ஐ விட அதிகமானவை 2 மற்றும் 3 மட்டுமே. அவற்றின் வர்க்கங்கள் 4 மற்றும் 9 ஆகும்.'
  }
];

const NEWS_QUESTIONS = [
  {
    subject_en: 'Tamil Nadu Current Affairs', subject_ta: 'தமிழ்நாடு நடப்பு நிகழ்வுகள்',
    q_en: 'Madurai High Court bench recently granted permission for lighting Deepam at which ancient temple hill?',
    q_ta: 'மதுரை உயர்நீதிமன்ற கிளை அண்மையில் எந்த புகழ்பெற்ற கோவில் மலையில் தீபம் ஏற்ற அனுமதி வழங்கியது?',
    opts_en: { A: 'Thiruparankundram Murugan Temple', B: 'Thiruvannamalai Annamalaiyar', C: 'Palani Murugan Temple', D: 'Swamimalai' },
    opts_ta: { A: 'திருப்பரங்குன்றம் முருகன் கோவில் மலை', B: 'திருவண்ணாமலை அண்ணாமலையார்', C: 'பழனி முருகன் கோவில்', D: 'சுவாமிமலை' },
    correct: 'A',
    exp_en: 'Madurai bench granted permission to light Karthigai Deepam at Thiruparankundram hill.',
    exp_ta: 'திருப்பரங்குன்றம் மலையில் கார்த்திகை தீபம் ஏற்ற உயர்நீதிமன்ற மதுரை கிளை அனுமதியளித்தது.'
  }
];
