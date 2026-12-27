import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type {
  AssessmentAnswerVisibility,
  AssessmentAttemptStatus,
  AssessmentResultVisibility,
  AssessmentStatus,
  Prisma,
  QuestionType,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ImagesService, imageSelect, type ImageView } from '../images/images.service.js';
import { promptsOf } from '../attempts/answer-check.js';
import { asAreas, asPoint, type Area, type Point } from '../attempts/hotspot.js';
import { AssessmentAttemptsService } from '../assessment-attempts/assessment-attempts.service.js';
import { effectiveAssessmentStatus, syncAssessmentStatuses } from '../assessments/assessment-codes.js';
import { loadSubjectScope, type Actor } from '../permissions/academic-scope.js';
import { canManageAssessment, canViewAssessmentResults } from '../permissions/assessment-policy.js';
import { assertAllowed } from '../permissions/decision.js';
import { withCode } from '../questions/coded-error.js';
import { gradePending } from './finalize.js';
import { policyOf, type GradingPolicy } from './grading-policy.js';
import { assessmentPlaces, rankingPage, type RankingQuery, type RankingView } from './ranking.js';
import { participantDisclosure, rankingDisclosure, type Disclosure, type RankingDisclosure } from './visibility.js';

type Tx = Prisma.TransactionClient;

export const resultSettingsSchema = z
  .strictObject({
    resultVisibility: z.enum(['ON_FINISH', 'AFTER_END', 'HIDDEN']).optional(),
    answerVisibility: z.enum(['HIDDEN', 'AFTER_END']).optional(),
  })
  .refine((v) => v.resultVisibility !== undefined || v.answerVisibility !== undefined, { message: 'Nothing to change' });
export type ResultSettings = z.infer<typeof resultSettingsSchema>;

export interface ResultSummary {
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  score: number;
  maxScore: number;
  scorePercent: number;
  /** Null: the assessment has no pass mark (D138) */
  passed: boolean | null;
  /** Null: no grade scale (D138) */
  grade: string | null;
  gradedAt: Date;
}

export interface AttemptInfo {
  status: AssessmentAttemptStatus;
  startedAt: Date;
  deadlineAt: Date;
  finishedAt: Date | null;
}

export interface ResultAssessment extends GradingPolicy {
  id: string;
  title: string;
  subject: { id: string; name: string };
  status: AssessmentStatus;
  startsAt: Date;
  endsAt: Date;
}

/** One question of a finished attempt with the key: for organisers, or the participant once disclosed. */
export interface ResultQuestion {
  position: number;
  questionId: string;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  explanation: string | null;
  /** Matching only: the left sides, one for each place (D142) */
  prompts?: string[];
  /** In the order the participant saw them */
  options: { id: string; text: string; isCorrect: boolean }[];
  selectedOptionIds: string[];
  correctOptionIds: string[];
  /** HOTSPOT only (D141) */
  selectedPoint: Point | null;
  correctAreas: Area[] | null;
  score: number;
  isCorrect: boolean;
  answered: boolean;
}

/** A participant's own view: the result and the key only when disclosed (D135). */
export interface MyResult {
  assessment: ResultAssessment;
  attempt: AttemptInfo | null;
  disclosure: Disclosure;
  /** Null: this assessment has no ranking for participants (D139) */
  ranking: RankingDisclosure | null;
  result: ResultSummary | null;
  questions: ResultQuestion[] | null;
}

export interface ParticipantRow {
  user: { id: string; displayName: string };
  joinedAt: Date;
  /** NOT_STARTED: joined, no attempt yet */
  status: AssessmentAttemptStatus | 'NOT_STARTED';
  startedAt: Date | null;
  finishedAt: Date | null;
  result: ResultSummary | null;
  /** Place among the graded participants; null without a result or when the ranking is off (D139) */
  position: number | null;
}

export interface QuestionPerformance {
  questionId: string;
  /** Position in the assessment's frozen pool, when the question is in it */
  poolPosition: number | null;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  /** Participants (graded attempts) who got the question */
  served: number;
  answered: number;
  correct: number;
  /** Answered but not fully correct */
  incorrect: number;
  unanswered: number;
  /** Mean of the question's points, 2 decimals */
  averageScore: number;
  /** Fully correct ÷ served, percent, 2 decimals */
  correctPercent: number;
  /** For matching and ordering `picked` counts how often the option was put in its right place (D142) */
  options: { id: string; text: string; prompt: string | null; isCorrect: boolean; picked: number }[];
  /** HOTSPOT only: the areas and every marker put (D141) */
  correctAreas: Area[] | null;
  points: Point[];
}

