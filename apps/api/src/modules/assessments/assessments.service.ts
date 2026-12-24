import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { z } from "zod";
import { Prisma, type AssessmentStatus } from "../../generated/prisma/client.js";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { defaultGrading, gradingFields, policyOf, policyProblem, type GradingPolicy } from "../assessment-results/grading-policy.js";
import { MAX_COLLECTION_QUESTIONS } from "../collections/collection-positions.js";
import { withCode } from "../questions/coded-error.js";
import { grantedSubjects, isAdmin, loadSubjectScope, type Actor } from "../permissions/academic-scope.js";
import { canManageAssessment, canUseCollection } from "../permissions/assessment-policy.js";
import { assertAllowed } from "../permissions/decision.js";
import {
  accessLink,
  assessmentCodePepper,
  effectiveAssessmentStatus,
  hashIdentityCode,
  identityCodeHint,
  newAccessCode,
  newAccessToken,
  newIdentityCode,
  syncAssessmentStatuses,
} from "./assessment-codes.js";

type Db = Prisma.TransactionClient;

/** Longest attempt: one day. */
export const MAX_DURATION_MINUTES = 1440;

const title = z.string().trim().min(1).max(200);
const description = z.string().trim().max(2000).nullish();
const questionCount = z.int().min(1).max(MAX_COLLECTION_QUESTIONS);
const durationMinutes = z.int().min(1).max(MAX_DURATION_MINUTES);
/** ISO 8601 with a zone, e.g. 2026-12-20T09:00:00+05:00 */
const instant = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

// Runs after failed fields too (zod 4): only checks values that parsed
const fitsWindow = (v: { startsAt?: unknown; endsAt?: unknown; durationMinutes?: unknown }) =>
  !(v.startsAt instanceof Date) || !(v.endsAt instanceof Date) || typeof v.durationMinutes !== "number" || v.endsAt.getTime() >= v.startsAt.getTime() + v.durationMinutes * 60_000;
const windowMessage = { message: "The end must leave room for a full attempt after the start", path: ["endsAt"] };

export const createAssessmentSchema = z
  .object({
    collectionId: z.uuid(),
    title,
    description,
    questionCount,
    durationMinutes,
    startsAt: instant,
    endsAt: instant,
    ...gradingFields,
    /** Participants are ranked among themselves after the end (D139) */
    rankingEnabled: z.boolean().optional(),
  })
  .refine(fitsWindow, windowMessage);
