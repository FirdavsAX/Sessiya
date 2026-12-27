import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma, QuestionType } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ImagesService, imageSelect, type ImageView } from '../images/images.service.js';
import { hasSubjectAccess } from '../access/access.service.js';
import { bestStreak, scoreSession } from './scoring.js';
import { answerSchema, correctIds, promptsOf, shuffle, shuffleOptions } from './answer-check.js';
import { asAreas, asPoint, checkAnswer, correctCountOf, isAnswered, pointSchema, type AnswerKey, type Area, type Point } from './hotspot.js';

/**
 * Questions a Shadow may repeat: live ones, and ones a fix replaced since
 * (D53, the Shadow repeats its source as it was). A question an admin
 * archived or deleted is out of every new attempt, Shadow included.
 */
export const SHADOW_USABLE = {
  OR: [{ status: 'PUBLISHED' }, { status: 'ARCHIVED', deletedAt: null, replacedBy: { isNot: null } }],
} satisfies Prisma.QuestionWhereInput;

/** Late-submit allowance for the network (D76). */
export const GRACE_SECONDS = 15;
/** Endless serves this many new questions at a time (D116) */
export const ENDLESS_BATCH = 30;
/** ...and the next batch only this long per question of the last one after it (D116) */
export const ENDLESS_MS_PER_QUESTION = 3_000;

export const finishSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.uuid(),
        selectedOptionIds: answerSchema,
        /** HOTSPOT only: where the marker is (D141) */
        point: pointSchema.nullish(),
      }),
    )
    // Endless sends every answer in order, repeats included (D99)
    .max(10_000),
});
export type Finish = z.infer<typeof finishSchema>;

/** Copy of the settings at start; later subject changes never touch it. */
export interface AttemptConfig {
  totalPoints: number;
  passPercent?: number;
  timeLimitMinutes?: number;
  /** Practice: show right/wrong and the explanation after each answer (D79) */
  instantFeedback?: boolean;
  /** Shadow: the result it repeats, copied at start for the comparison; that attempt is deleted when this one finishes (D100) */
  previous?: { id: string; startedAt: string; score: number; maxScore: number; scorePercent: number };
}

export interface StartAttempt {
  userId: string;
  subjectId: string;
  mode: 'PRACTICE' | 'SHADOW' | 'ENDLESS' | 'EXAM_SIMULATION';
  /** Published questions of this subject, in the order they are shown; empty for an Endless */
  questionIds: string[];
  /** Endless only: how many questions the subject has; they are served in batches later (D116) */
  questionCount?: number;
  config: AttemptConfig;
  sourceAttemptId?: string;
  /** Shadow: option order of each question, taken from the source attempt */
  optionOrders?: Map<string, string[]>;
  isSample?: boolean;
}

export interface AttemptQuestionView {
  position: number;
  questionId: string;
  /** The question's permanent number in the subject (D70) */
  number: number;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  /** How many options to pick; for matching and ordering, how many places to fill */
  correctCount: number;
  /** Matching only: the left sides; `selectedOptionIds[i]` is the option put next to `prompts[i]` (D142) */
  prompts?: string[];
  options: { id: string; text: string }[];
  /** For matching and ordering: by place, an empty one is EMPTY_PLACE (D142) */
  selectedOptionIds: string[];
  /** HOTSPOT only: where the marker was put (D141) */
  selectedPoint: Point | null;
  /** Shadow only: what the student chose in the attempt it repeats; a reminder, never preselected (D100) */
  original?: { selectedOptionIds: string[]; selectedPoint: Point | null };
  /** Practice with instant feedback only: the answer key, checked in the browser (D96, D98). Never in an exam or a Shadow (D100) */
  correctOptionIds?: string[];
  /** HOTSPOT: the areas, under the same rule as correctOptionIds (D141) */
  correctAreas?: Area[] | null;
  explanation?: string | null;
}

export interface AttemptView {
  id: string;
  subjectId: string;
  subjectName: string;
  mode: StartAttempt['mode'];
  status: 'IN_PROGRESS' | 'COMPLETED' | 'EXPIRED' | 'ABANDONED';
  startedAt: Date;
  deadlineAt: Date | null;
  /** Lets the browser correct a slow clock before counting down to `deadlineAt` */
  serverTime: Date;
  totalQuestions: number;
  /** Right/wrong after each answer, checked in the browser (D96) */
  instantFeedback: boolean;
  questions: AttemptQuestionView[];
}

