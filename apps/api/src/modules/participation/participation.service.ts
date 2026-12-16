import {
  ForbiddenException,
  GoneException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import type { AssessmentStatus, Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { FailedAttempts } from "../access/activation-code.js";
import {
  assessmentCodePepper,
  effectiveAssessmentStatus,
  normalizeAccessCode,
  verifyIdentityCode,
} from "../assessments/assessment-codes.js";
import { withCode } from "../questions/coded-error.js";
import { participantClock, participantTime, type ParticipantState } from "./participant-time.js";

/** The link's token (16 bytes, base64url) or the typed access code: exactly one. */
const accessFields = {
  accessCode: z.string().trim().min(1).max(32).optional(),
  accessToken: z.string().regex(/^[A-Za-z0-9_-]{22}$/).optional(),
};
const oneAccess = (v: { accessCode?: string; accessToken?: string }) => (v.accessCode === undefined) !== (v.accessToken === undefined);
const ONE_ACCESS = { message: "Give either accessCode or accessToken" };

export const lookupSchema = z.strictObject(accessFields).refine(oneAccess, ONE_ACCESS);
export type Lookup = z.infer<typeof lookupSchema>;

export const joinSchema = z
  .strictObject({ ...accessFields, identityCode: z.string().min(1).max(32) })
  .refine(oneAccess, ONE_ACCESS);
export type Join = z.infer<typeof joinSchema>;

/** What a participant may see of an assessment: never its codes. */
export interface AssessmentPreview {
  id: string;
  title: string;
  description: string | null;
  subject: { id: string; name: string };
  questionCount: number;
  durationMinutes: number;
  startsAt: Date;
  endsAt: Date;
  status: AssessmentStatus;
}

export interface Participation {
  id: string;
  joinedAt: Date;
  startedAt: Date;
  deadlineAt: Date;
  state: ParticipantState;
  allottedSeconds: number;
  remainingSeconds: number;
  assessment: AssessmentPreview;
}

export interface LookupResult {
  assessment: AssessmentPreview;
  /** The caller's participation, when they already joined */
  participation: Participation | null;
}

const previewSelect = {
  id: true,
  title: true,
  description: true,
  questionCount: true,
  durationMinutes: true,
  startsAt: true,
  endsAt: true,
  status: true,
  subject: { select: { id: true, name: true, archivedAt: true, deletedAt: true } },
} satisfies Prisma.AssessmentSelect;

type PreviewRow = Prisma.AssessmentGetPayload<{ select: typeof previewSelect }>;

const participantSelect = {
  id: true,
  joinedAt: true,
  startedAt: true,
  deadlineAt: true,
  assessment: { select: previewSelect },
} satisfies Prisma.AssessmentParticipantSelect;

type ParticipantRow = Prisma.AssessmentParticipantGetPayload<{ select: typeof participantSelect }>;

const notFound = () => withCode(NotFoundException, "Assessment not found", "ASSESSMENT_NOT_FOUND");

/**
 * Students join assessments (D133): the access code (or the link's token)
 * names the assessment, the Telegram login names the user, and the identity
 * code the organiser hands out proves they are meant to take it. Open access:
 * no list of participants. One participation per user and assessment
 * (unique in the database); a repeated join returns the same one.
 */
@Injectable()
export class ParticipationService {
  /** Wrong access or identity codes per user: 5 in 15 minutes, then wait (as activation codes, docs/06). */
  private readonly failed = new FailedAttempts();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** The assessment behind a link or access code, before the identity code is asked. */
  async lookup(userId: string, input: Lookup, now = new Date()): Promise<LookupResult> {
    const triedAt = this.take(userId);
    const row = await this.find(input);
    if (!row) throw notFound();
    this.failed.forgive(userId, triedAt);
    const mine = await this.prisma.assessmentParticipant.findUnique({
      where: { assessmentId_userId: { assessmentId: row.id, userId } },
      select: participantSelect,
    });
    return { assessment: preview(row, now), participation: mine && view(mine, now) };
  }

  /**
   * Registers the caller. Returns `created: false` with the existing
   * participation when they had joined already, also after the end.
   */
  async join(userId: string, input: Join, now = new Date()): Promise<{ created: boolean; participation: Participation }> {
    const triedAt = this.take(userId);
    const pepper = assessmentCodePepper(this.env);
    if (!pepper) {
      this.failed.forgive(userId, triedAt);
      throw new ServiceUnavailableException("Assessments are not configured");
    }
    const row = await this.find(input, true);
    if (!row) throw notFound();
    // Only a wrong code is counted; the code itself is never logged or returned
    if (!verifyIdentityCode(pepper, input.identityCode, row.identityCodeHash)) {
      throw withCode(ForbiddenException, "Wrong identity code", "IDENTITY_CODE_INVALID");
    }
    this.failed.forgive(userId, triedAt);

    const existing = await this.mine(userId, row.id, now);
    if (existing) return { created: false, participation: existing };
    assertJoinable(row, now);

    try {
      const { count } = await this.prisma.$transaction(async (tx) => {
        // Waits for a cancellation or schedule change in flight, then sees its result
        const [locked] = await tx.$queryRaw<{ status: AssessmentStatus; starts_at: Date; ends_at: Date; duration_minutes: number }[]>`
          SELECT status, starts_at, ends_at, duration_minutes FROM assessments WHERE id = ${row.id}::uuid FOR SHARE`;
        if (!locked) throw notFound();
        const current = { status: locked.status, startsAt: locked.starts_at, endsAt: locked.ends_at, durationMinutes: locked.duration_minutes };
        assertJoinable({ ...row, ...current }, now);
        const t = participantTime(current, now)!;
        // A parallel join of the same user is skipped by the unique index, not doubled
        return tx.assessmentParticipant.createMany({
          data: [{ assessmentId: row.id, userId, joinedAt: now, startedAt: t.startedAt, deadlineAt: t.deadlineAt }],
          skipDuplicates: true,
        });
      });
      const participation = (await this.mine(userId, row.id, now))!;
      return { created: count === 1, participation };
    } catch (err) {
      if (err instanceof HttpException) throw err;
      // The database refused (its join trigger): tell why, as the checks above would
      const again = await this.mine(userId, row.id, now);
      if (again) return { created: false, participation: again };
      const fresh = await this.prisma.assessment.findUnique({ where: { id: row.id }, select: previewSelect });
      if (!fresh) throw notFound();
      assertJoinable(fresh, now);
      throw err;
    }
  }

  /** The caller's own participations, newest first. */
  async list(userId: string, now = new Date()): Promise<Participation[]> {
    const rows = await this.prisma.assessmentParticipant.findMany({
      where: { userId },
      select: participantSelect,
      orderBy: { joinedAt: "desc" },
      take: 100,
    });
    return rows.map((r) => view(r, now));
  }

  /** The caller's participation in one assessment. */
  async get(userId: string, assessmentId: string, now = new Date()): Promise<Participation> {
    const p = await this.mine(userId, assessmentId, now);
    if (!p) throw withCode(NotFoundException, "Not a participant of this assessment", "NOT_A_PARTICIPANT");
    return p;
  }

  private async mine(userId: string, assessmentId: string, now: Date): Promise<Participation | null> {
    const row = await this.prisma.assessmentParticipant.findUnique({
      where: { assessmentId_userId: { assessmentId, userId } },
      select: participantSelect,
    });
    return row && view(row, now);
  }

  /** Counts a try before any await (as activation codes): 429 when there were too many wrong ones. */
  private take(userId: string): number {
    const triedAt = Date.now();
    const wait = this.failed.take(userId, triedAt);
    if (wait) {
      throw new HttpException(
        { message: "Too many wrong codes, try again later", code: "TOO_MANY_TRIES", retryAfterSeconds: Math.ceil(wait / 1000) },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return triedAt;
  }

  /** A visible (not draft) assessment by its link token or access code. */
  private find(input: { accessCode?: string; accessToken?: string }): Promise<PreviewRow | null>;
  private find(input: { accessCode?: string; accessToken?: string }, withHash: true): Promise<(PreviewRow & { identityCodeHash: string }) | null>;
  private async find(input: { accessCode?: string; accessToken?: string }, withHash = false) {
    let where: Prisma.AssessmentWhereUniqueInput;
    if (input.accessToken !== undefined) where = { accessToken: input.accessToken };
    else {
      const code = normalizeAccessCode(input.accessCode ?? "");
      if (!code) return null;
      where = { accessCode: code };
    }
    const row = await this.prisma.assessment.findUnique({
      where,
      select: { ...previewSelect, identityCodeHash: withHash },
    });
    // A draft is not shared yet: it does not exist for participants
    return row && row.status !== "DRAFT" ? row : null;
  }
}

/** Refuses a join the schedule or the organiser does not allow. */
function assertJoinable(row: PreviewRow, now: Date): void {
  const status = effectiveAssessmentStatus(row, now);
  if (status === "DRAFT") throw notFound();
  if (status === "CANCELLED") throw withCode(GoneException, "This assessment was cancelled", "ASSESSMENT_CANCELLED");
  if (row.subject.archivedAt || row.subject.deletedAt) {
    throw withCode(GoneException, "This assessment is no longer available", "ASSESSMENT_UNAVAILABLE");
  }
  if (status === "COMPLETED" || !participantTime(row, now)) {
    throw withCode(ConflictException, "This assessment has ended", "ASSESSMENT_ENDED");
  }
}

function preview(row: PreviewRow, now: Date): AssessmentPreview {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    subject: { id: row.subject.id, name: row.subject.name },
    questionCount: row.questionCount,
    durationMinutes: row.durationMinutes,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    status: effectiveAssessmentStatus(row, now),
  };
}

function view(row: ParticipantRow, now: Date): Participation {
  return {
    id: row.id,
    joinedAt: row.joinedAt,
    startedAt: row.startedAt,
    deadlineAt: row.deadlineAt,
    ...participantClock(row, now),
    assessment: preview(row.assessment, now),
  };
}
