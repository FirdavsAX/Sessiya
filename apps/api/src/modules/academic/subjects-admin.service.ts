import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from "@nestjs/common";
import { z } from "zod";
import { Prisma, type InstitutionKind } from "../../generated/prisma/client.js";
import { notFound, unique } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction } from "../access/admin-journal.js";
import { syncSamples } from "../questions/question-samples.js";
import { examTotalFor, PASS_PERCENT } from "./exam-rules.js";

const name = z.string().trim().min(1).max(200);
/** Optional text: an empty string clears it (null). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

/** Exam settings per subject (docs/05). Ranges match the CHECKs in the database. */
const settings = {
  examQuestionCount: z.number().int().min(5).max(100),
  /** Optional: derived from the question count; if sent, it must match (D85) */
  examTotalPoints: z.number().min(1).max(200),
  examPassPercent: z.number().int().min(1).max(100),
  examTimeLimitMinutes: z.number().int().min(5).max(180),
  examMaxMultipleChoice: z.number().int().min(0).max(50),
  freeSampleCount: z.number().int().min(0).max(50),
};

const subjectFields = z.object({
  name,
  code: optionalText(30),
  description: optionalText(2000),
  /** Whole so'm: >= 1 for a university subject, 0 for a school subject (D111, checked in the service) */
  priceAmount: z.number().int().min(0).max(100_000_000),
  isPublished: z.boolean().optional(),
  ...settings,
});

export const createSubjectSchema = subjectFields.partial({
  isPublished: true,
  examQuestionCount: true,
  examTotalPoints: true,
  examPassPercent: true,
  examTimeLimitMinutes: true,
  examMaxMultipleChoice: true,
  freeSampleCount: true,
});
export const updateSubjectSchema = subjectFields.partial();


export type CreateSubject = z.infer<typeof createSubjectSchema>;
export type UpdateSubject = z.infer<typeof updateSubjectSchema>;

const subjectSelect = {
  id: true,
  programTermId: true,
  name: true,
  code: true,
  description: true,
  priceAmount: true,
  isPublished: true,
  examQuestionCount: true,
  examTotalPoints: true,
  examPassPercent: true,
  examTimeLimitMinutes: true,
  examMaxMultipleChoice: true,
  freeSampleCount: true,
  /** Archived: closed for students, read-only for admins until restored */
  archivedAt: true,
} satisfies Prisma.SubjectSelect;
export type AdminSubject = Omit<
  Prisma.SubjectGetPayload<{ select: typeof subjectSelect }>,
  "examTotalPoints"
> & {
  examTotalPoints: number;
  /** Published questions (D69: needed for publishing) */
  questionCount: number;
};
const counts = {
  _count: {
    select: { questions: { where: { status: "PUBLISHED" } } },
  },
} satisfies Prisma.SubjectSelect;
type Counts = { _count: { questions: number } };
const withCounts = <T extends Counts & { examTotalPoints: Prisma.Decimal }>({
  _count,
  ...subject
}: T) => ({
  ...subject,
  examTotalPoints: Number(subject.examTotalPoints),
  questionCount: _count.questions,
});
export interface AdminSubjectDetail extends AdminSubject {
  term: {
    id: string;
    course: number;
    semester: number;
    program: { id: string; name: string };
  };
  university: { id: string; name: string; kind: InstitutionKind };
}

const DUPLICATE_SUBJECT = "This term already has a subject with this name";

/**
 * Admin side of subjects (M3, D64). An unpublished subject is hidden from
 * the catalog, but students who bought it keep access (D34). Archiving closes
 * it for everyone; only an archived subject can be deleted for good (D109).
 * Attempts copy the settings when they start, so a change affects new attempts only.
 */
export type SubjectOption = {
  id: string;
  name: string;
  code: string | null;
  priceAmount: number;
  place: string;
  /** School subject (D111): pickers for codes and grants leave it out */
  isFree: boolean;
};

/** A row of the archive (admin "Arxiv" section). */
export type ArchivedSubject = SubjectOption & { archivedAt: Date; questionCount: number };

