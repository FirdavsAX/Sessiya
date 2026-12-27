import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { asAreas, asPoint } from '../attempts/hotspot.js';
import { policyOf } from './grading-policy.js';
import { gradeAssessment } from './grading.js';

type Tx = Prisma.TransactionClient;

/**
 * Grades a submitted or expired assessment attempt and stores its result
 * (D135). Runs on the backend in the transaction that finished the attempt
 * (the test engine's `onFinished` hook), and again from `gradePending` for any
 * finished attempt left without a result.
 *
 * Idempotent: an attempt that is still running or already has a result is
 * left alone, and the result's primary key (attempt_id) makes a parallel call
 * wait and then skip. The grade comes only from the attempt's frozen snapshot
 * (question version, shown options and their key) and the assessment's grading
 * rule, locked since the start (D138), so later question fixes (D53) never
 * change it. Returns true when this call wrote the result.
 */
export async function finalizeAttempt(tx: Tx, attemptId: string): Promise<boolean> {
  const attempt = await tx.assessmentAttempt.findUnique({
    where: { id: attemptId },
    select: {
      id: true,
      assessmentId: true,
      userId: true,
      status: true,
      result: { select: { attemptId: true } },
      assessment: { select: { totalPoints: true, passPoints: true, gradeScale: true } },
      questions: {
        orderBy: { position: 'asc' },
        select: { position: true, questionId: true, optionOrder: true, correctOptionIds: true, selectedOptionIds: true, correctAreas: true, selectedPoint: true, question: { select: { type: true } } },
      },
    },
  });
  if (!attempt || attempt.status === 'IN_PROGRESS' || attempt.result) return false;

  const grade = gradeAssessment(
    attempt.questions.map((q) => ({
      questionId: q.questionId,
      type: q.question.type,
      optionIds: q.optionOrder,
      correctOptionIds: q.correctOptionIds,
      selectedOptionIds: q.selectedOptionIds,
      correctAreas: asAreas(q.correctAreas),
      selectedPoint: asPoint(q.selectedPoint),
    })),
    policyOf(attempt.assessment),
  );
  const written = await tx.assessmentResult.createMany({
    data: [
      {
        attemptId: attempt.id,
        assessmentId: attempt.assessmentId,
        userId: attempt.userId,
        totalQuestions: grade.totalQuestions,
        correctCount: grade.correctCount,
        incorrectCount: grade.incorrectCount,
        unansweredCount: grade.unansweredCount,
        score: grade.score,
        maxScore: grade.maxScore,
        scorePercent: grade.scorePercent,
        passed: grade.passed,
        grade: grade.grade,
      },
    ],
    skipDuplicates: true,
  });
  if (written.count === 0) return false; // a parallel call graded it first
  if (grade.questions.length > 0) {
    await tx.assessmentResultQuestion.createMany({
      data: grade.questions.map((g, i) => ({
        attemptId: attempt.id,
        position: attempt.questions[i]!.position,
        assessmentId: attempt.assessmentId,
        questionId: g.questionId,
        score: g.score,
        isCorrect: g.isCorrect,
        answered: g.answered,
      })),
    });
  }
  return true;
}

/**
 * Grades finished attempts that have no result yet (of one assessment or one
 * user), each in its own transaction. A safety net for reads: normally the
 * result is written when the attempt finishes.
 */
export async function gradePending(
  prisma: PrismaService,
  where: { assessmentId?: string; userId?: string },
): Promise<number> {
  const pending = await prisma.assessmentAttempt.findMany({
    where: { ...where, status: { not: 'IN_PROGRESS' }, result: { is: null } },
    select: { id: true },
  });
  let graded = 0;
  for (const { id } of pending) {
    if (await prisma.$transaction((tx) => finalizeAttempt(tx, id))) graded++;
  }
  return graded;
}
