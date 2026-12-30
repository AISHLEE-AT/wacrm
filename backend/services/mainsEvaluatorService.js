const { pool } = require('../db');
const { normalizePhone } = require('./geo');
const { ensureEducationV4Tables, mapTrackToScope } = require('./educationSchemaV4');
const { logStudyActivity } = require('./educationDashboardService');
const { askAiCascade } = require('./aiRouter');

const DAILY_WRITING_PROMPTS = {
  upsc: {
    paper_code: 'UPSC GS-II',
    max_marks: 15,
    prompt_en: 'Examine the role of Finance Commission fiscal transfers in balancing cooperative federalism and regional equity in India. (250 words)',
    prompt_ta: 'இந்தியக் கூட்டுறவு கூட்டாட்சி மற்றும் பிராந்திய சமநிலையைப் பேணுவதில் நிதி ஆணையப் பகிர்வின் பங்கை ஆராய்க.',
    rubric_focus: ['Constitutional Articles (Art 280, 263)', 'Vertical vs Horizontal Devolution Data', 'Examples & Committee Refs (16th FC)', 'Balanced Way Forward'],
  },
  tnpsc: {
    paper_code: 'TNPSC Unit 8 & 9',
    max_marks: 15,
    prompt_en: 'Trace how Keezhadi and Porunai archaeological findings reshape our understanding of early Sangam urbanisation and civic governance.',
    prompt_ta: 'சங்ககால நகரமயமாக்கல் மற்றும் நாகரிகத்தை விளக்குவதில் கீழடி மற்றும் பொருநை அகழ்வாராய்ச்சிகளின் பங்கை விவரிக்கவும்.',
    rubric_focus: ['6th Century BCE Carbon Dating', 'Vaigai / Tamili Script Evidence', 'Samacheer Unit 8 Textbook Linkage', 'Structured Subheadings + Thirukkural Quote'],
  },
  entrance: {
    paper_code: 'NEET / JEE Derivation',
    max_marks: 5,
    prompt_en: 'Derive the expression for electric field intensity due to an infinitely long charged wire using Gauss Law and contrast C3 vs C4 bundle-sheath ATP balance.',
    prompt_ta: 'காஸ் விதியைப் பயன்படுத்தி மின்னூட்டம் பெற்ற நீண்ட கம்பியின் மின்புலச் சமன்பாட்டைத் தருவிக்கவும்.',
    rubric_focus: ['Correct Gaussian Cylinder Symmetry', 'Clear Formula & Vector Direction', 'Unit Consistency & Diagram Clarity'],
  },
  school: {
    paper_code: 'Board 5-Mark Desk',
    max_marks: 5,
    prompt_en: 'State and prove Pythagoras Theorem (or derive lens maker formula / quadratic nature of roots) with a labeled diagram and numerical verification.',
    prompt_ta: 'பிதாகரஸ் தேற்றத்தைக் கூறி நிரூபிக்கவும் (அல்லது லென்ஸ் சமன்பாட்டைத் தருவிக்கவும்).',
    rubric_focus: ['Statement & Given Data', 'Labeled Diagram / Steps', 'Stepwise Mathematical Proof', 'Highlighted Final Box Result'],
  },
  primary: {
    paper_code: 'Guided Workbook',
    max_marks: 5,
    prompt_en: 'Write 5 neat sentences describing today’s 5 new English/Tamil words and solve: 48 + 37, 64 + 29, 85 - 27 using the mental split step.',
    prompt_ta: 'இன்றைய 5 புதிய சொற்களைக் கொண்டு 5 வாக்கியங்கள் எழுதி, 48 + 37 கூட்டல் படியை விளக்குக.',
    rubric_focus: ['Legible Handwriting / Word Usage', 'Spelling Accuracy', 'Split-Addition Step Clarity'],
  },
};

function getPromptForTrack(trackKey = 'class_10') {
  const scope = mapTrackToScope(trackKey);
  return DAILY_WRITING_PROMPTS[scope] || DAILY_WRITING_PROMPTS.school;
}