/** What a permanent delete did: removed the row, or hid it because history points at it. */
export interface DeletedSubject {
  id: string;
  removed: boolean;
}

/** Live, not archived: the only subjects admins edit and pickers offer. */
const ACTIVE = { archivedAt: null, deletedAt: null } as const;

const placeSelect = {
  programTerm: {
    select: { course: true, semester: true, program: { select: { name: true, university: { select: { name: true, kind: true } } } } },
  },
} satisfies Prisma.SubjectSelect;
type PlaceRow = Prisma.SubjectGetPayload<{ select: typeof placeSelect }>;
const placeOf = ({ programTerm: t }: PlaceRow): string =>
  t.program.university.kind === "SCHOOL"
    ? `${t.program.university.name} · ${t.program.name}`
    : `${t.program.university.name} · ${t.program.name} · ${t.course}-kurs ${t.semester}-semestr`;

/** D111: a school subject is free (0), a university subject costs at least 1 so'm. */
function checkPrice(kind: InstitutionKind, price: number): void {
  if (kind === "SCHOOL" && price !== 0)
    throw new UnprocessableEntityException("A school subject is free: price must be 0");
  if (kind === "UNIVERSITY" && price < 1)
    throw new BadRequestException("A university subject needs a price of at least 1");
}

@Injectable()
export class SubjectsAdminService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every subject for pickers (grant access, codes): name, price and where it belongs. */
  async options(): Promise<SubjectOption[]> {
    const rows = await this.prisma.subject.findMany({
      where: ACTIVE,
      select: { id: true, name: true, code: true, priceAmount: true, ...placeSelect },
      orderBy: [{ name: "asc" }],
    });
    return rows.map(({ programTerm, ...s }) => ({
      ...s,
      place: placeOf({ programTerm }),
      isFree: programTerm.program.university.kind === "SCHOOL",
    }));
  }

  /** Archived subjects, newest first; permanently deleted ones are not listed. */
  async archived(): Promise<ArchivedSubject[]> {
    const rows = await this.prisma.subject.findMany({
      where: { archivedAt: { not: null }, deletedAt: null },
      select: { id: true, name: true, code: true, priceAmount: true, archivedAt: true, ...placeSelect, ...counts },
      orderBy: [{ archivedAt: "desc" }],
    });
    return rows.map(({ programTerm, _count, archivedAt, ...s }) => ({
      ...s,
      archivedAt: archivedAt!,
      questionCount: _count.questions,
      place: placeOf({ programTerm }),
      isFree: programTerm.program.university.kind === "SCHOOL",
    }));
  }

  async listSubjects(programTermId: string): Promise<AdminSubject[]> {
    await this.prisma.programTerm
      .findUniqueOrThrow({ where: { id: programTermId } })
      .catch(notFound);
    const rows = await this.prisma.subject.findMany({
      // Archived subjects live in the archive section
      where: { programTermId, ...ACTIVE },
      select: { ...subjectSelect, ...counts },
      orderBy: { name: "asc" },
    });
    return rows.map(withCounts);
  }

  async createSubject(
    programTermId: string,
    input: CreateSubject,
  ): Promise<AdminSubject> {
    const questionCount = input.examQuestionCount ?? 25;
    checkMultipleChoice(questionCount, input.examMaxMultipleChoice ?? 12);
    checkExamRules(questionCount, input);
    const term = await this.prisma.programTerm
      .findUniqueOrThrow({
        where: { id: programTermId },
        select: { program: { select: { university: { select: { kind: true } } } } },
      })
      .catch(notFound);
    checkPrice(term.program.university.kind, input.priceAmount);
    const subject = await unique(DUPLICATE_SUBJECT, () =>
      this.prisma.subject.create({
        data: {
          programTermId,
          ...input,
          examTotalPoints: examTotalFor(questionCount),
          examPassPercent: PASS_PERCENT,
        },
        select: subjectSelect,
      }),
    );
    return {
      ...subject,
      examTotalPoints: Number(subject.examTotalPoints),
      questionCount: 0,
    };
  }

  async getSubject(id: string): Promise<AdminSubjectDetail> {
    const row = await this.prisma.subject
      .findUniqueOrThrow({
        where: { id, deletedAt: null },
        select: {
          ...subjectSelect,
          ...counts,
          programTerm: {
            select: {
              id: true,
              course: true,
              semester: true,
              program: {
                select: {
                  id: true,
                  name: true,
                  university: { select: { id: true, name: true, kind: true } },
                },
              },
            },
          },
        },
      })
      .catch(notFound);
    const { programTerm, ...subject } = withCounts(row);
    const { program, ...term } = programTerm;
    const { university, ...programInfo } = program;
    return {
      ...subject,
      term: { ...term, program: programInfo },
      university,
    };
  }

  /**
   * A published subject needs at least `examQuestionCount` published questions,
   * since every exam draws that many at random (D69). Changing the sample count
   * re-syncs the samples (D37).
   */
  async updateSubject(id: string, input: UpdateSubject): Promise<AdminSubject> {
    const row = await unique(DUPLICATE_SUBJECT, () =>
      this.prisma.$transaction(async (tx) => {
        const current = await tx.subject
          .findUniqueOrThrow({
            where: { id, deletedAt: null },
            select: {
              examQuestionCount: true,
              examMaxMultipleChoice: true,
              isPublished: true,
              archivedAt: true,
              programTerm: { select: { program: { select: { university: { select: { kind: true } } } } } },
              ...counts,
            },
          })
          .catch(notFound);
        if (current.archivedAt)
          throw new ConflictException("Restore the subject before changing it");
        if (input.priceAmount !== undefined)
          checkPrice(current.programTerm.program.university.kind, input.priceAmount);
        const questionCount =
          input.examQuestionCount ?? current.examQuestionCount;
        checkMultipleChoice(
          questionCount,
          input.examMaxMultipleChoice ?? current.examMaxMultipleChoice,
        );
        checkExamRules(questionCount, input);
        if (
          (input.isPublished ?? current.isPublished) &&
          current._count.questions < questionCount
        ) {
          throw new BadRequestException(
            `A published subject needs at least ${questionCount} published questions (has ${current._count.questions})`,
          );
        }
        const updated = await tx.subject.update({
          where: { id },
          data: {
            ...input,
            // Total and pass mark always follow the rules (D85)
            examTotalPoints: examTotalFor(questionCount),
            examPassPercent: PASS_PERCENT,
          },
          select: { id: true },
        });
        if (input.freeSampleCount !== undefined)
          await syncSamples(tx, updated.id);
        return tx.subject.findUniqueOrThrow({
          where: { id },
          select: { ...subjectSelect, ...counts },
        });
      }),
    );
    return withCounts(row);
  }

  /**
   * Archives a subject: it leaves the catalog, "my subjects", new attempts,
   * duels, codes and grants at once (backend checks, OPEN_SUBJECT). Purchases,
   * access rows, results and points are not touched, so restoring opens it
   * again for those who bought it. `is_published` is not changed.
   */
  archive(id: string, adminId: string): Promise<AdminSubject> {
    return this.prisma.$transaction(async (tx) => {
      const subject = await tx.subject
        .findUniqueOrThrow({ where: { id, deletedAt: null }, select: { name: true, archivedAt: true } })
        .catch(notFound);
      if (subject.archivedAt) throw new ConflictException("The subject is already archived");
      const { count } = await tx.subject.updateMany({ where: { id, ...ACTIVE }, data: { archivedAt: new Date() } });
      if (count !== 1) throw new ConflictException("The subject was changed meanwhile");
      await logAdminAction(tx, {
        adminId,
        action: "ARCHIVE_SUBJECT",
        targetType: "subjects",
        targetId: id,
        details: { name: subject.name },
      });
      return withCounts(await tx.subject.findUniqueOrThrow({ where: { id }, select: { ...subjectSelect, ...counts } }));
    });
  }

  /** Back from the archive, as it was before (published or not, same access rows). */
  restore(id: string, adminId: string): Promise<AdminSubject> {
    return this.prisma.$transaction(async (tx) => {
      const subject = await tx.subject
        .findUniqueOrThrow({ where: { id, deletedAt: null }, select: { name: true, archivedAt: true } })
        .catch(notFound);
      if (!subject.archivedAt) throw new ConflictException("The subject is not archived");
      const { count } = await tx.subject.updateMany({
        where: { id, archivedAt: { not: null }, deletedAt: null },
        data: { archivedAt: null },
      });
      if (count !== 1) throw new ConflictException("The subject was changed meanwhile");
      await logAdminAction(tx, {
        adminId,
        action: "RESTORE_SUBJECT",
        targetType: "subjects",
        targetId: id,
        details: { name: subject.name },
      });
      return withCounts(await tx.subject.findUniqueOrThrow({ where: { id }, select: { ...subjectSelect, ...counts } }));
    });
  }

  /**
   * Permanent delete of an archived subject (hybrid). With no purchases,
   * access, codes, sales, attempts, practice results or duels, the subject is
   * removed with its topics, questions, options and agent assignments.
   * Otherwise those records need it, so it only gets `deleted_at`: hidden
   * everywhere and never restored; purchases, payments, results and points
   * stay as they are. Its name stays taken in its term.
   */
  remove(id: string, adminId: string): Promise<DeletedSubject> {
    return this.prisma.$transaction(async (tx) => {
      const subject = await tx.subject
        .findUniqueOrThrow({
          where: { id, deletedAt: null },
          select: {
            name: true,
            archivedAt: true,
            _count: {
              select: {
                purchases: true,
                access: true,
                codes: true,
                agentSales: true,
                attempts: true,
                practiceSummaries: true,
                duels: true,
              },
            },
          },
        })
        .catch(notFound);
      if (!subject.archivedAt) throw new ConflictException("Archive the subject before deleting it permanently");
      const history = Object.values(subject._count).some((n) => n > 0);
      // Assignments are rights, not history: they go either way
      await tx.agentSubject.deleteMany({ where: { subjectId: id } });
      if (history) {
        const { count } = await tx.subject.updateMany({
          where: { id, archivedAt: { not: null }, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        if (count !== 1) throw new ConflictException("The subject was changed meanwhile");
      } else {
        await tx.questionOption.deleteMany({ where: { question: { subjectId: id } } });
        await tx.question.updateMany({ where: { subjectId: id, replacesId: { not: null } }, data: { replacesId: null } });
        await tx.question.deleteMany({ where: { subjectId: id } });
        await tx.topic.deleteMany({ where: { subjectId: id } });
        // Fails (FK) if a purchase or attempt appeared meanwhile: nothing is lost
        await tx.subject.delete({ where: { id } });
      }
      await logAdminAction(tx, {
        adminId,
        action: "DELETE_SUBJECT",
        targetType: "subjects",
        targetId: id,
        details: { name: subject.name, removed: !history },
      });
      return { id, removed: !history };
    });
  }
}

/** D26: multiple-choice questions never outnumber single-choice ones. */
function checkMultipleChoice(
  questionCount: number,
  maxMultipleChoice: number,
): void {
  if (maxMultipleChoice * 2 > questionCount) {
    throw new BadRequestException(
      `examMaxMultipleChoice must be at most half of examQuestionCount (${Math.floor(questionCount / 2)})`,
    );
  }
}

/** D85: total points and pass percent must agree with the confirmed rules. */
function checkExamRules(
  questionCount: number,
  input: { examTotalPoints?: number; examPassPercent?: number },
): void {
  const total = examTotalFor(questionCount);
  if (input.examTotalPoints !== undefined && input.examTotalPoints !== total) {
    throw new BadRequestException(
      `examTotalPoints must be ${total} (${questionCount} questions × 1.2)`,
    );
  }
  if (
    input.examPassPercent !== undefined &&
    input.examPassPercent !== PASS_PERCENT
  ) {
    throw new BadRequestException(`examPassPercent must be ${PASS_PERCENT}`);
  }
}
