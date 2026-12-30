const { pool } = require('../db');
const { ensureEducationV4Tables, getIstDateIso, mapTrackToScope } = require('./educationSchemaV4');
const { askAiCascade } = require('./aiRouter');

let _caSeededDate = '';

function buildCuratedDailyItems(dateIso) {
  return [
    {
      feed_date: dateIso,
      scope: 'upsc',
      category_tag: 'Polity & Governance · Prelim Bits + Mains',
      title_en: 'Constitutional Provisions on Cooperative Federalism & Finance Commission Devolution',
      title_ta: 'கூட்டுறவு கூட்டாட்சி மற்றும் நிதி ஆணையப் பகிர்வு (Article 280)',
      prelim_bits_json: [
        'Article 280 mandates a Finance Commission every 5 years (or earlier) to recommend vertical & horizontal tax devolution.',
        'Recommendations of the Finance Commission are advisory in nature under Indian constitutional convention.',
        'Article 263 establishes the Inter-State Council to resolve center-state policy disputes.',
      ],
      mains_insights_json: {
        paper: 'GS Paper II · Federalism',
        context: 'States demand higher vertical share and predictable cess/surcharge integration into the divisible pool.',
        arguments: ['Equitable weightage for demographic performance & fiscal discipline.', 'Predictable GST compensation and capital grants for green transition.'],
        way_forward: 'Institutionalize permanent Inter-State Council secretariat and transparent tax-effort metrics.',
      },
      book_ref: 'Indian Polity (M. Laxmikanth) · Ch. Finance Commission & Centre-State Relations · Class 12 Polity Ch. 5',
      source_label: 'AISOLOGY Knowledge Feed (PIB / The Hindu Synthesis)',
    },
    {
      feed_date: dateIso,
      scope: 'tnpsc',
      category_tag: 'TNPSC Unit 8 & Unit 9 · Tamil Nadu Heritage & Development',
      title_en: 'Porunai & Keezhadi Excavations + Tamil Nadu Social Welfare Architecture',
      title_ta: 'கீழடி & பொருநை நாகரிகம் மற்றும் தமிழ்நாடு வளர்ச்சி நிர்வாகம் (Unit 8 & 9)',
      prelim_bits_json: [
        'Keezhadi (Sivagangai district, Vaigai river basin) carbon dating pushes urban Sangam literacy back to ~6th Century BCE.',
        'Tamil-Brahmi (Tamili) potsherds at Keezhadi and Sivagalai establish widespread literacy among common artisans.',
        'Unit 9 Link: Pudhumai Penn & Tamil Pudhalvan ₹1,000/month schemes boost Higher Education Gross Enrolment Ratio (GER > 49%).',
      ],
      mains_insights_json: {
        paper: 'TNPSC Group 1/2 Mains · Unit 8 & 9',
        context: 'Archaeological evidence corroborates secular Sangam literary references across trade, metallurgy, and civic planning.',
        arguments: ['Iron age continuity verified at Sivagalai, Adichanallur, and Korkai port heritage.', 'Link Thirukkural Chapter 74 (Naadu) on self-reliant state economy & water management.'],
        way_forward: 'Connect archaeological preservation with state school Samacheer museum outreach and STEM-humanities research.',
      },
      book_ref: 'Class 6 Term 3 Social Science Ch. 1 & Class 11 Ethics/History (Tamil Nadu Heritage) · Unit 8/9',
      source_label: 'TNPSC Unit 8/9 Daily Digest · TN Archaeology & Policy Note',
    },
    {
      feed_date: dateIso,
      scope: 'entrance',
      category_tag: 'NEET Biology & JEE Physics High-Yield Bite',
      title_en: 'NCERT C4 Pathway (Hatch-Slack Cycle) & Gauss Law Symmetry Shortcuts',
      title_ta: 'C4 தாவர சுழற்சி (NEET உயிரியல்) & காஸ் விதி குறுக்குவழி (JEE இயற்பியல்)',
      prelim_bits_json: [
        'Biology (NCERT Class 11 Ch. 13): Kranz anatomy minimizes photorespiration by concentrating CO2 around RuBisCO in bundle sheath cells.',
        'Primary CO2 acceptor in mesophyll cells is 3-carbon PEP catalyzed by PEPcase (lacks RuBisCO in C4 mesophyll).',
        'Physics: Electric flux through an enclosed surface depends strictly on enclosed charge q_in / epsilon_0, never on cavity shape.',
      ],
      mains_insights_json: {
        paper: 'NEET / JEE Concept Bridge',
        context: 'Over 65% of NEET Assertion-Reason traps test enzyme locations (PEPcase vs RuBisCO) and ATP count (30 ATP per glucose in C4 vs 18 in C3).',
        arguments: ['Memorize bundle-sheath thick walls impervious to gaseous exchange.', 'Check Gaussian surface symmetry (spherical, cylindrical, planar) before writing integral E·dA.'],
        way_forward: 'Solve 5 assertion-reason problems immediately in Today’s Practice to lock zero-mistake recall.',
      },
      book_ref: 'NCERT Class 11 Biology Ch. 13 (Photosynthesis) · NCERT Class 12 Physics Ch. 1',
      source_label: 'NTA NCERT Line-by-Line Tracker',
    },
    {
      feed_date: dateIso,
      scope: 'school',
      category_tag: 'School Formula, Concept & Daily Thirukkural',
      title_en: 'Quadratic Discriminant Nature of Roots + Daily Thirukkural Ethics',
      title_ta: 'இருபடிச் சமன்பாட்டின் மூலங்களின் தன்மை & தினமொரு திருக்குறள் (அதிகாரம் 40)',
      prelim_bits_json: [
        'Maths Concept: For ax^2 + bx + c = 0, discriminant D = b^2 - 4ac: D > 0 gives real & distinct roots; D = 0 real & equal; D < 0 no real roots.',
        'Science Recall: Ohm’s Law V = IR holds strictly at constant temperature (Ohmic conductors give linear V-I slope).',
        'Thirukkural #391: கற்க கசடறக் கற்பவை கற்றபின் நிற்க அதற்குத் தக — Learn faultlessly and live by what you learn.',
      ],
      mains_insights_json: {
        paper: 'Samacheer & CBSE Board Exam Blueprint',
        context: 'Board 5-mark & 2-mark answers award full step marks when you state formula, substitute units cleanly, and box final SI units.',
        arguments: ['Always draw neat ray/circuit diagrams in Physics and label focal length sign convention.', 'State units explicitly (Ohms, Volts, Amperes) to avoid half-mark deductions.'],
        way_forward: 'Complete today’s 5-mark derivation upload in the Writing Lab.',
      },
      book_ref: 'Class 10 Samacheer Maths Ch. 3 & Science Ch. 4 · CBSE Class 10 Maths Ch. 4',
      source_label: 'Samacheer & CBSE Scholar Digest',
    },
    {
      feed_date: dateIso,
      scope: 'primary',
      category_tag: 'Foundational Reading, Phonics & Number Magic',
      title_en: '5 Word Builder Flashcards + Mental Addition Split Strategy',
      title_ta: 'புதிய 5 சொற்கள் & எளிய மனக்கணக்கு உத்தி',
      prelim_bits_json: [
        'Phonics & Word Power: "Perseverance" (விடாமுயற்சி), "Hypothesis" (கருதுகோள்), "Resilient", "Symmetry", "Harmony".',
        'Mental Maths Trick: Add 48 + 37 easily by splitting -> (40 + 30) + (8 + 7) = 70 + 15 = 85.',
        'Nature Fact: Plants breathe in Carbon Dioxide during sunlight photosynthesis and release fresh Oxygen.',
      ],
      mains_insights_json: {
        paper: 'LKG–Class 5 Daily Guided Exercise',
        context: '15 minutes of daily loud reading + mental number splitting builds lasting fluency.',
        arguments: ['Read all 5 new words aloud twice in English and Tamil.', 'Practice 3 split additions without pencil before starting today’s quiz.'],
        way_forward: 'Tap Mark Complete after practicing aloud with a parent or guardian.',
      },
      book_ref: 'TNSB / CBSE Primary English Term 1 & Joyful Mathematics',
      source_label: 'AISOLOGY Foundational Tutor',
    },
  ];
}