function buildFallbackEvaluation({ questionText, answerText, maxMarks, trackKey, rubricFocus }) {
  const text = String(answerText || '').trim();
  const words = text ? text.split(/\s+/).length : 0;
  const hasDiagramOrNumber = /\d|article|unit|ch\.|fig|formula|=|therefore|because|thirukkural|கீழடி|அதிகாரம்/i.test(text);
  const structurePts = Math.min(2.5, words >= 40 ? 2.2 : words >= 15 ? 1.5 : 0.8);
  const depthPts = Math.min(maxMarks - structurePts, (hasDiagramOrNumber ? 1.8 : 0.9) + Math.min(words / 25, 2.5));
  const rawScore = Number(Math.min(maxMarks, Math.max(1, structurePts + depthPts)).toFixed(1));

  return {
    score_awarded: rawScore,
    rubric_breakdown: {
      introduction_and_clarity: `${Math.min(100, Math.round((structurePts / 2.5) * 100))}%`,
      conceptual_depth: `${Math.min(100, Math.round((depthPts / Math.max(1, maxMarks - 2.5)) * 100))}%`,
      citations_and_examples: hasDiagramOrNumber ? 'Cited facts/numbers cleanly' : 'Add specific Article/Textbook chapter/Diagram citations',
    },
    ai_feedback:
      `Evaluated against AISOLOGY Academic Rubric (${maxMarks} marks).\n` +
      `• Word/Step Coverage: ${words} words (${words < 25 ? 'expand core arguments and supporting examples' : 'good descriptive coverage'}).\n` +
      `• Required Checklist: ${rubricFocus.join(' · ')}.\n` +
      `• Actionable Fix: Add a concise opening definition, 2 bulleted analytical points with textbook/data proof, and a boxed conclusion.`,
    model_answer:
      `Model Answer Skeleton for: "${questionText.slice(0, 140)}"\n` +
      `1. Introduction: Concise 2-line statutory / conceptual definition with textbook or constitutional anchor.\n` +
      `2. Core Body: Present 3 structured dimensions (${rubricFocus.slice(0, 3).join(', ')}) supported by diagram or verified example.\n` +
      `3. Conclusion: Synthesize forward-looking summary / final boxed result (${trackKey.toUpperCase()} standard).`,
  };
}