export interface AssessmentReport {
  assessment: ResultAssessment & {
    questionCount: number;
    durationMinutes: number;
    resultVisibility: AssessmentResultVisibility;
    answerVisibility: AssessmentAnswerVisibility;
    rankingEnabled: boolean;
  };
  counts: {
    participants: number;
    started: number;
    inProgress: number;
    submitted: number;
    expired: number;
    notStarted: number;
    graded: number;
    /** Null: no pass mark (D138) */
    passed: number | null;
  };
  /** Over graded attempts (submitted and expired); null when none */
  averageScore: number | null;
  averagePercent: number | null;
  highestPercent: number | null;
  lowestPercent: number | null;
  participants: ParticipantRow[];
  questions: QuestionPerformance[];
}

export interface ParticipantResult {
  assessment: ResultAssessment;
  user: { id: string; displayName: string };
  attempt: AttemptInfo | null;
  result: ResultSummary | null;
  questions: ResultQuestion[];
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

const assessmentSelect = {
  id: true,
  title: true,
  subjectId: true,
  createdById: true,
  status: true,
  startsAt: true,
  endsAt: true,
  questionCount: true,
  durationMinutes: true,
  resultVisibility: true,
  answerVisibility: true,
  totalPoints: true,
  passPoints: true,
  gradeScale: true,
  rankingEnabled: true,
  subject: { select: { id: true, name: true } },
} satisfies Prisma.AssessmentSelect;
type AssessmentRow = Prisma.AssessmentGetPayload<{ select: typeof assessmentSelect }>;

const resultSelect = {
  totalQuestions: true,
  correctCount: true,
  incorrectCount: true,
  unansweredCount: true,
  score: true,
  maxScore: true,
  scorePercent: true,
  passed: true,
  grade: true,
  gradedAt: true,
} satisfies Prisma.AssessmentResultSelect;
type ResultRow = Prisma.AssessmentResultGetPayload<{ select: typeof resultSelect }>;

const attemptSelect = {
  id: true,
  status: true,
  startedAt: true,
  deadlineAt: true,
  finishedAt: true,
  result: { select: resultSelect },
} satisfies Prisma.AssessmentAttemptSelect;
type AttemptRow = Prisma.AssessmentAttemptGetPayload<{ select: typeof attemptSelect }>;

const summary = (r: ResultRow): ResultSummary => ({
  totalQuestions: r.totalQuestions,
  correctCount: r.correctCount,
  incorrectCount: r.incorrectCount,
  unansweredCount: r.unansweredCount,
  score: Number(r.score),
  maxScore: Number(r.maxScore),
  scorePercent: Number(r.scorePercent),
  passed: r.passed,
  grade: r.grade,
  gradedAt: r.gradedAt,
});

const attemptInfo = (a: AttemptRow | null): AttemptInfo | null =>
  a && { status: a.status, startedAt: a.startedAt, deadlineAt: a.deadlineAt, finishedAt: a.finishedAt };

const assessmentInfo = (a: AssessmentRow, now: Date): ResultAssessment => ({
  id: a.id,
  title: a.title,
  subject: a.subject,
  status: effectiveAssessmentStatus(a, now),
  startsAt: a.startsAt,
  endsAt: a.endsAt,
  ...policyOf(a),
});

/**
 * Assessment results (D135): the participant's own result, the organiser's
 * report and per-participant answers, and the visibility settings. Grades
 * are written by `finalizeAttempt` when an attempt finishes; reads first let
 * overdue attempts expire and grade anything left ungraded, so a result never
 * depends on the student coming back.
 */
@Injectable()
export class AssessmentResultsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attempts: AssessmentAttemptsService,
    private readonly images: ImagesService,
  ) {}

  /** Lazy expiry (no background job, D132) and the grading safety net. */
  private async settle(where: { assessmentId?: string; userId?: string }, now: Date): Promise<void> {
    await this.attempts.expireDue(where, now);
    await gradePending(this.prisma, where);
  }

  // ---- participant ----

  /** The caller's assessments with what they may see of each result. */
  async mine(userId: string, now = new Date()): Promise<MyResult[]> {
    await this.settle({ userId }, now);
    const rows = await this.prisma.assessmentParticipant.findMany({
      where: { userId, assessment: { subject: { deletedAt: null } } },
      orderBy: { joinedAt: 'desc' },
      select: { assessment: { select: assessmentSelect }, attempt: { select: attemptSelect } },
    });
    return rows.map((r) => this.myView(r.assessment, r.attempt, now));
  }

  /** The caller's own result of one assessment; the questions only once the key is disclosed. */
  async myResult(userId: string, assessmentId: string, now = new Date()): Promise<MyResult> {
    await this.settle({ assessmentId, userId }, now);
    const row = await this.prisma.assessmentParticipant.findUnique({
      where: { assessmentId_userId: { assessmentId, userId } },
      select: { assessment: { select: assessmentSelect }, attempt: { select: attemptSelect } },
    });
    if (!row) throw new NotFoundException('Result not found');
    const view = this.myView(row.assessment, row.attempt, now);
    if (!view.disclosure.answers || !row.attempt) return view;
    return { ...view, questions: await this.questions(this.prisma, row.attempt.id) };
  }

  /** The assessment's own ranking for its participants, once it is open (D139). */
  async ranking(userId: string, assessmentId: string, query: RankingQuery, now = new Date()): Promise<RankingView> {
    const joined = await this.prisma.assessmentParticipant.findUnique({
      where: { assessmentId_userId: { assessmentId, userId } },
      select: { assessment: { select: assessmentSelect } },
    });
    if (!joined || !rankingDisclosure(joined.assessment, now)?.open) throw new NotFoundException('Ranking not found');
    // Everyone's overdue attempts, not only the caller's
    await this.settle({ assessmentId }, now);
    return rankingPage(await assessmentPlaces(this.prisma, assessmentId), userId, query);
  }

  private myView(a: AssessmentRow, attempt: AttemptRow | null, now: Date): MyResult {
    const disclosure = participantDisclosure(a, attempt?.status ?? null, Boolean(attempt?.result), now);
    return {
      assessment: assessmentInfo(a, now),
      attempt: attemptInfo(attempt),
      disclosure,
      ranking: rankingDisclosure(a, now),
      result: disclosure.result && attempt?.result ? summary(attempt.result) : null,
      questions: null,
    };
  }

  // ---- organisers ----

  /** Loads the assessment and checks canViewAssessmentResults (others' assessments are 404). */
  private async organiserAccess(db: Tx, actor: Actor, id: string, now: Date): Promise<AssessmentRow> {
    await syncAssessmentStatuses(db, now, id);
    const a = await db.assessment.findUnique({ where: { id }, select: assessmentSelect });
    if (!a) throw new NotFoundException('Assessment not found');
    const scope = await loadSubjectScope(db, actor, a.subjectId);
    assertAllowed(canViewAssessmentResults(actor, scope, a));
    return a;
  }

  async report(actor: Actor, assessmentId: string, now = new Date()): Promise<AssessmentReport> {
    const a = await this.organiserAccess(this.prisma, actor, assessmentId, now);
    await this.settle({ assessmentId }, now);

    const [participants, stats, perQuestion, picks, points, pool, places] = await Promise.all([
      this.prisma.assessmentParticipant.findMany({
        where: { assessmentId },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: {
          joinedAt: true,
          user: { select: { id: true, displayName: true } },
          attempt: { select: attemptSelect },
        },
      }),
      this.prisma.assessmentResult.aggregate({
        where: { assessmentId },
        _count: { _all: true },
        _avg: { score: true, scorePercent: true },
        _max: { scorePercent: true },
        _min: { scorePercent: true },
      }),
      this.prisma.$queryRaw<
        { question_id: string; served: number; answered: number; correct: number; avg_score: string }[]
      >`
        SELECT question_id,
               count(*)::int AS served,
               count(*) FILTER (WHERE answered)::int AS answered,
               count(*) FILTER (WHERE is_correct)::int AS correct,
               avg(score)::text AS avg_score
        FROM assessment_result_questions
        WHERE assessment_id = ${assessmentId}::uuid
        GROUP BY question_id`,
      // Option picks of graded attempts only
      this.prisma.$queryRaw<{ option_id: string; picked: number }[]>`
        SELECT o.option_id::text AS option_id, count(*)::int AS picked
        FROM assessment_attempt_questions aq
        JOIN assessment_results r ON r.attempt_id = aq.attempt_id
        JOIN questions q ON q.id = aq.question_id
        CROSS JOIN LATERAL unnest(aq.selected_option_ids) WITH ORDINALITY AS o(option_id, place)
        WHERE r.assessment_id = ${assessmentId}::uuid
          -- Matching and ordering list every option: only one in its right place says something (D142)
          AND (q.type NOT IN ('MATCHING', 'ORDERING') OR aq.correct_option_ids[o.place] = o.option_id)
        GROUP BY o.option_id`,
      this.prisma.$queryRaw<{ question_id: string; point: Point }[]>`
        SELECT aq.question_id::text AS question_id, aq.selected_point AS point
        FROM assessment_attempt_questions aq
        JOIN assessment_results r ON r.attempt_id = aq.attempt_id
        WHERE r.assessment_id = ${assessmentId}::uuid AND aq.selected_point IS NOT NULL`,
      this.prisma.assessmentQuestion.findMany({ where: { assessmentId }, select: { questionId: true, position: true } }),
      a.rankingEnabled ? assessmentPlaces(this.prisma, assessmentId) : [],
    ]);
    const placeOf = new Map(places.map((p) => [p.userId, p.position]));

    const byStatus = { IN_PROGRESS: 0, SUBMITTED: 0, EXPIRED: 0 };
    for (const p of participants) if (p.attempt) byStatus[p.attempt.status]++;
    const started = byStatus.IN_PROGRESS + byStatus.SUBMITTED + byStatus.EXPIRED;

    const questionRows = await this.prisma.question.findMany({
      where: { id: { in: perQuestion.map((q) => q.question_id) } },
      select: { id: true, type: true, text: true, hotspotAreas: true, image: { select: imageSelect }, options: { orderBy: { position: 'asc' }, select: { id: true, text: true, prompt: true, isCorrect: true } } },
    });
    const questionById = new Map(questionRows.map((q) => [q.id, q]));
    const pickedBy = new Map(picks.map((p) => [p.option_id, p.picked]));
    const poolPosition = new Map(pool.map((p) => [p.questionId, p.position]));

    const questions: QuestionPerformance[] = perQuestion
      .map((q) => {
        const question = questionById.get(q.question_id)!;
        return {
          questionId: q.question_id,
          poolPosition: poolPosition.get(q.question_id) ?? null,
          type: question.type,
          text: question.text,
          image: this.images.view(question.image),
          served: q.served,
          answered: q.answered,
          correct: q.correct,
          incorrect: q.answered - q.correct,
          unanswered: q.served - q.answered,
          averageScore: round2(Number(q.avg_score)),
          correctPercent: q.served > 0 ? round2((q.correct / q.served) * 100) : 0,
          options: question.options.map((o) => ({ ...o, picked: pickedBy.get(o.id) ?? 0 })),
          correctAreas: asAreas(question.hotspotAreas),
          points: points.filter((p) => p.question_id === q.question_id).map((p) => p.point),
        };
      })
      .sort((x, y) => (x.poolPosition ?? Infinity) - (y.poolPosition ?? Infinity) || x.text.localeCompare(y.text));

    const avg = (d: Prisma.Decimal | null): number | null => (d === null ? null : round2(Number(d)));
    return {
      assessment: {
        ...assessmentInfo(a, now),
        questionCount: a.questionCount,
        durationMinutes: a.durationMinutes,
        resultVisibility: a.resultVisibility,
        answerVisibility: a.answerVisibility,
        rankingEnabled: a.rankingEnabled,
      },
      counts: {
        participants: participants.length,
        started,
        inProgress: byStatus.IN_PROGRESS,
        submitted: byStatus.SUBMITTED,
        expired: byStatus.EXPIRED,
        notStarted: participants.length - started,
        graded: stats._count._all,
        passed: a.passPoints === null ? null : participants.filter((p) => p.attempt?.result?.passed).length,
      },
      averageScore: avg(stats._avg.score),
      averagePercent: avg(stats._avg.scorePercent),
      highestPercent: avg(stats._max.scorePercent),
      lowestPercent: avg(stats._min.scorePercent),
      participants: participants.map((p) => ({
        user: p.user,
        joinedAt: p.joinedAt,
        status: p.attempt?.status ?? 'NOT_STARTED',
        startedAt: p.attempt?.startedAt ?? null,
        finishedAt: p.attempt?.finishedAt ?? null,
        result: p.attempt?.result ? summary(p.attempt.result) : null,
        position: placeOf.get(p.user.id) ?? null,
      })),
      questions,
    };
  }

  /** One participant's answers with the key, for the organisers. */
  async participantResult(actor: Actor, assessmentId: string, userId: string, now = new Date()): Promise<ParticipantResult> {
    // Organisers only: a participant's own view (myResult) keeps the key hidden until disclosed
    const a = await this.organiserAccess(this.prisma, actor, assessmentId, now);
    await this.settle({ assessmentId, userId }, now);
    const row = await this.prisma.assessmentParticipant.findUnique({
      where: { assessmentId_userId: { assessmentId, userId } },
      select: { user: { select: { id: true, displayName: true } }, attempt: { select: attemptSelect } },
    });
    if (!row) throw new NotFoundException('Result not found');
    return {
      assessment: assessmentInfo(a, now),
      user: row.user,
      attempt: attemptInfo(row.attempt),
      result: row.attempt?.result ? summary(row.attempt.result) : null,
      questions: row.attempt?.result ? await this.questions(this.prisma, row.attempt.id) : [],
    };
  }

  /** Changes when participants see their result and the key (any time; never changes a result). */
  async updateSettings(actor: Actor, assessmentId: string, input: ResultSettings, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM assessments WHERE id = ${assessmentId}::uuid FOR UPDATE`;
      const a = await tx.assessment.findUnique({ where: { id: assessmentId }, select: assessmentSelect });
      if (!a) throw new NotFoundException('Assessment not found');
      const scope = await loadSubjectScope(tx, actor, a.subjectId);
      assertAllowed(canManageAssessment(actor, scope, a));
      if (scope!.archived) throw withCode(ForbiddenException, 'The subject is archived', 'SUBJECT_ARCHIVED');
      const updated = await tx.assessment.update({
        where: { id: assessmentId },
        data: { resultVisibility: input.resultVisibility, answerVisibility: input.answerVisibility },
        select: { id: true, resultVisibility: true, answerVisibility: true },
      });
      return { ...updated, status: effectiveAssessmentStatus(a, now) };
    });
  }

  /** The graded questions of an attempt with the key, in the attempt's order. */
  private async questions(db: Tx, attemptId: string): Promise<ResultQuestion[]> {
    const rows = await db.assessmentAttemptQuestion.findMany({
      where: { attemptId },
      orderBy: { position: 'asc' },
      select: {
        position: true,
        questionId: true,
        optionOrder: true,
        correctOptionIds: true,
        selectedOptionIds: true,
        correctAreas: true,
        selectedPoint: true,
        question: { select: { type: true, text: true, image: { select: imageSelect }, explanation: true, options: { select: { id: true, text: true, position: true, prompt: true } } } },
      },
    });
    const graded = await db.assessmentResultQuestion.findMany({
      where: { attemptId },
      select: { position: true, score: true, isCorrect: true, answered: true },
    });
    const gradeAt = new Map(graded.map((g) => [g.position, g]));
    return rows.map((r) => {
      const text = new Map(r.question.options.map((o) => [o.id, o.text]));
      const correct = new Set(r.correctOptionIds);
      const g = gradeAt.get(r.position);
      return {
        position: r.position,
        questionId: r.questionId,
        type: r.question.type,
        text: r.question.text,
        image: this.images.view(r.question.image),
        explanation: r.question.explanation,
        prompts: promptsOf(r.question.type, r.question.options),
        options: r.optionOrder.map((id) => ({ id, text: text.get(id) ?? '', isCorrect: correct.has(id) })),
        selectedOptionIds: r.selectedOptionIds,
        correctOptionIds: r.correctOptionIds,
        selectedPoint: asPoint(r.selectedPoint),
        correctAreas: asAreas(r.correctAreas),
        score: g ? Number(g.score) : 0,
        isCorrect: g?.isCorrect ?? false,
        answered: g?.answered ?? false,
      };
    });
  }
}
