import type { QuestionType } from '../../generated/prisma/client.js';
import { countCorrect, isPlacement } from '../attempts/answer-check.js';
import { correctCountOf, hits, type Area, type Point } from '../attempts/hotspot.js';
import { scoreSession } from '../attempts/scoring.js';
import { judge, type GradingPolicy } from './grading-policy.js';

/**
 * Assessment grading (D135). Pure: the caller loads the attempt's frozen
 * questions and the saved answers. Reuses the calculation of
 * `scoring.ts` (partial credit, docs/05) with the organiser's rule (D138):
 * the total points are shared equally by the questions, a question gives
 * (correct picks ÷ correct options) of its share; wrong picks subtract nothing.
 */

export interface GradableQuestion {
  /** The question version frozen in the attempt (published questions never change, D53) */
  questionId: string;
  type: QuestionType;
  /** Option ids shown to the student (the frozen option order) */
  optionIds: readonly string[];
  /** Correct option ids of that same question version, by place for matching and ordering (D142) */
  correctOptionIds: readonly string[];
  /** The saved answer; empty when unanswered */
  selectedOptionIds: readonly string[];
  /** HOTSPOT only (D141): the frozen areas, and where the marker was put */
  correctAreas?: readonly Area[] | null;
  selectedPoint?: Point | null;
}

export interface GradedQuestion {
  questionId: string;
  /** Points, 2 decimals */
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
  /** Null without a pass mark */
  passed: boolean | null;
  /** Null without a grade scale */
  grade: string | null;
  questions: GradedQuestion[];
}

/**
 * Picks that are not options of the question, repeats, and picks above the
 * number of correct options are not counted (the answer API rejects them;
 * here they can only come from bad data, and grading must still finish).
 */
function foundCorrect(q: GradableQuestion): { found: number; answered: boolean } {
  if (q.correctAreas) return { found: q.selectedPoint && hits(q.selectedPoint, q.correctAreas) ? 1 : 0, answered: !!q.selectedPoint };
  const shown = new Set(q.optionIds);
  const picked = [...new Set(q.selectedOptionIds)].filter((id) => shown.has(id));
  if (picked.length === 0) return { found: 0, answered: false };
  if (picked.length > q.correctOptionIds.length) return { found: 0, answered: true };
  // Places count from the raw answer: dropping an empty one would shift the rest
  const answer = isPlacement(q.type) ? q.selectedOptionIds : picked;
  return { found: countCorrect(q.type, q.correctOptionIds, answer), answered: true };
}

export function gradeAssessment(questions: readonly GradableQuestion[], policy: GradingPolicy): AssessmentGrade {
  const picks = questions.map(foundCorrect);
  const session = scoreSession(
    questions.map((q, i) => ({
      correctCount: correctCountOf({ correctOptionIds: q.correctOptionIds, areas: q.correctAreas ?? null }),
      foundCorrect: picks[i]!.found,
    })),
    { totalPoints: policy.totalPoints, questionCount: questions.length },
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
    ...judge(session.score, policy),
    questions: graded,
  };
}
