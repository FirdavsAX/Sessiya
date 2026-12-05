import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { notFound } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { finishQuestion } from "./import/parsed-question.js";
import { syncSamples } from "./question-samples.js";

export const listQuestionsSchema = z.object({
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
  topicId: z.uuid().optional(),
  /** Question number (D70) or words from the text */
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const fixQuestionSchema = z.object({
  text: z.string().max(5000),
  explanation: z.string().max(5000).nullish(),
  topicId: z.uuid().nullable(),
  options: z
    .array(z.object({ text: z.string().max(1000), correct: z.boolean() }))
    .min(2)
    .max(20),
});

export type ListQuestions = z.infer<typeof listQuestionsSchema>;
export type FixQuestion = z.infer<typeof fixQuestionSchema>;

const questionSelect = {
  id: true,
  position: true,
  type: true,
  status: true,
  text: true,
  explanation: true,
  isSample: true,
  replacesId: true,
  topic: { select: { id: true, name: true } },
  options: {
    select: { id: true, position: true, text: true, isCorrect: true },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.QuestionSelect;

export type AdminQuestion = Prisma.QuestionGetPayload<{
  select: typeof questionSelect;
}>;
export interface QuestionPage {
  items: AdminQuestion[];
  total: number;
  page: number;
  pageSize: number;
}

const PAGE_SIZE = 50;

/**
 * Admin view of a subject's questions. A published question and its options
 * never change (D53): only its status (→ ARCHIVED) and the sample mark move.
 * A fix is a copy that keeps the number, the topic and the sample mark.
 */
@Injectable()
export class QuestionsAdminService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    subjectId: string,
    { status, topicId, q, page = 1 }: Partial<ListQuestions>,
  ): Promise<QuestionPage> {
    await this.prisma.subject
      .findUniqueOrThrow({ where: { id: subjectId }, select: { id: true } })
      .catch(notFound);
    const number = q && /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
    const where: Prisma.QuestionWhereInput = {
      subjectId,
      ...(status && { status }),
      ...(topicId && { topicId }),
      ...(number !== null
        ? { position: number }
        : q
          ? { text: { contains: q, mode: "insensitive" } }
          : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.question.findMany({
        where,
        select: questionSelect,
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.question.count({ where }),
    ]);
    return { items, total, page, pageSize: PAGE_SIZE };
  }

  get(id: string): Promise<AdminQuestion> {
    return this.prisma.question
      .findUniqueOrThrow({ where: { id }, select: questionSelect })
      .catch(notFound);
  }

  /** Hides a question from new attempts; old attempts keep showing it. A sample is replaced. */
  archive(id: string): Promise<AdminQuestion> {
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.question
        .findUniqueOrThrow({
          where: { id },
          select: { subjectId: true, status: true },
        })
        .catch(notFound);
      if (question.status === "ARCHIVED")
        throw new ConflictException("The question is already archived");
      await tx.question.update({
        where: { id },
        data: { status: "ARCHIVED", isSample: false },
      });
      await syncSamples(tx, question.subjectId);
      return tx.question.findUniqueOrThrow({
        where: { id },
        select: questionSelect,
      });
    });
  }

  /** Copy-and-fix (D53): the new question takes the old one's number; the old one is archived. */
  fix(id: string, input: FixQuestion): Promise<AdminQuestion> {
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.question
        .findUniqueOrThrow({
          where: { id },
          select: {
            subjectId: true,
            status: true,
            position: true,
            isSample: true,
          },
        })
        .catch(notFound);
      if (old.status !== "PUBLISHED")
        throw new ConflictException("Only a published question can be fixed");
      if (input.topicId) {
        const topic = await tx.topic.findFirst({
          where: { id: input.topicId, subjectId: old.subjectId },
        });
        if (!topic)
          throw new NotFoundException("Topic not found in this subject");
      }
      const checked = finishQuestion({
        at: old.position,
        topic: null,
        text: input.text,
        explanation: input.explanation ?? null,
        options: input.options,
      });
      if ("error" in checked) throw new BadRequestException(checked.error);
      const q = checked.question;

      // Archive first: only one live question per number (D70).
      const archived = await tx.question.updateMany({
        where: { id, status: "PUBLISHED" },
        data: { status: "ARCHIVED", isSample: false },
      });
      if (archived.count !== 1)
        throw new ConflictException("The question was changed meanwhile");
      const created = await tx.question.create({
        data: {
          subjectId: old.subjectId,
          topicId: input.topicId,
          position: old.position,
          type: q.type,
          status: "PUBLISHED",
          text: q.text,
          explanation: q.explanation,
          contentHash: q.contentHash,
          isSample: old.isSample,
          replacesId: id,
          options: {
            create: q.options.map((o, j) => ({
              position: j + 1,
              text: o.text,
              isCorrect: o.correct,
            })),
          },
        },
        select: questionSelect,
      });
      return created;
    });
  }
}
