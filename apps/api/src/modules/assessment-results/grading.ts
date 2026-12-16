import { scoreSession } from '../attempts/scoring.js';

/**
 * Assessment grading (D135). Pure: the caller loads the attempt's frozen
 * questions and the saved answers. Reuses the exam result rules of
 * `scoring.ts` (partial credit, docs/05): every question is worth one point,
 * a question gives (correct picks ÷ correct options); wrong picks subtract
 * nothing. This is the Assessment result only, never competitive points.
 */

export interface GradableQuestion {
  /** The question version frozen in the attempt (published questions never change, D53) */
  questionId: string;
  /** Option ids shown to the student (the frozen option order) */
  optionIds: readonly string[];
  /** Correct option ids of that same question version */
  correctOptionIds: readonly string[];
  /** The saved answer; empty when unanswered */
  selectedOptionIds: readonly string[];
}

export interface GradedQuestion {
  questionId: string;
  /** 0..1, 2 decimals */
  score: number;
  isCorrect: boolean;
  answered: boolean;
}

export interface AssessmentGrade {
  totalQuestions: number;
  correctCount: number;
  /** Answered but not fully correct (partly correct included) */
  incorrectCount: number;
  unansweredCount: number;
  score: number;
  maxScore: number;
  scorePercent: number;
  questions: GradedQuestion[];
}

/**
 * Picks that are not options of the question, repeats, and picks above the
 * number of correct options are not counted (the answer API rejects them;
 * here they can only come from bad data, and grading must still finish).
 */
function foundCorrect(q: GradableQuestion): { found: number; answered: boolean } {
  const shown = new Set(q.optionIds);
  const picked = [...new Set(q.selectedOptionIds)].filter((id) => shown.has(id));
  if (picked.length === 0) return { found: 0, answered: false };
  if (picked.length > q.correctOptionIds.length) return { found: 0, answered: true };
  const correct = new Set(q.correctOptionIds);
  return { found: picked.filter((id) => correct.has(id)).length, answered: true };
}

export function gradeAssessment(questions: readonly GradableQuestion[]): AssessmentGrade {
  const picks = questions.map(foundCorrect);
  const session = scoreSession(
    questions.map((q, i) => ({ correctCount: q.correctOptionIds.length, foundCorrect: picks[i]!.found })),
    { totalPoints: questions.length, questionCount: questions.length },
  );
  const graded = questions.map((q, i) => ({
    questionId: q.questionId,
    score: session.questions[i]!.score,
    isCorrect: session.questions[i]!.isFullyCorrect,
    answered: picks[i]!.answered,
  }));
  const correctCount = graded.filter((g) => g.isCorrect).length;
  const unansweredCount = graded.filter((g) => !g.answered).length;
  return {
    totalQuestions: questions.length,
    correctCount,
    incorrectCount: questions.length - correctCount - unansweredCount,
    unansweredCount,
    score: session.score,
    maxScore: session.maxScore,
    scorePercent: session.scorePercent,
    questions: graded,
  };
}
