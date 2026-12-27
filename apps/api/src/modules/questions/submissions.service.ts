import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { z } from "zod";
import type {
  Prisma,
  SubmissionStatus,
} from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction } from "../access/admin-journal.js";
import { withCode } from "./coded-error.js";
import {
  QuestionImportService,
  type ImportPreview,
  type ImportReview,
  type PublishDecision,
  type UploadedImport,
} from "./question-import.service.js";
import { subjectLabel, subjectLabelSelect } from "./subject-label.js";
import { TeacherSubjectsService } from "./teacher-subjects.service.js";

/** At most this many PENDING submissions per teacher (D126). */
export const MAX_PENDING = 20;
const PAGE_SIZE = 50;

const statusSchema = z.enum([
  "PENDING",
  "PUBLISHED",
  "PARTIALLY_PUBLISHED",
  "REJECTED",
  "WITHDRAWN",
]);
const positions = z.array(z.number().int().min(1)).max(5000);
const comments = z
  .array(
    z.object({
      at: z.number().int().min(1),
      comment: z.string().trim().min(1).max(2000),
    }),
  )
  .max(5000);

/** Multipart text fields sent with the file. */
export const submitSchema = z.object({
  clientRequestId: z.uuid(),
  title: z.string().trim().max(200).optional(),
  note: z.string().trim().max(2000).optional(),
});
export const listMineSchema = z.object({
  status: statusSchema.optional(),
  subjectId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export const listAllSchema = listMineSchema.extend({
  teacherId: z.uuid().optional(),
});
export const publishSchema = z.object({
  skip: positions.optional(),
  includeDuplicates: positions.optional(),
  comments: comments.optional(),
  adminComment: z.string().trim().max(2000).optional(),
});
export const rejectSchema = z.object({
  adminComment: z.string().trim().min(1).max(2000),
  comments: comments.optional(),
});

export type Submit = z.infer<typeof submitSchema>;
export type ListMine = z.infer<typeof listMineSchema>;
export type ListAll = z.infer<typeof listAllSchema>;
export type Publish = z.infer<typeof publishSchema>;
export type Reject = z.infer<typeof rejectSchema>;

export interface ReviewNote {
  at: number;
  decision: PublishDecision;
  number?: number;
  questionId?: string;
  comment?: string;
}

export interface SubmissionRow {
  id: string;
  subject: { id: string; name: string; label: string; isSchool: boolean };
  status: SubmissionStatus;
  title: string | null;
  questionCount: number;
  contentSha256: string;
  clientRequestId: string;
  createdAt: Date;
  reviewedAt: Date | null;
  withdrawnAt: Date | null;
  createdCount: number | null;
  firstNumber: number | null;
  lastNumber: number | null;
}
export interface SubmissionDetail extends SubmissionRow {
  note: string | null;
  adminComment: string | null;
  reviewedBy: { id: string; displayName: string | null } | null;
  /** null while PENDING / WITHDRAWN, and for a rejection without comments */
  reviewNotes: ReviewNote[] | null;
}
export interface SubmissionTeacher {
  id: string;
  displayName: string;
  telegramUsername: string | null;
}
export type AdminSubmissionRow = SubmissionRow & { teacher: SubmissionTeacher };
export type AdminSubmissionDetail = SubmissionDetail & {
  teacher: SubmissionTeacher;
  /** The stored file read again now, against the current bank; null if the subject was deleted */
  review: ImportReview | null;
};
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface SubmissionFile {
  fileName: string;
  content: Buffer;
}

const rowSelect = {
  id: true,
  status: true,
  title: true,
  questionCount: true,
  contentSha256: true,
  clientRequestId: true,
  createdAt: true,
  reviewedAt: true,
  withdrawnAt: true,
  createdCount: true,
  firstNumber: true,
  lastNumber: true,
  subject: { select: subjectLabelSelect },
  teacher: { select: { id: true, displayName: true, telegramUsername: true } },
} satisfies Prisma.QuestionSubmissionSelect;
const detailSelect = {
  ...rowSelect,
  note: true,
  adminComment: true,
  reviewNotes: true,
  reviewedBy: { select: { id: true, displayName: true } },
} satisfies Prisma.QuestionSubmissionSelect;

type RowRecord = Prisma.QuestionSubmissionGetPayload<{ select: typeof rowSelect }>;
type DetailRecord = Prisma.QuestionSubmissionGetPayload<{
  select: typeof detailSelect;
}>;

function toRow(r: RowRecord): AdminSubmissionRow {
  const { subject: { programTerm, ...s }, ...rest } = r;
  return { ...rest, subject: { ...s, ...subjectLabel({ programTerm }) } };
}
function toDetail(r: DetailRecord): SubmissionDetail & { teacher: SubmissionTeacher } {
  return {
    ...toRow(r),
    note: r.note,
    adminComment: r.adminComment,
    reviewedBy: r.reviewedBy,
    reviewNotes: (r.reviewNotes as ReviewNote[] | null) ?? null,
  };
}
/** The teacher's own views leave out the `teacher` block (it is them). */
function own<T extends { teacher: SubmissionTeacher }>({ teacher: _t, ...rest }: T) {
  return rest;
}

/** Image ids by name, as `readImages` checked them when the file was sent (D143). */
const storedImages = (value: Prisma.JsonValue) => value as Record<string, string>;
const sameImages = (a: Record<string, string>, b: Readonly<Record<string, string>>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([name, id]) => b[name] === id);

const notPending = () =>
  withCode(
    ConflictException,
    "The submission is no longer pending",
    "SUBMISSION_NOT_PENDING",
  );

/**
 * Teachers' questions files and the admin review queue (D126). A file is kept
 * exactly as sent; nothing enters `questions` until an admin publishes it,
 * and publishing is the import (D69): questions are published at once, with
 * gap-free numbers (D70) and the teacher as their author.
 */
@Injectable()
export class SubmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly importer: QuestionImportService,
    private readonly subjects: TeacherSubjectsService,
  ) {}

  // ───────────────────────────── teacher ─────────────────────────────

  /** The admin import preview, plus how many of the teacher's files for this subject wait for review. */
  async preview(
    teacherId: string,
    subjectId: string,
    file: UploadedImport,
  ): Promise<ImportPreview & { pendingSubmissions: number }> {
    await this.subjects.assertAssigned(teacherId, subjectId);
    const [preview, pendingSubmissions] = await Promise.all([
      this.importer.preview(subjectId, file),
      this.prisma.questionSubmission.count({
        where: { teacherId, subjectId, status: "PENDING" },
      }),
    ]);
    return { ...preview, pendingSubmissions };
  }

  /**
   * Stores a file for review. Idempotent by `(teacher, clientRequestId)`:
   * a repeat returns the stored submission (`created: false`).
   */
  async submit(
    teacherId: string,
    subjectId: string,
    file: UploadedImport,
    input: Submit,
  ): Promise<{ created: boolean; submission: SubmissionDetail }> {
    await this.subjects.assertAssigned(teacherId, subjectId);
    if (!/\.json$/i.test(file.originalname))
      throw withCode(
        BadRequestException,
        "Faqat JSON fayl (sessiya.questions.v1) yuboriladi",
        "JSON_ONLY",
      );
    const { result } = await this.importer.parseWithImages(file);
    const whole = result.errors.find((e) => e.at === 0);
    if (whole) throw new BadRequestException(whole.message);
    if (result.questions.length === 0)
      throw withCode(
        BadRequestException,
        "Faylda to'g'ri savol yo'q",
        "NO_VALID_QUESTIONS",
      );
    const sha = createHash("sha256").update(file.buffer).digest("hex");

    const repeat = await this.repeat(teacherId, input.clientRequestId, subjectId, sha, file.images);
    if (repeat) return { created: false, submission: repeat };

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        // One submit at a time per teacher keeps the pending cap exact.
        await tx.$executeRaw`SELECT 1 FROM users WHERE id = ${teacherId}::uuid FOR UPDATE`;
        const pending = await tx.questionSubmission.count({
          where: { teacherId, status: "PENDING" },
        });
        if (pending >= MAX_PENDING)
          throw withCode(
            ConflictException,
            `Tekshiruvni kutayotgan fayllar ${MAX_PENDING} tadan oshmasin`,
            "TOO_MANY_PENDING",
          );
        const row = await tx.questionSubmission.create({
          data: {
            subjectId,
            teacherId,
            clientRequestId: input.clientRequestId,
            fileName: file.originalname.slice(0, 255),
            content: new Uint8Array(file.buffer),
            contentSha256: sha,
            images: file.images ?? {},
            questionCount: result.questions.length,
            title: input.title || null,
            note: input.note || null,
          },
          select: { id: true },
        });
        return row.id;
      });
      return { created: true, submission: await this.mine(teacherId, id) };
    } catch (err) {
      // A parallel retry with the same clientRequestId won the insert.
      const again = await this.repeat(teacherId, input.clientRequestId, subjectId, sha, file.images);
      if (again) return { created: false, submission: again };
      throw err;
    }
  }

  private async repeat(
    teacherId: string,
    clientRequestId: string,
    subjectId: string,
    sha: string,
    images: UploadedImport["images"] = {},
  ): Promise<SubmissionDetail | null> {
    const found = await this.prisma.questionSubmission.findUnique({
      where: { teacherId_clientRequestId: { teacherId, clientRequestId } },
      select: { id: true, subjectId: true, contentSha256: true, images: true },
    });
    if (!found) return null;
    if (found.subjectId !== subjectId || found.contentSha256 !== sha || !sameImages(storedImages(found.images), images))
      throw withCode(
        ConflictException,
        "This clientRequestId was already used for another file",
        "CLIENT_REQUEST_ID_REUSED",
      );
    return this.mine(teacherId, found.id);
  }

  async listMine(
    teacherId: string,
    { status, subjectId, page = 1 }: Partial<ListMine>,
  ): Promise<Page<SubmissionRow>> {
    const where: Prisma.QuestionSubmissionWhereInput = {
      teacherId,
      ...(status && { status }),
      ...(subjectId && { subjectId }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.questionSubmission.findMany({
        where,
        select: rowSelect,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.questionSubmission.count({ where }),
    ]);
    return { items: rows.map((r) => own(toRow(r))), total, page, pageSize: PAGE_SIZE };
  }

  /** One of the teacher's own submissions; someone else's is 404. */
  async mine(teacherId: string, id: string): Promise<SubmissionDetail> {
    const row = await this.prisma.questionSubmission.findFirst({
      where: { id, teacherId },
      select: detailSelect,
    });
    if (!row) throw new NotFoundException();
    return own(toDetail(row));
  }

  async fileMine(teacherId: string, id: string): Promise<SubmissionFile> {
    return this.file({ id, teacherId });
  }

  async withdraw(teacherId: string, id: string): Promise<SubmissionDetail> {
    const { count } = await this.prisma.questionSubmission.updateMany({
      where: { id, teacherId, status: "PENDING" },
      data: { status: "WITHDRAWN", withdrawnAt: new Date() },
    });
    if (count === 0) {
      await this.mine(teacherId, id); // 404 when it is not theirs
      throw notPending();
    }
    return this.mine(teacherId, id);
  }

  // ────────────────────────────── admin ──────────────────────────────

  /** Pending ones oldest first (a queue); any other filter newest first. */
  async list({
    status,
    subjectId,
    teacherId,
    page = 1,
  }: Partial<ListAll>): Promise<Page<AdminSubmissionRow>> {
    const where: Prisma.QuestionSubmissionWhereInput = {
      ...(status && { status }),
      ...(subjectId && { subjectId }),
      ...(teacherId && { teacherId }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.questionSubmission.findMany({
        where,
        select: rowSelect,
        orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.questionSubmission.count({ where }),
    ]);
    return { items: rows.map(toRow), total, page, pageSize: PAGE_SIZE };
  }

  async get(id: string): Promise<AdminSubmissionDetail> {
    const row = await this.prisma.questionSubmission.findUnique({
      where: { id },
      select: { ...detailSelect, subjectId: true, fileName: true, content: true, images: true },
    });
    if (!row) throw new NotFoundException();
    const { subjectId, fileName, content, images, ...detail } = row;
    const review = await this.importer
      .review(subjectId, { originalname: fileName, buffer: Buffer.from(content), images: storedImages(images) })
      .catch((err: unknown) => {
        if (err instanceof NotFoundException) return null;
        throw err;
      });
    return { ...toDetail(detail), review };
  }

  async fileAny(id: string): Promise<SubmissionFile> {
    return this.file({ id });
  }

  /**
   * Publishes the stored file in one transaction: the submission row is
   * locked (a second admin gets 409), then the subject (D70). The subject
   * must still be live; it need not still be assigned to the teacher.
   */
  async publish(
    adminId: string,
    id: string,
    input: Publish,
  ): Promise<AdminSubmissionDetail> {
    await this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM question_submissions WHERE id = ${id}::uuid FOR UPDATE`;
        if (locked.length === 0) throw new NotFoundException();
        const sub = await tx.questionSubmission.findUniqueOrThrow({
          where: { id },
          select: {
            status: true,
            teacherId: true,
            subjectId: true,
            fileName: true,
            content: true,
            images: true,
            subject: { select: { archivedAt: true, deletedAt: true } },
          },
        });
        if (sub.status !== "PENDING") throw notPending();
        if (sub.subject.archivedAt || sub.subject.deletedAt)
          throw withCode(
            UnprocessableEntityException,
            "The subject is archived or deleted",
            "SUBJECT_NOT_LIVE",
          );
        const { result } = await this.importer.parseWithImages({
          originalname: sub.fileName,
          buffer: Buffer.from(sub.content),
          images: storedImages(sub.images),
        });
        const done = await this.importer.publishParsed(tx, sub.subjectId, result, {
          createdById: sub.teacherId,
          skip: input.skip,
          includeDuplicates: input.includeDuplicates,
        });
        if (done.created === 0)
          throw withCode(
            UnprocessableEntityException,
            "Nothing would be published; reject the submission instead",
            "NOTHING_TO_PUBLISH",
          );
        const comment = new Map(input.comments?.map((c) => [c.at, c.comment]));
        const notes: ReviewNote[] = done.items.map((item) => ({
          ...item,
          ...(comment.has(item.at) && { comment: comment.get(item.at) }),
        }));
        const now = new Date();
        await tx.questionSubmission.update({
          where: { id },
          data: {
            status:
              done.skippedByAdmin + done.skippedDuplicates === 0
                ? "PUBLISHED"
                : "PARTIALLY_PUBLISHED",
            reviewedById: adminId,
            reviewedAt: now,
            adminComment: input.adminComment || null,
            reviewNotes: notes as unknown as Prisma.InputJsonArray,
            createdCount: done.created,
            firstNumber: done.firstNumber,
            lastNumber: done.lastNumber,
          },
        });
        await logAdminAction(tx, {
          adminId,
          action: "PUBLISH_SUBMISSION",
          targetType: "question_submissions",
          targetId: id,
          targetUserId: sub.teacherId,
          details: {
            subjectId: sub.subjectId,
            created: done.created,
            firstNumber: done.firstNumber,
            lastNumber: done.lastNumber,
          },
        });
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    return this.get(id);
  }

  async reject(adminId: string, id: string, input: Reject): Promise<AdminSubmissionDetail> {
    await this.prisma.$transaction(async (tx) => {
      const notes: ReviewNote[] | undefined = input.comments?.map((c) => ({
        at: c.at,
        decision: "SKIPPED_BY_ADMIN",
        comment: c.comment,
      }));
      const { count } = await tx.questionSubmission.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: "REJECTED",
          reviewedById: adminId,
          reviewedAt: new Date(),
          adminComment: input.adminComment,
          ...(notes?.length && {
            reviewNotes: notes as unknown as Prisma.InputJsonArray,
          }),
        },
      });
      const sub = await tx.questionSubmission.findUnique({
        where: { id },
        select: { teacherId: true, subjectId: true },
      });
      if (!sub) throw new NotFoundException();
      if (count === 0) throw notPending();
      await logAdminAction(tx, {
        adminId,
        action: "REJECT_SUBMISSION",
        targetType: "question_submissions",
        targetId: id,
        targetUserId: sub.teacherId,
        note: input.adminComment,
        details: { subjectId: sub.subjectId },
      });
    });
    return this.get(id);
  }

  private async file(where: Prisma.QuestionSubmissionWhereInput): Promise<SubmissionFile> {
    const row = await this.prisma.questionSubmission.findFirst({
      where,
      select: { fileName: true, content: true },
    });
    if (!row) throw new NotFoundException();
    return { fileName: row.fileName, content: Buffer.from(row.content) };
  }
}
