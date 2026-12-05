import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { notFound, unique } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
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
  /** Whole so'm */
  priceAmount: z.number().int().min(1).max(100_000_000),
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
  university: { id: string; name: string };
}

const DUPLICATE_SUBJECT = "This term already has a subject with this name";

/**
 * Admin side of subjects (M3, D64). Nothing is deleted: an unpublished
 * subject is hidden from the catalog, but students who bought it keep access (D34).
 * Attempts copy the settings when they start, so a change affects new attempts only.
 */
export type SubjectOption = { id: string; name: string; code: string | null; priceAmount: number; place: string };

@Injectable()
export class SubjectsAdminService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every subject for pickers (grant access, codes): name, price and where it belongs. */
  async options(): Promise<SubjectOption[]> {
    const rows = await this.prisma.subject.findMany({
      select: {
        id: true,
        name: true,
        code: true,
        priceAmount: true,
        programTerm: {
          select: { course: true, semester: true, program: { select: { name: true, university: { select: { name: true } } } } },
        },
      },
      orderBy: [{ name: "asc" }],
    });
    return rows.map(({ programTerm: t, ...s }) => ({
      ...s,
      place: `${t.program.university.name} · ${t.program.name} · ${t.course}-kurs ${t.semester}-semestr`,
    }));
  }

  async listSubjects(programTermId: string): Promise<AdminSubject[]> {
    await this.prisma.programTerm
      .findUniqueOrThrow({ where: { id: programTermId } })
      .catch(notFound);
    const rows = await this.prisma.subject.findMany({
      where: { programTermId },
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
        where: { id },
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
                  university: { select: { id: true, name: true } },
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
            where: { id },
            select: {
              examQuestionCount: true,
              examMaxMultipleChoice: true,
              isPublished: true,
              ...counts,
            },
          })
          .catch(notFound);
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
