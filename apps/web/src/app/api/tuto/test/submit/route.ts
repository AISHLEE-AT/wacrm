import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      student_name = 'Student',
      whatsapp_number = '',
      register_number = '',
      district = 'சென்னை',
      gender = '',
      board = '',
      school_name = '',
      test_title = 'Online Exam',
      category = 'APPA_NEET',
      total_questions = 0,
      correct_count = 0,
      wrong_count = 0,
      skipped_count = 0,
      time_spent_seconds = 0,
      answers_summary = {}
    } = body;

    // Calculate score based on marking scheme
    const isNeet = category.toLowerCase().includes('neet');
    const positiveMarks = isNeet ? 4.0 : 1.5;
    const negativeMarks = isNeet ? 1.0 : 0.0;

    const rawScore = (correct_count * positiveMarks) - (wrong_count * negativeMarks);
    const finalScore = Math.max(0, Math.round(rawScore * 100) / 100);
    const maxScore = total_questions * positiveMarks;

    const accuracy = total_questions > 0 
      ? Math.round((correct_count / (correct_count + wrong_count || 1)) * 1000) / 10 
      : 0;

    // Realistic rank simulation based on 8,500 test takers across Tamil Nadu
    const scoreRatio = maxScore > 0 ? finalScore / maxScore : 0;
    const stateRank = Math.max(1, Math.round((1 - scoreRatio) * 4500) + 1);
    const districtRank = Math.max(1, Math.round(stateRank / 38) + 1);

    const submissionRecord = {
      submission_id: `sub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      student: {
        name: student_name,
        whatsapp_number,
        register_number,
        district,
        gender,
        board,
        school_name
      },
      exam: {
        test_title,
        category,
        total_questions,
        max_marks: maxScore,
        positive_marks: positiveMarks,
        negative_marks: negativeMarks
      },
      performance: {
        correct_count,
        wrong_count,
        skipped_count,
        marks_scored: finalScore,
        negative_deducted: wrong_count * negativeMarks,
        accuracy_percent: accuracy,
        time_spent_seconds,
        state_rank: stateRank,
        district_rank: districtRank
      }
    };

    return NextResponse.json({
      success: true,
      message: 'Test submitted and evaluated successfully!',
      result: submissionRecord
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Error processing test submission' },
      { status: 500 }
    );
  }
}