export const updateAssessmentSchema = z
  .object({
    collectionId: z.uuid().optional(),
    title: title.optional(),
    description,
    questionCount: questionCount.optional(),
    durationMinutes: durationMinutes.optional(),
    startsAt: instant.optional(),
    endsAt: instant.optional(),
    ...gradingFields,
    /** Participants are ranked among themselves after the end (D139) */
    rankingEnabled: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to change" })
  .refine(fitsWindow, windowMessage);
export const listAssessmentsSchema = z.object({
  subjectId: z.uuid().optional(),
  collectionId: z.uuid().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).optional(),
  /** Words from the title */
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

/** A collection an assessment can be built on, for the create form. */
export interface UsableCollection {
  id: string;
  title: string;
  subject: { id: string; name: string; code: string | null };
  createdBy: { id: string; displayName: string };
  /** Published, not deleted questions: the most an assessment can ask */
  liveQuestionCount: number;
}

export type CreateAssessment = z.infer<typeof createAssessmentSchema>;
export type UpdateAssessment = z.infer<typeof updateAssessmentSchema>;
export type ListAssessments = z.infer<typeof listAssessmentsSchema>;

export type { Actor };

const PAGE_SIZE = 50;

const assessmentSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  questionCount: true,
  durationMinutes: true,
  startsAt: true,
  endsAt: true,
  accessCode: true,
  accessToken: true,
  identityCodeHint: true,
  totalPoints: true,
  passPoints: true,
  gradeScale: true,
  rankingEnabled: true,
  publishedAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  subject: { select: { id: true, name: true, code: true } },
  collection: { select: { id: true, title: true, status: true } },
  createdBy: { select: { id: true, displayName: true, role: true } },
  _count: { select: { questions: true } },
} satisfies Prisma.AssessmentSelect;

type AssessmentRow = Prisma.AssessmentGetPayload<{ select: typeof assessmentSelect }>;

export type AssessmentView = Omit<AssessmentRow, "_count" | "accessToken" | keyof GradingPolicy> & GradingPolicy & {
  /** The shareable link (carries the access token) */
  accessLink: string;
  /** Questions frozen for participants when published; null for a draft */
  poolSize: number | null;
};

export interface AssessmentPage {
  items: AssessmentView[];
  total: number;
  page: number;
  pageSize: number;
}

/** A newly made identity code comes back once, here; only its hash is kept. */
export type AssessmentWithIdentityCode = AssessmentView & { identityCode: string };

/**
 * Assessments: examination events on a published collection with the
 * ASSESSMENT purpose (D132). The organiser sets how many of its questions each
 * participant gets, the attempt length and the window (start, end). Publishing
 * freezes the question pool (assessment_questions), so collection edits after
 * that do not reach it. IN_PROGRESS and COMPLETED follow from the clock.
 *
 * What may change: a draft, anything. Published, before the start: everything
 * but the collection (the pool is frozen). In progress: only the title, the
 * description and a later end, so nobody's running attempt changes and
 * everyone is graded and ranked by the same rule (D138, D139).
 * Completed or cancelled: nothing.
 */
@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(actor: Actor, query: ListAssessments, now = new Date()): Promise<AssessmentPage> {
    await syncAssessmentStatuses(this.prisma, now);
    const where: Prisma.AssessmentWhereInput = {
      subject: { deletedAt: null },
      ...(query.subjectId && { subjectId: query.subjectId }),
      ...(query.collectionId && { collectionId: query.collectionId }),
      ...(query.status && { status: query.status }),
      ...(query.q && { title: { contains: query.q, mode: "insensitive" } }),
      ...(!isAdmin(actor) && {
        createdById: actor.id,
        subject: grantedSubjects(actor.id, { assessments: true }),
      }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assessment.findMany({
        where,
        select: assessmentSelect,
        orderBy: [{ startsAt: "desc" }, { id: "asc" }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.assessment.count({ where }),
    ]);
    return { items: rows.map((r) => this.view(r, now)), total, page: query.page, pageSize: PAGE_SIZE };
  }

  /**
   * Collections the caller may build an assessment on (canUseCollection):
   * published, made for assessment, in a live subject where the caller runs
   * assessments; whoever made them. Admins: every such collection.
   */
  async usableCollections(actor: Actor): Promise<UsableCollection[]> {
    const rows = await this.prisma.collection.findMany({
      where: {
        status: "PUBLISHED",
        purposes: { has: "ASSESSMENT" },
        subject: isAdmin(actor)
          ? { deletedAt: null, archivedAt: null }
          : { ...grantedSubjects(actor.id, { assessments: true }), archivedAt: null },
      },
      select: {
        id: true,
        title: true,
        subject: { select: { id: true, name: true, code: true } },
        createdBy: { select: { id: true, displayName: true } },
        _count: { select: { questions: { where: { question: { status: "PUBLISHED", deletedAt: null } } } } },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 500,
    });
    return rows.map(({ _count, ...c }) => ({ ...c, liveQuestionCount: _count.questions }));
  }

  async get(actor: Actor, id: string, now = new Date()): Promise<AssessmentView> {
    return this.prisma.$transaction(async (tx) => {
      await this.access(tx, actor, id, false, now);
      return this.detail(tx, id, now);
    });
  }

  /** A new draft with fresh access and identity codes; the identity code is in the answer only. */
  async create(actor: Actor, input: CreateAssessment, now = new Date()): Promise<AssessmentWithIdentityCode> {
    const pepper = this.pepper();
    return this.prisma.$transaction(async (tx) => {
      const collection = await this.usableCollection(tx, actor, input.collectionId, null);
      await this.assertCount(tx, input.collectionId, input.questionCount, "collection");
      assertEndsAhead(input.endsAt, now);
      const grading = nextPolicy(defaultGrading(input.totalPoints), input);
      const identityCode = newIdentityCode();
      const created = await tx.assessment.create({
        data: {
          subjectId: collection.subjectId,
          collectionId: input.collectionId,
          title: input.title,
          description: input.description || null,
          questionCount: input.questionCount,
          durationMinutes: input.durationMinutes,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          createdById: actor.id,
          ...policyData(grading),
          rankingEnabled: input.rankingEnabled ?? false,
          ...(await freshAccess(tx)),
          identityCodeHash: hashIdentityCode(pepper, identityCode),
          identityCodeHint: identityCodeHint(identityCode),
        },
        select: { id: true },
      });
      return { ...(await this.detail(tx, created.id, now)), identityCode };
    });
  }

  async update(actor: Actor, id: string, input: UpdateAssessment, now = new Date()): Promise<AssessmentView> {
    return this.change(actor, id, now, async (tx, row, status) => {
      const next = {
        collectionId: input.collectionId ?? row.collectionId,
        questionCount: input.questionCount ?? row.questionCount,
        durationMinutes: input.durationMinutes ?? row.durationMinutes,
        startsAt: input.startsAt ?? row.startsAt,
        endsAt: input.endsAt ?? row.endsAt,
      };
      const changed = {
        collectionId: next.collectionId !== row.collectionId,
        questionCount: next.questionCount !== row.questionCount,
        durationMinutes: next.durationMinutes !== row.durationMinutes,
        startsAt: next.startsAt.getTime() !== row.startsAt.getTime(),
        endsAt: next.endsAt.getTime() !== row.endsAt.getTime(),
      };
      const policy = policyOf(row);
      const grading = nextPolicy(policy, input);
      const gradingChanged = JSON.stringify(grading) !== JSON.stringify(policy);
      const rankingChanged = input.rankingEnabled !== undefined && input.rankingEnabled !== row.rankingEnabled;

      // Published: the pool is frozen. In progress: attempts may be running.
      const locked: string[] = [];
      if (status !== "DRAFT" && changed.collectionId) locked.push("collectionId");
      if (status === "IN_PROGRESS") {
        for (const f of ["questionCount", "durationMinutes", "startsAt"] as const) if (changed[f]) locked.push(f);
        if (gradingChanged) locked.push("the grading rule");
        if (rankingChanged) locked.push("rankingEnabled");
        if (changed.endsAt && next.endsAt < row.endsAt) locked.push("endsAt (only a later end)");
      }
      if (locked.length > 0) {
        throw withCode(
          ConflictException,
          `Cannot change ${locked.join(", ")} of a ${status === "DRAFT" ? "draft" : status.toLowerCase().replace("_", " ")} assessment`,
          "ASSESSMENT_LOCKED",
        );
      }

      if (!fitsWindow(next)) throw withCode(BadRequestException, windowMessage.message, "SCHEDULE_INVALID");
      if (changed.endsAt || changed.startsAt || changed.durationMinutes) assertEndsAhead(next.endsAt, now);

      let subjectId = row.subjectId;
      if (changed.collectionId) subjectId = (await this.usableCollection(tx, actor, next.collectionId, row.subjectId)).subjectId;
      if (changed.collectionId || changed.questionCount) {
        await this.assertCount(tx, status === "DRAFT" ? next.collectionId : id, next.questionCount, status === "DRAFT" ? "collection" : "pool");
      }

      await tx.assessment.update({
        where: { id },
        data: {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.description !== undefined && { description: input.description || null }),
          ...(changed.collectionId && { collectionId: next.collectionId, subjectId }),
          ...(changed.questionCount && { questionCount: next.questionCount }),
          ...(changed.durationMinutes && { durationMinutes: next.durationMinutes }),
          ...(changed.startsAt && { startsAt: next.startsAt }),
          ...(changed.endsAt && { endsAt: next.endsAt }),
          ...(gradingChanged && policyData(grading)),
          ...(rankingChanged && { rankingEnabled: input.rankingEnabled }),
        },
      });
      // A start moved into the past begins it now
      await syncAssessmentStatuses(tx, now, id);
    });
  }

  /**
   * DRAFT → PUBLISHED. The collection must still be a published ASSESSMENT
   * collection with enough live questions; those questions, in the
   * collection's order, become the frozen pool. A start in the past begins it
   * at once.
   */
  async publish(actor: Actor, id: string, now = new Date()): Promise<AssessmentView> {
    return this.change(actor, id, now, async (tx, row, status) => {
      if (status !== "DRAFT") throw notInStatus("Only a draft assessment can be published");
      await this.usableCollection(tx, actor, row.collectionId, row.subjectId);
      assertEndsAhead(row.endsAt, now);
      const pool = await liveQuestions(tx, row.collectionId);
      if (pool.length < row.questionCount) throw tooFew(row.questionCount, pool.length, "collection");
      await tx.assessmentQuestion.createMany({
        data: pool.map((questionId, i) => ({ assessmentId: id, questionId, position: i + 1 })),
      });
      await tx.assessment.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: now } });
      await syncAssessmentStatuses(tx, now, id);
    });
  }

  /** PUBLISHED or IN_PROGRESS → CANCELLED: access ends at once. A draft is deleted instead. */
  async cancel(actor: Actor, id: string, now = new Date()): Promise<AssessmentView> {
    return this.change(actor, id, now, async (tx, _row, status) => {
      if (status !== "PUBLISHED" && status !== "IN_PROGRESS") {
        throw notInStatus(status === "DRAFT" ? "Delete a draft instead of cancelling it" : "The assessment is already over");
      }
      await tx.assessment.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: now } });
    });
  }

  /** Only a draft is deleted; a published assessment is cancelled instead. */
  async remove(actor: Actor, id: string, now = new Date()): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const { status } = await this.access(tx, actor, id, true, now);
      if (status !== "DRAFT") throw notInStatus("Only a draft can be deleted; cancel a published assessment instead");
      await tx.assessment.delete({ where: { id } });
      return { id };
    });
  }

  /** New access code and link; the old ones stop working. Not after the assessment is over. */
  async renewAccess(actor: Actor, id: string, now = new Date()): Promise<AssessmentView> {
    return this.change(actor, id, now, async (tx, _row, status) => {
      assertNotOver(status);
      await tx.assessment.update({ where: { id }, data: await freshAccess(tx) });
    });
  }

  /** New participant identity code, shown in this answer only; the old one stops working. */
  async renewIdentityCode(actor: Actor, id: string, now = new Date()): Promise<AssessmentWithIdentityCode> {
    const pepper = this.pepper();
    const identityCode = newIdentityCode();
    const view = await this.change(actor, id, now, async (tx, _row, status) => {
      assertNotOver(status);
      await tx.assessment.update({
        where: { id },
        data: { identityCodeHash: hashIdentityCode(pepper, identityCode), identityCodeHint: identityCodeHint(identityCode) },
      });
    });
    return { ...view, identityCode };
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private pepper(): string {
    const pepper = assessmentCodePepper(this.env);
    if (!pepper) throw new ServiceUnavailableException("Assessment codes are not configured");
    return pepper;
  }

  /** Runs a change under the row lock after the permission checks, with the clock's status. */
  private change(
    actor: Actor,
    id: string,
    now: Date,
    run: (tx: Db, row: LockedRow, status: AssessmentStatus) => Promise<void>,
  ): Promise<AssessmentView> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.access(tx, actor, id, true, now);
      if (row.status === "COMPLETED" || row.status === "CANCELLED") {
        throw notInStatus(`A ${row.status.toLowerCase()} assessment cannot be changed`);
      }
      await run(tx, row, row.status);
      return this.detail(tx, id, now);
    });
  }

  /**
   * Finds the assessment the actor may manage (canManageAssessment, D131: 404
   * for another teacher's, 403 without an assessment grant). `write`: takes the row lock and needs a
   * subject that is not archived. Brings the stored status up to the clock.
   */
  private async access(db: Db, actor: Actor, id: string, write: boolean, now: Date): Promise<LockedRow> {
    if (write) await db.$queryRaw`SELECT id FROM assessments WHERE id = ${id}::uuid FOR UPDATE`;
    await syncAssessmentStatuses(db, now, id);
    const row = await db.assessment.findUnique({
      where: { id },
      select: {
        status: true,
        subjectId: true,
        collectionId: true,
        createdById: true,
        questionCount: true,
        durationMinutes: true,
        startsAt: true,
        endsAt: true,
        totalPoints: true,
        passPoints: true,
        gradeScale: true,
        rankingEnabled: true,
      },
    });
    if (!row) throw new NotFoundException("Assessment not found");
    const scope = await loadSubjectScope(db, actor, row.subjectId);
    assertAllowed(canManageAssessment(actor, scope, row));
    if (write && scope!.archived) throw withCode(ForbiddenException, "The subject is archived", "SUBJECT_ARCHIVED");
    return row;
  }

  /**
   * A collection an assessment can be built on (canUseCollection, D131):
   * published, with the ASSESSMENT purpose, of the assessment's subject, in
   * which the actor may run assessments; whoever made it.
   */
  private async usableCollection(
    db: Db,
    actor: Actor,
    collectionId: string,
    assessmentSubjectId: string | null,
  ): Promise<{ subjectId: string }> {
    const c = await db.collection.findUnique({
      where: { id: collectionId },
      select: { subjectId: true, status: true, purposes: true, subject: { select: { deletedAt: true } } },
    });
    if (!c || c.subject.deletedAt) throw new NotFoundException("Collection not found");
    const scope = await loadSubjectScope(db, actor, c.subjectId);
    assertAllowed(canUseCollection(actor, scope, assessmentSubjectId ?? c.subjectId, c));
    return { subjectId: c.subjectId };
  }

  /**
   * `questionCount` fits: a draft is checked against the collection's live
   * questions, a published assessment against its frozen pool.
   */
  private async assertCount(db: Db, id: string, count: number, against: "collection" | "pool"): Promise<void> {
    const size =
      against === "collection"
        ? (await liveQuestions(db, id)).length
        : await db.assessmentQuestion.count({ where: { assessmentId: id } });
    if (count > size) throw tooFew(count, size, against);
  }

  private async detail(db: Db, id: string, now: Date): Promise<AssessmentView> {
    return this.view(await db.assessment.findUniqueOrThrow({ where: { id }, select: assessmentSelect }), now);
  }

  private view({ _count, accessToken, ...a }: AssessmentRow, now: Date): AssessmentView {
    return {
      ...a,
      ...policyOf(a),
      status: effectiveAssessmentStatus(a, now),
      accessLink: accessLink(this.env.WEB_URL, accessToken),
      poolSize: a.status === "DRAFT" ? null : _count.questions,
    };
  }
}

