import { NextRequest, NextResponse } from 'next/server';
import { 
  generateBilingualQuestionsForTopic, 
  getExamMarkingScheme, 
  TestOQuestion 
} from '@/lib/testoQuestionEngine';

export const dynamic = 'force-dynamic';

// Pre-seeded high-yield APPA NEET Mock Test Questions
const APPA_NEET_SAMPLE_QUESTIONS: TestOQuestion[] = [
  {
    id: 'neet_11_bio_01',
    questionNumber: 1,
    sectionId: 'biology',
    sectionNameEn: 'Biology - Botany',
    sectionNameTa: 'உயிரியல் - தாவரவியல்',
    topicTitleEn: 'Plant Kingdom & Photosynthesis',
    topicTitleTa: 'தாவர உலகம் மற்றும் ஒளிச்சேர்க்கை',
    questionType: 'single_choice',
    difficulty: 'moderate',
    contentEn: 'Which pigment acts as the reaction center in Photosystem II (PS II)?',
    contentTa: 'ஒளித்தொகுதி II (PS II) இல் வினை மையமாக செயல்படும் நிறமி எது?',
    options: [
      { id: 'A', textEn: 'Chlorophyll a absorbing at 680 nm (P680)', textTa: '680 nm அலைநீளத்தை ஏற்கும் குளோரோபில் a (P680)' },
      { id: 'B', textEn: 'Chlorophyll a absorbing at 700 nm (P700)', textTa: '700 nm அலைநீளத்தை ஏற்கும் குளோரோபில் a (P700)' },
      { id: 'C', textEn: 'Carotenoids and Xanthophylls', textTa: 'கரோட்டினாய்டுகள் மற்றும் சாந்தோபில்கள்' },
      { id: 'D', textEn: 'Chlorophyll b and Phycobilins', textTa: 'குளோரோபில் b மற்றும் பைகோபிலின்கள்' }
    ],
    correctAnswer: 'A',
    solutionEn: 'In PS II, the reaction center chlorophyll a absorbs light at 680 nm, hence called P680. In PS I, it is P700.',
    solutionTa: 'PS II இல் வினை மையம் குளோரோபில் a 680 nm அலைநீளத்தை ஏற்பதால் P680 எனப்படுகிறது. PS I இல் இது P700 ஆகும்.',
    keyFormulaOrLaw: 'Z-scheme of Photosynthesis'
  },
  {
    id: 'neet_11_bio_02',
    questionNumber: 2,
    sectionId: 'biology',
    sectionNameEn: 'Biology - Zoology',
    sectionNameTa: 'உயிரியல் - விலங்கியல்',
    topicTitleEn: 'Human Physiology - Circulation',
    topicTitleTa: 'மனித உடலியங்கியல் - சுற்றோட்ட மண்டலம்',
    questionType: 'single_choice',
    difficulty: 'easy',
    contentEn: 'The pace maker of the human heart is:',
    contentTa: 'மனித இதயத்தின் இயற்கையான இதயத் துடிப்பு தொடக்கி (Pace Maker) எது?',
    options: [
      { id: 'A', textEn: 'Sino-atrial node (SAN)', textTa: 'சைனோ-ஆரிக்குலார் முடிச்சு (SAN)' },
      { id: 'B', textEn: 'Atrio-ventricular node (AVN)', textTa: 'ஆரிக்குலோ-வென்ட்ரிக்குலார் முடிச்சு (AVN)' },
      { id: 'C', textEn: 'Bundle of His', textTa: 'ஹிஸ் கற்றை (Bundle of His)' },
      { id: 'D', textEn: 'Purkinje fibers', textTa: 'பார்கின்ஜி இழைகள் (Purkinje fibers)' }
    ],
    correctAnswer: 'A',
    solutionEn: 'SAN generates action potentials at 70-75 times per minute and initiates rhythmic contractions.',
    solutionTa: 'SAN முடிச்சு நிமிடத்திற்கு 70-75 முறை மின் தூண்டல்களை உருவாக்கி இதயத் துடிப்பைத் தொடக்குகிறது.',
    keyFormulaOrLaw: 'Cardiac Pacemaker Mechanism'
  },
  {
    id: 'neet_11_chem_01',
    questionNumber: 3,
    sectionId: 'chemistry',
    sectionNameEn: 'Chemistry - Organic',
    sectionNameTa: 'வேதியியல் - கரிம வேதியியல்',
    topicTitleEn: 'Aldehydes & Ketones',
    topicTitleTa: 'ஆல்டிஹைடுகள் மற்றும் கீட்டோன்கள்',
    questionType: 'single_choice',
    difficulty: 'moderate',
    contentEn: 'Cannizzaro reaction is NOT given by which of the following compounds?',
    contentTa: 'பின்வருவனவற்றில் கான்னிசாரோ வினையை தராத சேர்மம் எது?',
    options: [
      { id: 'A', textEn: 'Acetaldehyde (CH3CHO)', textTa: 'அசிட்டால்டிஹைடு (CH3CHO)' },
      { id: 'B', textEn: 'Formaldehyde (HCHO)', textTa: 'பார்மால்டிஹைடு (HCHO)' },
      { id: 'C', textEn: 'Benzaldehyde (C6H5CHO)', textTa: 'பென்சால்டிஹைடு (C6H5CHO)' },
      { id: 'D', textEn: 'Trimethylacetaldehyde ((CH3)3CCHO)', textTa: 'ட்ரைமெத்தில்அசிட்டால்டிஹைடு ((CH3)3CCHO)' }
    ],
    correctAnswer: 'A',
    solutionEn: 'Cannizzaro reaction is shown only by aldehydes having NO alpha-hydrogen atoms. Acetaldehyde contains three alpha-hydrogens, so it undergoes Aldol condensation instead.',
    solutionTa: 'ஆல்பா ஹைட்ரஜன் இல்லாத ஆல்டிஹைடுகள் மட்டுமே கான்னிசாரோ வினையைத் தரும். அசிட்டால்டிஹைடில் 3 ஆல்பா ஹைட்ரஜன்கள் இருப்பதால் அது ஆல்டால் குறுக்க வினையில் ஈடுபடும்.',
    keyFormulaOrLaw: 'Disproportionation Redox of Aldehydes'
  },
  {
    id: 'neet_11_phys_01',
    questionNumber: 4,
    sectionId: 'physics',
    sectionNameEn: 'Physics - Mechanics',
    sectionNameTa: 'இயற்பியல் - இயக்கவியல்',
    topicTitleEn: 'Work, Power & Energy',
    topicTitleTa: 'வேலை, திறன் மற்றும் ஆற்றல்',
    questionType: 'single_choice',
    difficulty: 'moderate',
    contentEn: 'If the linear momentum of a body is increased by 50%, the percentage increase in its kinetic energy will be:',
    contentTa: 'ஒரு பொருளின் நேர்க்கோட்டு உந்தம் 50% அதிகரிக்கப்பட்டால், அதன் இயக்க ஆற்றலில் ஏற்படும் சதவீத அதிகரிப்பு என்ன?',
    options: [
      { id: 'A', textEn: '125%', textTa: '125%' },
      { id: 'B', textEn: '100%', textTa: '100%' },
      { id: 'C', textEn: '50%', textTa: '50%' },
      { id: 'D', textEn: '225%', textTa: '225%' }
    ],
    correctAnswer: 'A',
    solutionEn: 'KE = p^2 / (2m). New momentum p\' = 1.5p. New KE\' = (1.5p)^2 / (2m) = 2.25 KE. Increase = (2.25 - 1) * 100 = 125%.',
    solutionTa: 'இயக்க ஆற்றல் KE = p^2 / (2m). புதிய உந்தம் p\' = 1.5p. எனவே புதிய KE\' = 2.25 KE. அதிகரிப்பு சதவீதம் = (2.25 - 1) * 100 = 125%.',
    keyFormulaOrLaw: 'KE = p^2 / 2m'
  }
];

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') || '';
    const category = searchParams.get('category') || 'APPA_NEET';

    // ── Daily Hub Metadata & Capsules Endpoint ──
    if (type === 'daily_hub') {
      return NextResponse.json({
        success: true,
        date: new Date().toISOString().split('T')[0],
        streak_default: 4,
        coins_default: 250,
        thirukkural: {
          kural_no: 391,
          adhikaram: 'கல்வி (Education)',
          kural: 'கற்க கசடறக் கற்பவை கற்றபின்\nநிற்க அதற்குத் தக.',
          porul: 'பிழையில்லாமல் கற்க வேண்டிய நூல்களைக் கற்க வேண்டும்; கற்ற பிறகு, கற்ற கல்வியின் வழியில் உறுதியாக நிற்க வேண்டும்.',
          english: 'So learn that you may full and faultless reading gain, then in virtue of that learning steadfastly remain.',
          exam_context: 'TNPSC Group 4 & Group 2 பொதுத்தமிழ் பகுதியில் அதிகாரக் குறிப்பு மற்றும் சொற்பொருள் வினாக்களில் கேட்கப்படுகிறது.'
        },
        spoken_english: {
          word: 'Perseverance',
          phonetic: '/ˌpɜː.sɪˈvɪə.rəns/',
          tamil_meaning: 'விடாமுயற்சி',
          example_sentence: 'With steady perseverance, rural students can crack TNPSC and NEET with top ranks.'
        },
        upcoming_exams: [
          { name: 'TNPSC Group 4 2026', countdown_days: 74, posts: '7,300+ காலிப்பணியிடங்கள்' },
          { name: 'TNUSRB Police Constable', countdown_days: 92, posts: '4,500+ இடங்கள்' },
          { name: 'NTA NEET UG 2026', countdown_days: 165, posts: 'MBBS/BDS நுழைவுத் தேர்வு' }
        ]
      });
    }
    const subject = searchParams.get('subject') || 'ALL';
    const count = parseInt(searchParams.get('count') || '15', 10);

    const scheme = getExamMarkingScheme(category);

    let questions: any[] = [];

    if (category.toLowerCase().includes('neet')) {
      // Use pre-seeded curated NEET questions + dynamic bilingual questions
      const basePool = [...APPA_NEET_SAMPLE_QUESTIONS];
      const additional = generateBilingualQuestionsForTopic(
        'Human Physiology & Cellular Biology',
        'Biology',
        'neet',
        Math.max(0, count - basePool.length)
      );
      questions = [...basePool, ...additional].slice(0, count);
    } else {
      // TNPSC / General Studies
      questions = generateBilingualQuestionsForTopic(
        subject !== 'ALL' ? subject : 'Tamil Nadu History & Constitution',
        'General Studies',
        category,
        count
      );
    }

    // Format for consumption by frontend
    const formatted = questions.map((q, idx) => ({
      id: q.id || `q_${idx + 1}`,
      question_uid: q.id || `q_${idx + 1}`,
      sequence_number: idx + 1,
      subject: q.sectionNameEn || subject,
      subject_ta: q.sectionNameTa || 'பொது அறிவு',
      topic: q.topicTitleEn,
      topic_ta: q.topicTitleTa,
      difficulty: q.difficulty || 'Medium',
      exam_category: category,
      question_text: q.contentEn || q.question_text || '',
      question_text_ta: q.contentTa || q.question_text_ta || q.contentEn || '',
      options: {
        A: q.options[0]?.textEn || 'Option A',
        B: q.options[1]?.textEn || 'Option B',
        C: q.options[2]?.textEn || 'Option C',
        D: q.options[3]?.textEn || 'Option D',
      },
      options_ta: {
        A: q.options[0]?.textTa || q.options[0]?.textEn || 'விருப்பம் A',
        B: q.options[1]?.textTa || q.options[1]?.textEn || 'விருப்பம் B',
        C: q.options[2]?.textTa || q.options[2]?.textEn || 'விருப்பம் C',
        D: q.options[3]?.textTa || q.options[3]?.textEn || 'விருப்பம் D',
      },
      correct_option: q.correctAnswer || 'A',
      explanation: q.solutionEn || 'Standard curriculum verified.',
      explanation_ta: q.solutionTa || 'பாடத்திட்டத்தின்படி சரிபார்க்கப்பட்ட விடை விளக்கம்.',
      formula_or_law: q.keyFormulaOrLaw || ''
    }));

    return NextResponse.json({
      success: true,
      exam_title: category.includes('NEET') ? 'APPA NEET FREE ONLINE TEST 11' : `${category} மாதிரித் தேர்வு`,
      marking_scheme: scheme,
      count: formatted.length,
      questions: formatted
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Error generating test questions' },
      { status: 500 }
    );
  }
}