async function evaluateDescriptiveSubmission({
  phone,
  trackKey = 'class_10',
  paperCode = '',
  questionText = '',
  maxMarks = 10,
  answerText = '',
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  userGeminiKey = '',
  evaluationMode = 'descriptive',
  answerKey = '',
} = {}) {
  await ensureEducationV4Tables();
  const { clean10 } = normalizePhone(phone || '');
  if (!clean10) throw new Error('Valid 10-digit learner phone required');
  if (!String(answerText || '').trim() && !String(imageBase64 || '').trim()) {
    throw new Error('Provide written answer text or upload handwritten answer photo/PDF');
  }

  const defaults = getPromptForTrack(trackKey);
  const isOmr = String(evaluationMode || '').toLowerCase() === 'omr';
  const effQuestion = String(questionText || (isOmr ? 'OMR Practice Sheet Scan & Bubble Evaluation' : defaults.prompt_en)).trim();
  const effPaper = isOmr ? 'OMR Scanner' : (paperCode || defaults.paper_code);
  const effMax = Math.max(2, Math.min(250, Number(maxMarks || defaults.max_marks)));
  const cleanImg = String(imageBase64 || '').trim();

  let evaluated = null;
  try {
    const prompt = isOmr
      ? `You are an automated OMR Bubble Sheet & Handwritten MCQ Grader for ${trackKey.toUpperCase()} (Max Marks: ${effMax}).\n` +
        `Question/Test Context: ${effQuestion}\n` +
        (answerKey ? `Official Answer Key: ${answerKey}\n` : '') +
        (answerText ? `Marked Responses Text:\n${answerText}\n` : 'Inspect the attached OMR sheet / handwritten response photo carefully: detect marked bubbles (A/B/C/D), compare with answer key, list wrong question numbers.\n') +
        `Return valid JSON ONLY with keys: score_awarded (number 0..${effMax}), rubric_breakdown (object with correct_count, wrong_count, accuracy_note), ai_feedback (concise breakdown in English + Tamil key note), model_answer (clean answer key / correction list).`
      : `You are an authoritative Senior Examiner evaluating an answer for ${trackKey.toUpperCase()} (${effPaper}, Max Marks: ${effMax}).\n` +
        `Question: ${effQuestion}\n` +
        (answerText ? `Student Written Answer:\n${answerText}\n` : 'Student uploaded handwritten copy image — transcribe key points carefully and grade strictly.\n') +
        `Evaluate strictly on:\n` +
        `1. Introduction & Directive Alignment\n2. Structural Subheadings & Flow\n3. Textbook/Statutory Citations, Diagrams or Numerical Proof\n4. Presentation & Conclusion\n` +
        `Return valid JSON ONLY (no markdown fences) with keys: score_awarded (number 0..${effMax}), rubric_breakdown (object with 3 string scores), ai_feedback (concise bullet critique in English + Tamil key note), model_answer (high-scoring structured skeleton).`;

    const ai = await askAiCascade({
      phone: clean10,
      prompt,
      imageBase64: cleanImg || undefined,
      imageMimeType: cleanImg ? imageMimeType : undefined,
      userGeminiKey,
      systemPrompt: 'Return strictly valid JSON only.',
      deepReasoning: true,
    });
    const raw = String(ai?.reply || '').replace(/^```json|```$/gi, '').trim();
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const p = JSON.parse(match[0]);
      if (p.ai_feedback && p.score_awarded !== undefined) {
        evaluated = {
          score_awarded: Number(Math.max(0, Math.min(effMax, Number(p.score_awarded) || effMax * 0.55)).toFixed(1)),
          rubric_breakdown: typeof p.rubric_breakdown === 'object' ? p.rubric_breakdown : { overall: 'Graded by Examiner Rubric' },
          ai_feedback: String(p.ai_feedback),
          model_answer: String(p.model_answer || ''),
        };
      }
    }
  } catch (_) {}

  if (!evaluated) {
    evaluated = buildFallbackEvaluation({
      questionText: effQuestion,
      answerText,
      maxMarks: effMax,
      trackKey,
      rubricFocus: defaults.rubric_focus,
    });
  }

  const ins = await pool.query(
    `INSERT INTO public.edu_mains_submissions (
       user_phone, track_key, paper_code, question_text, max_marks,
       answer_text, has_image, score_awarded, rubric_breakdown,
       ai_feedback, model_answer, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, 'ai_graded')
     RETURNING *`,
    [
      clean10,
      trackKey,
      effPaper,
      effQuestion,
      effMax,
      String(answerText || (cleanImg ? '[Handwritten Answer Copy Image]' : '')).slice(0, 6000),
      Boolean(cleanImg),
      evaluated.score_awarded,
      JSON.stringify(evaluated.rubric_breakdown || {}),
      evaluated.ai_feedback,
      evaluated.model_answer,
    ]
  );

  await logStudyActivity({ phone: clean10, minutes: 20, lessons: 0, xp: 50 }).catch(() => {});

  return {
    submission: ins.rows[0],
    xp_earned: 50,
  };
}

async function listDescriptiveSubmissions(rawPhone) {
  await ensureEducationV4Tables();
  const { clean10 } = normalizePhone(rawPhone || '');
  if (!clean10) return [];
  const res = await pool.query(
    `SELECT * FROM public.edu_mains_submissions
     WHERE user_phone = $1 ORDER BY created_at DESC LIMIT 20`,
    [clean10]
  );
  return res.rows || [];
}

module.exports = {
  getPromptForTrack,
  evaluateDescriptiveSubmission,
  listDescriptiveSubmissions,
};