export interface AttemptResult {
  id: string;
  mode: StartAttempt['mode'];
  status: 'COMPLETED' | 'EXPIRED';
  /** null when the time ran out and the student never came back (D80) */
  score: number | null;
  maxScore: number;
  scorePercent: number | null;
  passed: boolean | null;
  /** Exam only: the pass mark the attempt started with */
  passPercent: number | null;
  /** Endless only: answered questions, fully correct ones and the best streak */
  endless: { answered: number; correct: number; bestStreak: number } | null;
  /** Shadow only: the Practice result it repeats, to compare with */
  source: { id: string; startedAt: Date; score: number; maxScore: number; scorePercent: number } | null;
  questions: {
    position: number;
    questionId: string;
    number: number;
    selectedOptionIds: string[];
    correctOptionIds: string[];
    selectedPoint: Point | null;
    correctAreas: Area[] | null;
    score: number | null;
    isFullyCorrect: boolean | null;
    explanation: string | null;
  }[];
}

/** What scoring and results need of a question: the key, not the texts. */
const keySelect = {
  position: true,
  type: true,
  explanation: true,
  hotspotAreas: true,
  options: { select: { id: true, position: true, isCorrect: true } },
} satisfies Prisma.QuestionSelect;

/** What the student is shown, with the key. */
const viewSelect = {
  ...keySelect,
  text: true,
  image: { select: imageSelect },
  options: { select: { id: true, position: true, isCorrect: true, text: true, prompt: true } },
} satisfies Prisma.QuestionSelect;

const keyInclude = {
  questions: { orderBy: { position: 'asc' }, include: { question: { select: keySelect } } },
} satisfies Prisma.TestAttemptInclude;

const viewInclude = {
  questions: { orderBy: { position: 'asc' }, include: { question: { select: viewSelect } } },
  subject: { select: { name: true } },
} satisfies Prisma.TestAttemptInclude;

type WithMode<T> = Omit<T, 'mode'> & { mode: StartAttempt['mode'] };
type AttemptRow = WithMode<Prisma.TestAttemptGetPayload<{ include: typeof keyInclude }>>;
type AttemptViewRow = WithMode<Prisma.TestAttemptGetPayload<{ include: typeof viewInclude }>>;

/** Feedback after each answer: Practice unless the student turned it off (D79), Endless always. Never in a Shadow (D100). */
function feedbackAllowed(a: { mode: StartAttempt['mode']; configSnapshot: unknown }): boolean {
  if (a.mode === 'ENDLESS') return true;
  if (a.mode === 'PRACTICE') return (a.configSnapshot as AttemptConfig).instantFeedback !== false;
  return false;
}