async function seedCuratedFeedForDate(dateIso) {
  await ensureEducationV4Tables();
  const items = buildCuratedDailyItems(dateIso);
  for (const it of items) {
    await pool.query(
      `INSERT INTO public.edu_current_affairs_feed (
         feed_date, scope, category_tag, title_en, title_ta,
         prelim_bits_json, mains_insights_json, book_ref, source_label
       ) VALUES ($1::date, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)
       ON CONFLICT (feed_date, scope, category_tag, title_en) DO NOTHING`,
      [
        it.feed_date,
        it.scope,
        it.category_tag,
        it.title_en,
        it.title_ta,
        JSON.stringify(it.prelim_bits_json),
        JSON.stringify(it.mains_insights_json),
        it.book_ref,
        it.source_label,
      ]
    ).catch(() => {});
  }
  _caSeededDate = dateIso;
}

async function generateDailyCurrentAffairsForToday() {
  const todayIso = getIstDateIso(0);
  await ensureEducationV4Tables();
  const check = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM public.edu_current_affairs_feed WHERE feed_date = $1::date`,
    [todayIso]
  ).catch(() => ({ rows: [{ cnt: 0 }] }));

  if ((check.rows[0]?.cnt || 0) >= 4) {
    _caSeededDate = todayIso;
    return { date: todayIso, created: false, count: check.rows[0].cnt };
  }

  await seedCuratedFeedForDate(todayIso);

  // Best-effort AI enrichment for live UPSC/TNPSC current affairs article if API key is active
  if ((process.env.META_MODEL_API_KEY || process.env.GEMINI_API_KEY || '').trim()) {
    try {
      const prompt = `Generate 1 fresh educational Current Affairs brief for Indian Civil Services (UPSC + TNPSC Unit 8/9) dated ${todayIso}. Return strict JSON ONLY with keys: title_en, title_ta, category_tag, prelim_bits (array of 3 crisp facts), mains_paper, mains_context, way_forward, book_ref.`;
      const ai = await askAiCascade({
        prompt,
        systemPrompt: 'Return strictly valid JSON with no markdown fences.',
        deepReasoning: false,
      });
      const raw = String(ai?.reply || '').replace(/^```json|```$/gi, '').trim();
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.title_en && Array.isArray(parsed.prelim_bits)) {
          await pool.query(
            `INSERT INTO public.edu_current_affairs_feed (
               feed_date, scope, category_tag, title_en, title_ta,
               prelim_bits_json, mains_insights_json, book_ref, source_label
             ) VALUES ($1::date, 'upsc', $2, $3, $4, $5::jsonb, $6::jsonb, $7, 'AISOLOGY AI Daily CA Digest')
             ON CONFLICT (feed_date, scope, category_tag, title_en) DO NOTHING`,
            [
              todayIso,
              String(parsed.category_tag || 'Daily CA · Economy & Polity').slice(0, 64),
              String(parsed.title_en).slice(0, 300),
              String(parsed.title_ta || parsed.title_en).slice(0, 300),
              JSON.stringify(parsed.prelim_bits.slice(0, 4)),
              JSON.stringify({
                paper: parsed.mains_paper || 'GS Paper II / III',
                context: parsed.mains_context || '',
                arguments: parsed.prelim_bits.slice(0, 2),
                way_forward: parsed.way_forward || '',
              }),
              String(parsed.book_ref || 'NCERT & Samacheer Current Link').slice(0, 180),
            ]
          ).catch(() => {});
        }
      }
    } catch (_) {}
  }

  return { date: todayIso, created: true };
}

async function getDailyKnowledgeFeed({ trackKey = 'class_10', date = '', scope = '' } = {}) {
  const targetDate = date || getIstDateIso(0);
  if (_caSeededDate !== targetDate) {
    await seedCuratedFeedForDate(targetDate);
  }
  const effScope = scope || mapTrackToScope(trackKey);

  const scopesToInclude = effScope === 'upsc'
    ? ['upsc', 'tnpsc']
    : effScope === 'tnpsc'
      ? ['tnpsc', 'upsc', 'school']
      : effScope === 'entrance'
        ? ['entrance', 'school']
        : effScope === 'primary'
          ? ['primary']
          : ['school', 'tnpsc'];

  const [rowsRes, datesRes] = await Promise.all([
    pool.query(
      `SELECT * FROM public.edu_current_affairs_feed
       WHERE feed_date = $1::date AND scope = ANY($2::text[])
       ORDER BY CASE WHEN scope = $3 THEN 0 ELSE 1 END, created_at ASC`,
      [targetDate, scopesToInclude, effScope]
    ),
    pool.query(
      `SELECT DISTINCT feed_date::text AS feed_date FROM public.edu_current_affairs_feed
       ORDER BY feed_date DESC LIMIT 14`
    ).catch(() => ({ rows: [{ feed_date: targetDate }] })),
  ]);

  return {
    date: targetDate,
    scope: effScope,
    items: rowsRes.rows || [],
    available_dates: (datesRes.rows || []).map((r) => String(r.feed_date).slice(0, 10)),
  };
}

module.exports = {
  seedCuratedFeedForDate,
  generateDailyCurrentAffairsForToday,
  getDailyKnowledgeFeed,
};
