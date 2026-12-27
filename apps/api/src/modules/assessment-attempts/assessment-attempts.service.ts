import { ConflictException, GoneException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { Prisma, type AssessmentAttemptStatus, type AssessmentStatus, type QuestionType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { ImagesService, imageSelect, type ImageView } from "../images/images.service.js";
import { effectiveAssessmentStatus } from "../assessments/assessment-codes.js";
import { answerSchema, correctIds, promptsOf, shuffle, shuffleOptions } from "../attempts/answer-check.js";
import { asAreas, asPoint, checkAnswer, correctCountOf, isAnswered, pointSchema, type Point } from "../attempts/hotspot.js";
import { GRACE_SECONDS } from "../attempts/attempts.service.js";
import { withCode } from "../questions/coded-error.js";
import { finalizeAttempt } from "../assessment-results/finalize.js";

export const startAttemptSchema = z.strictObject({ assessmentId: z.uuid() });
export type StartAttemptInput = z.infer<typeof startAttemptSchema>;

export const saveAnswerSchema = z.strictObject({
  /** The options chosen now (by place for matching and ordering, D142); an empty list clears the answer */
  selectedOptionIds: answerSchema,
  /** HOTSPOT only: where the marker is; null clears it (D141) */
  point: pointSchema.nullish(),
});
export type SaveAnswerInput = z.infer<typeof saveAnswerSchema>;

/** Late answers and submissions are taken this long after the deadline, for the network (as D76). */
export const ASSESSMENT_GRACE_MS = GRACE_SECONDS * 1000;

type Db = Prisma.TransactionClient | PrismaService;

/** One question as the student sees it: options in their own order, never the key. */
export interface AttemptQuestionView {
  position: number;
  questionId: string;
  /** The question's permanent number in the subject (D70) */
  number: number;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  /** How many options to pick (as Exam Simulation shows it, D27): not which */
  correctCount: number;
  /** Matching only: the left sides, one for each place (D142) */
  prompts?: string[];
  options: { id: string; text: string }[];
  selectedOptionIds: string[];
  selectedPoint: Point | null;
  answeredAt: Date | null;
}

export interface AssessmentAttemptView {
  id: string;
  assessment: { id: string; title: string; subjectName: string };
  status: AssessmentAttemptStatus;
  startedAt: Date;
  /** The server's deadline; the browser only counts down to it */
  deadlineAt: Date;
  finishedAt: Date | null;
  /** Lets the browser correct a slow clock */
  serverTime: Date;
  /** 0 once finished */
  remainingSeconds: number;
  questionCount: number;
  answeredCount: number;
  questions: AttemptQuestionView[];
}

export interface SavedAnswer {
  questionId: string;
  selectedOptionIds: string[];
  selectedPoint: Point | null;
  answeredAt: Date;
  serverTime: Date;
  remainingSeconds: number;
}

const attemptInclude = {
  assessment: {
    select: { id: true, title: true, status: true, startsAt: true, endsAt: true, subject: { select: { name: true } } },
  },
  questions: {
    orderBy: { position: "asc" },
    include: { question: { select: { position: true, type: true, text: true, image: { select: imageSelect }, options: { select: { id: true, text: true, position: true, prompt: true } } } } },
  },
} satisfies Prisma.AssessmentAttemptInclude;
/** What saving an answer checks before it looks at the question. */
const stateSelect = {
  id: true,
  status: true,
  deadlineAt: true,
  assessment: { select: { status: true } },
} satisfies Prisma.AssessmentAttemptSelect;
type AttemptState = Prisma.AssessmentAttemptGetPayload<{ select: typeof stateSelect }>;

type AttemptRow = Prisma.AssessmentAttemptGetPayload<{ include: typeof attemptInclude }>;

const attemptNotFound = () => withCode(NotFoundException, "Attempt not found", "ATTEMPT_NOT_FOUND");
const cancelled = () => withCode(GoneException, "This assessment was cancelled", "ASSESSMENT_CANCELLED");

/** Past the deadline and the network allowance: the attempt takes nothing more. */
export const isOverdue = (deadlineAt: Date, now: Date): boolean => now.getTime() > deadlineAt.getTime() + ASSESSMENT_GRACE_MS;

/**
 * The Assessment testing engine (D134). A participant (D133) starts one
 * attempt: a random set of the assessment's questions in random order, each
 * with its options in random order, frozen at start. Answers are saved one by
 * one as they are given; the attempt ends when the student submits or when its
 * deadline passes (expired: the saved answers stand). Only the server's clock
 * counts. The key is never sent while the attempt is open; grading and results
 * are separate (onFinished). Nothing here touches Exam Simulation, subject
 * access or points.
 */
@Injectable()
export class AssessmentAttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly images: ImagesService,
  ) {}

  /**
   * Starts the caller's attempt, or returns the one they have (also after it
   * ended): `created` tells which. Parallel starts make one attempt.
   */
  async start(userId: string, assessmentId: string, now = new Date()): Promise<{ created: boolean; attempt: AssessmentAttemptView }> {
    const participant = await this.prisma.assessmentParticipant.findUnique({
      where: { assessmentId_userId: { assessmentId, userId } },
      select: {
        id: true,
        startedAt: true,
        deadlineAt: true,
        attempt: { select: { id: true } },
        assessment: {
          select: {
            status: true,
            startsAt: true,
            endsAt: true,
            questionCount: true,
            subject: { select: { archivedAt: true, deletedAt: true } },
          },
        },
      },
    });
    if (!participant) throw withCode(NotFoundException, "Not a participant of this assessment", "NOT_A_PARTICIPANT");
    // Reconnecting: the same attempt, whatever its state
    if (participant.attempt) return { created: false, attempt: await this.view(userId, participant.attempt.id, now) };

    const assertStartable = (a: { status: AssessmentStatus; startsAt: Date; endsAt: Date }) => {
      const status = effectiveAssessmentStatus(a, now);
      if (status === "DRAFT") throw withCode(NotFoundException, "Assessment not found", "ASSESSMENT_NOT_FOUND");
      if (status === "CANCELLED") throw cancelled();
      if (participant.assessment.subject.archivedAt || participant.assessment.subject.deletedAt) {
        throw withCode(GoneException, "This assessment is no longer available", "ASSESSMENT_UNAVAILABLE");
      }
      if (now < participant.startedAt || now < a.startsAt) {
        throw withCode(ConflictException, "The assessment has not started yet", "ASSESSMENT_NOT_STARTED");
      }
      if (now >= participant.deadlineAt) throw withCode(ConflictException, "Your time for this assessment is over", "TIME_UP");
    };
    assertStartable(participant.assessment);

    try {
      const id = await this.prisma.$transaction(
        async (tx) => {
          // Parallel starts of this participant wait here; the later one finds the first one's attempt
          await tx.$queryRaw`SELECT id FROM assessment_participants WHERE id = ${participant.id}::uuid FOR UPDATE`;
          const existing = await tx.assessmentAttempt.findUnique({ where: { participantId: participant.id }, select: { id: true } });
          if (existing) return { id: existing.id, created: false };
          // Waits for a cancellation in flight and sees its result
          const [locked] = await tx.$queryRaw<{ status: AssessmentStatus; starts_at: Date; ends_at: Date; question_count: number }[]>`
            SELECT status, starts_at, ends_at, question_count FROM assessments WHERE id = ${assessmentId}::uuid FOR SHARE`;
          if (!locked) throw attemptNotFound();
          assertStartable({ status: locked.status, startsAt: locked.starts_at, endsAt: locked.ends_at });

          // The pool frozen at publish (D132); a question deleted since is left out
          const pool = await tx.assessmentQuestion.findMany({
            where: { assessmentId, question: { deletedAt: null } },
            select: { questionId: true },
          });
          const ids = shuffle(pool.map((p) => p.questionId)).slice(0, locked.question_count);
          const questions = await tx.question.findMany({
            where: { id: { in: ids } },
            select: { id: true, type: true, hotspotAreas: true, options: { select: { id: true, position: true, isCorrect: true } } },
          });
          const byId = new Map(questions.map((q) => [q.id, q]));
          const picked = ids.map((id) => byId.get(id)!);
          if (picked.length === 0) throw withCode(ConflictException, "This assessment has no questions", "NO_QUESTIONS");

          const attempt = await tx.assessmentAttempt.create({
            data: {
              assessmentId,
              participantId: participant.id,
              userId,
              startedAt: now,
              deadlineAt: participant.deadlineAt,
              questionCount: picked.length,
            },
            select: { id: true },
          });
          await tx.assessmentAttemptQuestion.createMany({
            data: picked.map((q, i) => ({
              attemptId: attempt.id,
              position: i + 1,
              questionId: q.id,
              optionOrder: shuffleOptions(q),
              correctOptionIds: correctIds(q.options),
              correctAreas: q.hotspotAreas ?? undefined,
            })),
          });
          return { id: attempt.id, created: true };
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
      return { created: id.created, attempt: await this.view(userId, id.id, now) };
    } catch (err) {
      // The unique participant_id caught a start that slipped past the lock
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const again = await this.prisma.assessmentAttempt.findUnique({ where: { participantId: participant.id }, select: { id: true } });
        if (again) return { created: false, attempt: await this.view(userId, again.id, now) };
      }
      throw err;
    }
  }

  /** The caller's attempt: questions in their order, options in theirs, their answers, never the key. */
  async view(userId: string, attemptId: string, now = new Date()): Promise<AssessmentAttemptView> {
    return toView(await this.load(userId, attemptId, now), now, this.images);
  }

  /**
   * Saves the answer to one question, replacing the previous one. Only while
   * the attempt is in progress and its deadline (plus the network allowance)
   * has not passed; the database checks the same.
   */
  async answer(userId: string, attemptId: string, questionId: string, input: SaveAnswerInput, now = new Date()): Promise<SavedAnswer> {
    const a = await this.loadState(userId, attemptId, now);
    assertOpen(a);
    // Only this question: an attempt saves an answer dozens of times
    const row = await this.prisma.assessmentAttemptQuestion.findUnique({
      where: { attemptId_questionId: { attemptId, questionId } },
      select: { optionOrder: true, correctOptionIds: true, correctAreas: true, question: { select: { type: true } } },
    });
    if (!row) throw withCode(NotFoundException, "Question is not in this attempt", "QUESTION_NOT_IN_ATTEMPT");
    checkAnswer({ type: row.question.type, optionIds: row.optionOrder, correctOptionIds: row.correctOptionIds, areas: asAreas(row.correctAreas) }, input);
    try {
      const saved = await this.prisma.assessmentAttemptQuestion.update({
        where: { attemptId_questionId: { attemptId, questionId } },
        data: { selectedOptionIds: input.selectedOptionIds, selectedPoint: input.point ?? Prisma.DbNull, answeredAt: now },
        select: { selectedOptionIds: true, selectedPoint: true, answeredAt: true },
      });
      return {
        questionId,
        selectedOptionIds: saved.selectedOptionIds,
        selectedPoint: asPoint(saved.selectedPoint),
        answeredAt: saved.answeredAt!,
        serverTime: now,
        remainingSeconds: remaining(a.deadlineAt, now),
      };
    } catch (err) {
      // The database refused: submitted or expired in the meantime
      assertOpen(await this.loadState(userId, attemptId, now));
      throw err;
    }
  }

  /**
   * Hands the attempt in. Repeating it returns the same finished attempt.
   * After the deadline (plus the network allowance) it expires instead.
   */
  async submit(userId: string, attemptId: string, now = new Date()): Promise<AssessmentAttemptView> {
    const a = await this.loadState(userId, attemptId, now);
    if (a.status !== "IN_PROGRESS") return this.view(userId, attemptId, now);
    if (a.assessment.status === "CANCELLED") throw cancelled();
    await this.prisma.$transaction(async (tx) => {
      const done = await tx.assessmentAttempt.updateMany({
        where: { id: attemptId, status: "IN_PROGRESS" },
        data: { status: "SUBMITTED", finishedAt: now },
      });
      // Another request submitted or expired it first
      if (done.count === 1) await this.onFinished(tx, attemptId);
    }, { timeout: 15_000 });
    return this.view(userId, attemptId, now);
  }

  /**
   * Closes every attempt whose deadline (plus the network allowance) has
   * passed, as EXPIRED at its deadline, with the answers saved so far. No
   * background job (as D132): called before an attempt is read or changed, and
   * by whoever reads results. Returns the ids it closed.
   */
  async expireDue(filter: { attemptId?: string; assessmentId?: string; userId?: string } = {}, now = new Date()): Promise<string[]> {
    const cutoff = new Date(now.getTime() - ASSESSMENT_GRACE_MS);
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        UPDATE assessment_attempts SET status = 'EXPIRED', finished_at = deadline_at
        WHERE status = 'IN_PROGRESS' AND deadline_at < ${cutoff}
          AND (${filter.attemptId ?? null}::uuid IS NULL OR id = ${filter.attemptId ?? null}::uuid)
          AND (${filter.assessmentId ?? null}::uuid IS NULL OR assessment_id = ${filter.assessmentId ?? null}::uuid)
          AND (${filter.userId ?? null}::uuid IS NULL OR user_id = ${filter.userId ?? null}::uuid)
        RETURNING id`;
      for (const r of rows) await this.onFinished(tx, r.id);
      return rows.map((r) => r.id);
    }, { timeout: 30_000 });
  }

  /**
   * Runs once per attempt, in the transaction that submitted or expired it:
   * grades it and stores the result (D135, idempotent).
   */
  protected async onFinished(tx: Db, attemptId: string): Promise<void> {
    await finalizeAttempt(tx, attemptId);
  }

  /** The caller's attempt, expired first when its time is over. Someone else's is not found. */
  private load(userId: string, attemptId: string, now: Date): Promise<AttemptRow> {
    return this.current(attemptId, now, () => this.prisma.assessmentAttempt.findFirst({ where: { id: attemptId, userId }, include: attemptInclude }));
  }

  /** Same as `load`, without the questions. */
  private loadState(userId: string, attemptId: string, now: Date): Promise<AttemptState> {
    return this.current(attemptId, now, () => this.prisma.assessmentAttempt.findFirst({ where: { id: attemptId, userId }, select: stateSelect }));
  }

  private async current<T extends AttemptState>(attemptId: string, now: Date, find: () => Promise<T | null>): Promise<T> {
    const a = await find();
    if (!a) throw attemptNotFound();
    if (a.status !== "IN_PROGRESS" || !isOverdue(a.deadlineAt, now)) return a;
    await this.expireDue({ attemptId }, now);
    return (await find())!;
  }
}

/** Refuses a change to a finished attempt or one of a cancelled assessment. */
function assertOpen(a: AttemptState): void {
  if (a.status === "SUBMITTED") throw withCode(ConflictException, "The attempt was already submitted", "ATTEMPT_SUBMITTED");
  if (a.status === "EXPIRED") throw withCode(ConflictException, "The time for this attempt is over", "ATTEMPT_EXPIRED");
  if (a.assessment.status === "CANCELLED") throw cancelled();
}

const remaining = (deadlineAt: Date, now: Date): number => Math.max(0, Math.floor((deadlineAt.getTime() - now.getTime()) / 1000));

function toView(a: AttemptRow, now: Date, images: ImagesService): AssessmentAttemptView {
  return {
    id: a.id,
    assessment: { id: a.assessment.id, title: a.assessment.title, subjectName: a.assessment.subject.name },
    status: a.status,
    startedAt: a.startedAt,
    deadlineAt: a.deadlineAt,
    finishedAt: a.finishedAt,
    serverTime: now,
    remainingSeconds: a.status === "IN_PROGRESS" ? remaining(a.deadlineAt, now) : 0,
    questionCount: a.questionCount,
    answeredCount: a.questions.filter((q) => isAnswered({ selectedOptionIds: q.selectedOptionIds, point: asPoint(q.selectedPoint) })).length,
    questions: a.questions.map((q) => {
      const text = new Map(q.question.options.map((o) => [o.id, o.text]));
      return {
        position: q.position,
        questionId: q.questionId,
        number: q.question.position,
        type: q.question.type,
        text: q.question.text,
        image: images.view(q.question.image),
        correctCount: correctCountOf({ correctOptionIds: q.correctOptionIds, areas: asAreas(q.correctAreas) }),
        prompts: promptsOf(q.question.type, q.question.options),
        options: q.optionOrder.map((id) => ({ id, text: text.get(id)! })),
        selectedOptionIds: q.selectedOptionIds,
        selectedPoint: asPoint(q.selectedPoint),
        answeredAt: q.answeredAt,
      };
    }),
  };
}