@Injectable()
export class AttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly images: ImagesService,
  ) {}

  /**
   * Creates the attempt: fixes the questions, shuffles each question's options
   * and sets the deadline. Callers (Practice, Exam, ...) check access and pick
   * the questions first.
   */
  start(input: StartAttempt): Promise<{ id: string }> {
    return this.create(this.prisma, input);
  }

  /**
   * "Continue or start" for the modes that keep one open attempt per subject:
   * Exam (D86), Endless (D59) and Shadow (D84). Parallel requests of the same
   * student, subject and mode (a double tap, a retry while the server wakes up)
   * wait for each other on a lock, so the later one finds the attempt the first
   * one made instead of opening a second.
   *
   * `open` and `input` must query through the `tx` they get. A query outside it
   * takes a second connection while this one is held, and when as many students
   * start at once as the pool has connections, each waits for the others.
   */
  async startOnce(
    key: { userId: string; subjectId: string; mode: StartAttempt['mode'] },
    open: (tx: Prisma.TransactionClient) => Promise<{ id: string } | null>,
    input: (tx: Prisma.TransactionClient) => Promise<StartAttempt>,
  ): Promise<{ id: string }> {
    const lock = `attempt:${key.userId}:${key.subjectId}:${key.mode}`;
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
        const found = await open(tx);
        if (found) return { id: found.id };
        return this.create(tx, await input(tx));
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
  }

  private async create(db: Prisma.TransactionClient, input: StartAttempt): Promise<{ id: string }> {
    // Endless keeps no question rows: its queue lives in the browser and only the final statistics are stored (D99)
    if (input.mode === 'ENDLESS') {
      return db.testAttempt.create({
        data: {
          userId: input.userId,
          subjectId: input.subjectId,
          mode: 'ENDLESS',
          configSnapshot: input.config as unknown as Prisma.InputJsonObject,
          totalQuestions: input.questionCount ?? 0,
          maxScore: input.config.totalPoints,
        },
        select: { id: true },
      });
    }
    if (input.questionIds.length === 0) throw new BadRequestException('No questions');
    const questions = await db.question.findMany({
      where: {
        id: { in: input.questionIds },
        subjectId: input.subjectId,
        ...(input.mode === 'SHADOW' ? SHADOW_USABLE : { status: 'PUBLISHED' }),
      },
      select: { id: true, type: true, options: { select: { id: true, position: true, isCorrect: true } } },
    });
    const byId = new Map(questions.map((q) => [q.id, q]));
    if (input.questionIds.some((id) => !byId.has(id))) throw new BadRequestException('Question is not available');
    const now = new Date();
    const { timeLimitMinutes } = input.config;
    return db.testAttempt.create({
      data: {
        userId: input.userId,
        subjectId: input.subjectId,
        mode: input.mode,
        sourceAttemptId: input.sourceAttemptId ?? null,
        isSample: input.isSample ?? false,
        configSnapshot: input.config as unknown as Prisma.InputJsonObject,
        totalQuestions: input.questionIds.length,
        maxScore: input.config.totalPoints,
        startedAt: now,
        deadlineAt: timeLimitMinutes ? new Date(now.getTime() + timeLimitMinutes * 60_000) : null,
        // One INSERT for all questions
        questions: {
          createMany: {
            data: input.questionIds.map((questionId, i) => ({
              position: i + 1,
              questionId,
              optionOrder: input.optionOrders?.get(questionId) ?? shuffleOptions(byId.get(questionId)!),
            })),
          },
        },
      },
      select: { id: true },
    });
  }

  /** All Questions was removed (D95); its old attempts are no longer served. */
  private own(userId: string, attemptId: string) {
    return { id: attemptId, userId, mode: { not: 'ALL_QUESTIONS' } } satisfies Prisma.TestAttemptWhereInput;
  }

  /** The attempt with the key of its questions, for scoring and results. */
  private async load(userId: string, attemptId: string): Promise<AttemptRow> {
    const attempt = await this.prisma.testAttempt.findFirst({ where: this.own(userId, attemptId), include: keyInclude });
    if (!attempt) throw new NotFoundException('Attempt not found');
    return attempt as AttemptRow;
  }

  /** The attempt with everything the student is shown. */
  private async loadForView(userId: string, attemptId: string): Promise<AttemptViewRow> {
    const attempt = await this.prisma.testAttempt.findFirst({ where: this.own(userId, attemptId), include: viewInclude });
    if (!attempt) throw new NotFoundException('Attempt not found');
    return attempt as AttemptViewRow;
  }

  /** The attempt as it is stored now; its questions' keys never change (D53), so they are not read again. */
  private async reload(a: AttemptRow): Promise<AttemptRow> {
    const fresh = await this.prisma.testAttempt.findUniqueOrThrow({
      where: { id: a.id },
      include: { questions: { orderBy: { position: 'asc' } } },
    });
    const keys = new Map(a.questions.map((aq) => [aq.id, aq.question]));
    return {
      ...fresh,
      mode: a.mode,
      questions: fresh.questions.flatMap((aq) => {
        const question = keys.get(aq.id);
        return question ? [{ ...aq, question }] : [];
      }),
    };
  }

  /**
   * An unfinished attempt goes on only while the subject is open to the student
   * (docs/06): after a refund or a closed access its questions, the answers
   * and the points of finishing are not given. Free samples need no
   * access (D37), a free subject has no access row (D120). Finished results stay readable.
   */
  private async assertCanContinue(a: Pick<AttemptRow, 'status' | 'isSample' | 'userId' | 'subjectId'>): Promise<void> {
    if (a.status !== 'IN_PROGRESS' || a.isSample) return;
    if (!(await hasSubjectAccess(this.prisma, a.userId, a.subjectId))) throw new ForbiddenException('Access to the subject is closed');
  }

  /** What the student sees: questions in order, options shuffled, no correct answers. */
  async view(userId: string, attemptId: string): Promise<AttemptView> {
    const a = await this.loadForView(userId, attemptId);
    await this.assertCanContinue(a);
    if (a.mode === 'ENDLESS') return this.endlessView(a);
    const source = await this.sourceAnswers(a);
    // The key goes to the browser only in Practice with instant feedback (D96, D98); a Shadow shows it in the result (D100)
    const withKey = a.mode === 'PRACTICE' && a.status === 'IN_PROGRESS' && feedbackAllowed(a);
    return {
      id: a.id,
      subjectId: a.subjectId,
      subjectName: a.subject.name,
      mode: a.mode,
      status: a.status,
      startedAt: a.startedAt,
      deadlineAt: a.deadlineAt,
      serverTime: new Date(),
      totalQuestions: a.totalQuestions,
      instantFeedback: feedbackAllowed(a),
      questions: a.questions.map((aq) => {
        const options = new Map(aq.question.options.map((o) => [o.id, o]));
        return {
          position: aq.position,
          questionId: aq.questionId,
          number: aq.question.position,
          type: aq.question.type,
          text: aq.question.text,
          image: this.images.view(aq.question.image),
          correctCount: correctCountOf(keyOf(aq)),
          prompts: promptsOf(aq.question.type, aq.question.options),
          options: aq.optionOrder.map((id) => ({ id, text: options.get(id)!.text })),
          // A Shadow starts with nothing chosen, like a Practice (D100)
          selectedOptionIds: aq.selectedOptionIds,
          selectedPoint: asPoint(aq.selectedPoint),
          ...(withKey
            ? { correctOptionIds: keyOf(aq).correctOptionIds, correctAreas: asAreas(aq.question.hotspotAreas), explanation: aq.question.explanation }
            : {}),
          ...(source ? { original: source.get(aq.questionId) ?? { selectedOptionIds: [], selectedPoint: null } } : {}),
        };
      }),
    };
  }

  /**
   * Endless (D99, D116): the questions served so far, with their key, and the
   * number of published questions of the subject. New questions come in
   * batches from endlessNext(); the browser builds and keeps the queue. A
   * finished Endless has no questions to show.
   */
  private async endlessView(a: AttemptViewRow): Promise<AttemptView> {
    const open = a.status === 'IN_PROGRESS';
    const total = open ? await this.prisma.question.count({ where: { subjectId: a.subjectId, status: 'PUBLISHED' } }) : 0;
    return {
      id: a.id,
      subjectId: a.subjectId,
      subjectName: a.subject.name,
      mode: a.mode,
      status: a.status,
      startedAt: a.startedAt,
      deadlineAt: a.deadlineAt,
      serverTime: new Date(),
      totalQuestions: total,
      instantFeedback: true,
      questions: open ? a.questions.map((aq) => endlessQuestionView(aq, this.images)) : [],
    };
  }

  /**
   * The next batch of an Endless (D116): up to ENDLESS_BATCH published
   * questions of the subject not served yet in this run, at random, with their
   * key. A batch comes only ENDLESS_MS_PER_QUESTION per question of the last
   * batch after it (429 with the wait otherwise), so the bank cannot be
   * copied in a few requests. An empty list: every question was served.
   */
  async endlessNext(userId: string, attemptId: string, now = new Date()): Promise<{ questions: AttemptQuestionView[]; total: number }> {
    const a = await this.prisma.testAttempt.findFirst({
      where: this.own(userId, attemptId),
      select: { id: true, mode: true, status: true, isSample: true, userId: true, subjectId: true },
    });
    if (a?.mode !== 'ENDLESS') throw new NotFoundException('Attempt not found');
    if (a.status !== 'IN_PROGRESS') throw new ConflictException('Endless is finished');
    await this.assertCanContinue(a);
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`endless:${a.id}`}, 0))`;
        const served = await tx.attemptQuestion.aggregate({
          where: { attemptId: a.id },
          _count: true,
          _max: { position: true, servedAt: true },
        });
        const lastAt = served._max.servedAt;
        if (lastAt) {
          const lastBatch = await tx.attemptQuestion.count({ where: { attemptId: a.id, servedAt: lastAt } });
          const readyAt = lastAt.getTime() + lastBatch * ENDLESS_MS_PER_QUESTION;
          if (now.getTime() < readyAt) {
            const retryAfterSeconds = Math.ceil((readyAt - now.getTime()) / 1000);
            throw new HttpException({ message: 'The next questions come a little later', retryAfterSeconds }, HttpStatus.TOO_MANY_REQUESTS);
          }
        }
        // The database picks the batch, so the rest of the bank is never sent here
        const picked = await tx.$queryRaw<{ id: string; unserved: number }[]>`
          SELECT q.id, (count(*) OVER ())::int AS unserved FROM questions q
          WHERE q.subject_id = ${a.subjectId}::uuid AND q.status = 'PUBLISHED'
            AND NOT EXISTS (SELECT 1 FROM attempt_questions aq WHERE aq.attempt_id = ${a.id}::uuid AND aq.question_id = q.id)
          ORDER BY random() LIMIT ${ENDLESS_BATCH}`;
        const total = served._count + (picked[0]?.unserved ?? 0);
        if (picked.length === 0) return { questions: [], total };
        const questions = await tx.question.findMany({
          where: { id: { in: picked.map((q) => q.id) } },
          select: { id: true, ...viewSelect },
        });
        const start = (served._max.position ?? 0) + 1;
        const batch = shuffle(questions).map((question, i) => ({
          position: start + i,
          questionId: question.id,
          optionOrder: shuffleOptions(question),
          question,
        }));
        await tx.attemptQuestion.createMany({
          data: batch.map(({ position, questionId, optionOrder }) => ({ attemptId: a.id, position, questionId, optionOrder, servedAt: now })),
        });
        return { questions: batch.map((aq) => endlessQuestionView(aq, this.images)), total };
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
  }

  /**
   * Endless finish (D99): the answers in the order given, repeats included.
   * Each one is checked against the key; a question already answered correctly
   * may not come again. Only the statistics are written: all answers, correct
   * ones and the longest run of correct answers.
   */
  private async finishEndless(a: AttemptRow, input: Finish): Promise<void> {
    // Only questions served in this run can be answered (D116)
    const byId = new Map(a.questions.map((aq) => [aq.questionId, aq]));
    const solved = new Set<string>();
    const results: boolean[] = [];
    for (const ans of input.answers) {
      const aq = byId.get(ans.questionId);
      if (!aq) throw new BadRequestException('Question was not served in this Endless');
      if (solved.has(aq.questionId)) throw new BadRequestException('A correctly answered question came again');
      if (!isAnswered(ans)) throw new BadRequestException('Invalid options');
      const key = keyOf(aq);
      const ok = checkAnswer(key, ans) === correctCountOf(key);
      if (ok) solved.add(aq.questionId);
      results.push(ok);
    }
    await this.prisma.$transaction([
      this.prisma.testAttempt.updateMany({
        where: { id: a.id, status: 'IN_PROGRESS' },
        data: {
          status: 'COMPLETED',
          finishedAt: new Date(),
          endlessAnswered: results.length,
          endlessCorrect: results.filter(Boolean).length,
          bestStreak: bestStreak(results),
        },
      }),
      // Only the statistics stay: the served questions go (D99, D116)
      this.prisma.attemptQuestion.deleteMany({ where: { attemptId: a.id } }),
    ]);
  }

  /** Shadow: what was chosen in the attempt it repeats, by question. Only read; no times (D100). */
  private async sourceAnswers(a: AttemptRow): Promise<Map<string, NonNullable<AttemptQuestionView['original']>> | null> {
    if (a.mode !== 'SHADOW') return null;
    if (!a.sourceAttemptId) return new Map();
    const rows = await this.prisma.attemptQuestion.findMany({
      where: { attemptId: a.sourceAttemptId },
      select: { questionId: true, selectedOptionIds: true, selectedPoint: true },
    });
    return new Map(rows.map((r) => [r.questionId, { selectedOptionIds: r.selectedOptionIds, selectedPoint: asPoint(r.selectedPoint) }]));
  }

  /**
   * Scores all answers at once and writes the result a single time (D54, D76).
   * Repeating the call returns the stored result. After `deadlineAt` + grace
   * the answers are dropped and the attempt closes as EXPIRED.
   */
  async finish(userId: string, attemptId: string, input: Finish): Promise<AttemptResult> {
    const a = await this.load(userId, attemptId);
    if (a.status !== 'IN_PROGRESS') return this.result(a);
    await this.assertCanContinue(a);
    if (a.mode === 'ENDLESS') {
      await this.finishEndless(a, input);
      return this.result(await this.reload(a));
    }
    const now = new Date();
    const late = a.deadlineAt !== null && now.getTime() > a.deadlineAt.getTime() + GRACE_SECONDS * 1000;
    const config = a.configSnapshot as unknown as AttemptConfig;

    const given = new Map<string, Finish['answers'][number]>();
    for (const ans of late ? [] : input.answers) {
      if (given.has(ans.questionId)) throw new BadRequestException('Duplicate answer');
      given.set(ans.questionId, ans);
    }
    const byQuestion = new Map(a.questions.map((q) => [q.questionId, q]));
    for (const id of given.keys()) if (!byQuestion.has(id)) throw new BadRequestException('Question is not in this attempt');

    // Left and came back after the time: not an exam result (D80)
    const scored = late
      ? null
      : scoreSession(
      a.questions.map((aq) => {
        const ans = given.get(aq.questionId);
        const key = keyOf(aq);
        return { correctCount: correctCountOf(key), foundCorrect: ans ? checkAnswer(key, ans) : 0 };
      }),
      {
        totalPoints: config.totalPoints,
        questionCount: a.totalQuestions,
        ...(a.mode === 'EXAM_SIMULATION' && config.passPercent !== undefined ? { passPercent: config.passPercent } : {}),
      },
    );

    await this.prisma.$transaction(async (tx) => {
      const done = await tx.testAttempt.updateMany({
        where: { id: a.id, status: 'IN_PROGRESS' },
        data: {
          status: late ? 'EXPIRED' : 'COMPLETED',
          finishedAt: now,
          score: scored?.score ?? null,
          scorePercent: scored?.scorePercent ?? null,
          passed: scored ? (scored.passed ?? null) : null,
        },
      });
      if (done.count === 0) return; // another request finished it first
      if (!late && scored && (a.mode === 'PRACTICE' || a.mode === 'SHADOW')) await this.replacePracticeResult(tx, a, scored.score);
      // Every question of the attempt in one statement (it used to be one UPDATE per question)
      const rows = a.questions.map((aq, i) => {
        const ans = given.get(aq.questionId);
        return {
          id: aq.id,
          sel: ans?.selectedOptionIds ?? [],
          point: ans?.point ?? null,
          score: scored?.questions[i]!.score ?? null,
          ok: scored?.questions[i]!.isFullyCorrect ?? null,
        };
      });
      await tx.$executeRaw`
        UPDATE attempt_questions aq SET
          selected_option_ids = ARRAY(SELECT jsonb_array_elements_text(r.sel))::uuid[],
          selected_point = r.point,
          score = r.score,
          is_fully_correct = r.ok
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(id uuid, sel jsonb, point jsonb, score numeric, ok boolean)
        WHERE aq.id = r.id AND aq.attempt_id = ${a.id}::uuid`;
    }, { timeout: 15_000 });
    return this.result(await this.reload(a));
  }

  /**
   * Practice keeps a summary, not a history (D100): a finished Practice or
   * Shadow adds 1 to the attempts and its score to the total, and becomes the
   * one stored result of the subject. Every other finished Practice or Shadow
   * of the subject is deleted with its answers, the one a Shadow repeats too
   * (its result was copied into the Shadow at start, for the comparison). An
   * unfinished Shadow of an older result goes too. Unfinished and abandoned
   * Practices are left alone.
   */
  private async replacePracticeResult(tx: Prisma.TransactionClient, a: AttemptRow, score: number): Promise<void> {
    const { userId, subjectId } = a;
    const lock = `practice-summary:${userId}:${subjectId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
    await tx.practiceSummary.upsert({
      where: { userId_subjectId: { userId, subjectId } },
      create: { userId, subjectId, attemptsCount: 1, totalScore: score, lastAttemptId: a.id },
      update: { attemptsCount: { increment: 1 }, totalScore: { increment: score }, lastAttemptId: a.id },
    });
    await tx.testAttempt.deleteMany({
      where: {
        userId,
        subjectId,
        id: { not: a.id },
        OR: [{ mode: { in: ['PRACTICE', 'SHADOW'] }, status: 'COMPLETED' }, { mode: 'SHADOW', status: 'IN_PROGRESS' }],
      },
    });
  }

  private async result(a: AttemptRow): Promise<AttemptResult> {
    if (a.status !== 'COMPLETED' && a.status !== 'EXPIRED') throw new ConflictException('Attempt is not finished');
    return {
      id: a.id,
      mode: a.mode,
      status: a.status,
      source: a.mode === 'SHADOW' ? await this.shadowSource(a) : null,
      score: a.score === null ? null : Number(a.score),
      maxScore: Number(a.maxScore),
      scorePercent: a.scorePercent === null ? null : Number(a.scorePercent),
      passed: a.passed,
      passPercent: (a.configSnapshot as unknown as AttemptConfig).passPercent ?? null,
      endless:
        a.mode === 'ENDLESS' ? { answered: a.endlessAnswered ?? 0, correct: a.endlessCorrect ?? 0, bestStreak: a.bestStreak ?? 0 } : null,
      // An Endless keeps only its statistics (D99)
      questions: (a.mode === 'ENDLESS' ? [] : a.questions).map((aq) => ({
        position: aq.position,
        questionId: aq.questionId,
        number: aq.question.position,
        selectedOptionIds: aq.selectedOptionIds,
        correctOptionIds: keyOf(aq).correctOptionIds,
        selectedPoint: asPoint(aq.selectedPoint),
        correctAreas: asAreas(aq.question.hotspotAreas),
        score: aq.score === null ? null : Number(aq.score),
        isFullyCorrect: aq.isFullyCorrect,
        explanation: aq.question.explanation,
      })),
    };
  }

  /** What a Shadow is compared with: the copy made at start (D100), or for older Shadows the attempt itself if it still exists. */
  private async shadowSource(a: AttemptRow): Promise<AttemptResult['source']> {
    const prev = (a.configSnapshot as unknown as AttemptConfig).previous;
    if (prev) return { ...prev, startedAt: new Date(prev.startedAt) };
    if (!a.sourceAttemptId) return null;
    const src = await this.prisma.testAttempt.findUnique({ where: { id: a.sourceAttemptId } });
    return src
      ? { id: src.id, startedAt: src.startedAt, score: Number(src.score ?? 0), maxScore: Number(src.maxScore), scorePercent: Number(src.scorePercent ?? 0) }
      : null;
  }

  /** Result of a finished attempt (history, result screen). */
  async getResult(userId: string, attemptId: string): Promise<AttemptResult> {
    return this.result(await this.load(userId, attemptId));
  }
}