type LockedRow = {
  status: AssessmentStatus;
  subjectId: string;
  collectionId: string;
  createdById: string;
  questionCount: number;
  durationMinutes: number;
  startsAt: Date;
  endsAt: Date;
  totalPoints: Prisma.Decimal;
  passPoints: Prisma.Decimal | null;
  gradeScale: Prisma.JsonValue;
  rankingEnabled: boolean;
};

/** The rule after a request; refuses parts that do not fit together. */
function nextPolicy(current: GradingPolicy, input: Partial<GradingPolicy>): GradingPolicy {
  const next: GradingPolicy = {
    totalPoints: input.totalPoints ?? current.totalPoints,
    passPoints: input.passPoints === undefined ? current.passPoints : input.passPoints,
    gradeScale: (input.gradeScale === undefined ? current.gradeScale : input.gradeScale)?.map(({ label, minPercent }) => ({ label, minPercent })) ?? null,
  };
  const problem = policyProblem(next);
  if (problem) throw withCode(BadRequestException, problem, "GRADING_INVALID");
  return next;
}

const policyData = (p: GradingPolicy) => ({
  totalPoints: p.totalPoints,
  passPoints: p.passPoints,
  gradeScale: p.gradeScale === null ? Prisma.DbNull : p.gradeScale.map((l) => ({ ...l })),
});