/** The live key of a question in an attempt; a published question never changes (D53). */
function keyOf(aq: Pick<AttemptRow['questions'][number], 'optionOrder' | 'question'>): AnswerKey & { correctOptionIds: string[] } {
  return {
    type: aq.question.type,
    optionIds: aq.optionOrder,
    correctOptionIds: correctIds(aq.question.options),
    areas: asAreas(aq.question.hotspotAreas),
  };
}

/** An Endless question as the browser gets it: options in the served order, with the key (D99, D116). */
function endlessQuestionView(
  aq: Pick<AttemptViewRow['questions'][number], 'position' | 'questionId' | 'optionOrder' | 'question'>,
  images: ImagesService,
): AttemptQuestionView {
  const options = new Map(aq.question.options.map((o) => [o.id, o]));
  return {
    position: aq.position,
    questionId: aq.questionId,
    number: aq.question.position,
    type: aq.question.type,
    text: aq.question.text,
    image: images.view(aq.question.image),
    correctCount: correctCountOf(keyOf(aq)),
    prompts: promptsOf(aq.question.type, aq.question.options),
    options: aq.optionOrder.flatMap((id) => {
      const o = options.get(id);
      return o ? [{ id, text: o.text }] : [];
    }),
    selectedOptionIds: [],
    selectedPoint: null,
    correctOptionIds: keyOf(aq).correctOptionIds,
    correctAreas: asAreas(aq.question.hotspotAreas),
    explanation: aq.question.explanation,
  };
}