/** The collection's questions that can still be asked (published, not deleted), in its order. */
async function liveQuestions(db: Db, collectionId: string): Promise<string[]> {
  const rows = await db.collectionQuestion.findMany({
    where: { collectionId, question: { status: "PUBLISHED", deletedAt: null } },
    select: { questionId: true },
    orderBy: { position: "asc" },
  });
  return rows.map((r) => r.questionId);
}

/** A new access code and link token that no assessment has. */
async function freshAccess(db: Db): Promise<{ accessCode: string; accessToken: string }> {
  for (let i = 0; i < 5; i++) {
    const accessCode = newAccessCode();
    const accessToken = newAccessToken();
    const taken = await db.assessment.count({ where: { OR: [{ accessCode }, { accessToken }] } });
    if (taken === 0) return { accessCode, accessToken };
  }
  throw new ServiceUnavailableException("Could not make a unique access code; try again");
}

function assertEndsAhead(endsAt: Date, now: Date): void {
  if (endsAt <= now) throw withCode(BadRequestException, "The end time has already passed", "SCHEDULE_PASSED");
}

function assertNotOver(status: AssessmentStatus): void {
  if (status === "COMPLETED" || status === "CANCELLED") throw notInStatus("The assessment is over");
}

const tooFew = (wanted: number, size: number, against: "collection" | "pool") =>
  withCode(
    BadRequestException,
    `Question count ${wanted} is more than the ${against === "pool" ? "frozen pool" : "collection"} holds (${size})`,
    "QUESTION_COUNT_TOO_HIGH",
  );

const notInStatus = (message: string) => withCode(ConflictException, message, "ASSESSMENT_STATUS");
