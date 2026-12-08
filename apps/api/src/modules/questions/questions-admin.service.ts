import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { notFound } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction } from "../access/admin-journal.js";
import { finishQuestion } from "./import/parsed-question.js";
import { syncSamples } from "./question-samples.js";

export const listQuestionsSchema = z.object({
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
  /** Question number (D70) or words from the text */
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const fixQuestionSchema = z.object({
  text: z.string().max(5000),
  explanation: z.string().max(5000).nullish(),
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
  /** Set when a fix replaced it (D53): such an archived question cannot be restored */
  replacedBy: { select: { id: true } },
  createdAt: true,
  createdBy: { select: { id: true, displayName: true, role: true } },
  options: {
    select: { id: true, position: true, text: true, isCorrect: true },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.QuestionSelect;

export type AdminQuestion = Prisma.QuestionGetPayload<{
  select: typeof questionSelect;
}>;

/** What a permanent delete did: removed the row, or hid it because history points at it. */
export interface DeletedQuestion {
  id: string;
  removed: boolean;
}
export interface QuestionPage {
  items: AdminQuestion[];
  total: number;
  page: number;
  pageSize: number;
}

const PAGE_SIZE = 50;

/** Who makes a fix: an admin, or an agent limited to the subjects assigned to them (D108). */
export interface Editor {
  id: string;
  agent: boolean;
}

/**
 * Admin view of a subject's questions. A published question and its options
 * never change (D53): only its status (→ ARCHIVED) and the sample mark move.
 * A fix is a copy that keeps the number and the sample mark.
 */
@Injectable()
export class QuestionsAdminService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    subjectId: string,
    { status, q, page = 1 }: Partial<ListQuestions>,
  ): Promise<QuestionPage> {
    await this.prisma.subject
      .findUniqueOrThrow({
        where: { id: subjectId, deletedAt: null },
        select: { id: true },
      })
      .catch(notFound);
    const number = q && /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
    const where: Prisma.QuestionWhereInput = {
      subjectId,
      // A permanently deleted question is gone from every list
      deletedAt: null,
      ...(status && { status }),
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
      .findUniqueOrThrow({
        where: { id, deletedAt: null },
        select: questionSelect,
      })
      .catch(notFound);
  }

  /** The subject of a question that is not permanently deleted; 404 otherwise. */
  async subjectOf(id: string): Promise<string> {
    const { subjectId } = await this.prisma.question
      .findUniqueOrThrow({
        where: { id, deletedAt: null },
        select: { subjectId: true },
      })
      .catch(notFound);
    return subjectId;
  }

  /**
   * Hides a question from new attempts; old attempts keep showing it. A sample
   * is replaced. Admins only, written to the journal (agents cannot, D108).
   */
  archive(id: string, adminId: string): Promise<AdminQuestion> {
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.question
        .findUniqueOrThrow({
          where: { id, deletedAt: null },
          select: { subjectId: true, status: true, position: true },
        })
        .catch(notFound);
      if (question.status === "ARCHIVED")
        throw new ConflictException("The question is already archived");
      const { count } = await tx.question.updateMany({
        where: { id, status: question.status },
        data: { status: "ARCHIVED", isSample: false },
      });
      if (count !== 1)
        throw new ConflictException("The question was changed meanwhile");
      await syncSamples(tx, question.subjectId);
      await logAdminAction(tx, {
        adminId,
        action: "ARCHIVE_QUESTION",
        targetType: "questions",
        targetId: id,
        details: { subjectId: question.subjectId, number: question.position },
      });
      return tx.question.findUniqueOrThrow({
        where: { id },
        select: questionSelect,
      });
    });
  }

  /**
   * Puts an archived question back into new attempts (PUBLISHED; nothing is
   * created as DRAFT). Refused for a question a fix replaced (the newer version
   * is the live one, D53) and while another live question holds its number (D70).
   */
  restore(id: string, adminId: string): Promise<AdminQuestion> {
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.question
        .findUniqueOrThrow({
          where: { id, deletedAt: null },
          select: {
            subjectId: true,
            status: true,
            position: true,
            replacedBy: { select: { id: true } },
          },
        })
        .catch(notFound);
      if (question.status !== "ARCHIVED")
        throw new ConflictException("The question is not archived");
      if (question.replacedBy)
        throw new ConflictException(
          "A fix replaced this question; its newer version is the live one",
        );
      // Lock the subject's live questions so two restores cannot both pass (D70)
      await tx.$queryRaw`SELECT id FROM subjects WHERE id = ${question.subjectId}::uuid FOR UPDATE`;
      const taken = await tx.question.count({
        where: {
          subjectId: question.subjectId,
          position: question.position,
          status: { not: "ARCHIVED" },
        },
      });
      if (taken)
        throw new ConflictException(
          `Another question already has number ${question.position}`,
        );
      const { count } = await tx.question.updateMany({
        where: { id, status: "ARCHIVED", deletedAt: null },
        data: { status: "PUBLISHED" },
      });
      if (count !== 1)
        throw new ConflictException("The question was changed meanwhile");
      await syncSamples(tx, question.subjectId);
      await logAdminAction(tx, {
        adminId,
        action: "RESTORE_QUESTION",
        targetType: "questions",
        targetId: id,
        details: { subjectId: question.subjectId, number: question.position },
      });
      return tx.question.findUniqueOrThrow({
        where: { id },
        select: questionSelect,
      });
    });
  }

  /**
   * Permanent delete of an archived question (hybrid). If no attempt or duel
   * used it and no fix points at it, the row and its options are removed.
   * Otherwise history needs the row (attempts show its text and options), so
   * it only gets `deleted_at`: hidden everywhere, never restored, while old
   * results keep showing it unchanged.
   */
  remove(id: string, adminId: string): Promise<DeletedQuestion> {
    return this.prisma.$transaction(async (tx) => {
      const question = await tx.question
        .findUniqueOrThrow({
          where: { id, deletedAt: null },
          select: {
            subjectId: true,
            status: true,
            position: true,
            replacedBy: { select: { id: true } },
            _count: { select: { attemptQuestions: true, duelQuestions: true } },
          },
        })
        .catch(notFound);
      if (question.status !== "ARCHIVED")
        throw new ConflictException(
          "Archive the question before deleting it permanently",
        );
      const used =
        !!question.replacedBy ||
        question._count.attemptQuestions > 0 ||
        question._count.duelQuestions > 0;
      if (used) {
        const { count } = await tx.question.updateMany({
          where: { id, status: "ARCHIVED", deletedAt: null },
          data: { deletedAt: new Date() },
        });
        if (count !== 1)
          throw new ConflictException("The question was changed meanwhile");
      } else {
        await tx.questionOption.deleteMany({ where: { questionId: id } });
        // Fails (FK) if an attempt or a fix started using it meanwhile: nothing is lost
        await tx.question.delete({ where: { id } });
      }
      await logAdminAction(tx, {
        adminId,
        action: "DELETE_QUESTION",
        targetType: "questions",
        targetId: id,
        details: {
          subjectId: question.subjectId,
          number: question.position,
          removed: !used,
        },
      });
      return { id, removed: !used };
    });
  }

  /** 403 unless an admin assigned this subject to the agent (D108). */
  async assertAgentSubject(
    tx: Prisma.TransactionClient,
    agentId: string,
    subjectId: string,
  ): Promise<void> {
    const row = await tx.agentSubject.findUnique({
      where: { agentId_subjectId: { agentId, subjectId } },
      select: { subject: { select: { archivedAt: true, deletedAt: true } } },
    });
    if (!row)
      throw new ForbiddenException("This subject is not assigned to you");
    // Archived or deleted subjects are not edited by agents
    if (row.subject.archivedAt || row.subject.deletedAt)
      throw new ForbiddenException("This subject is no longer available");
  }

  /** The agent's view of one question: same as the admin's, in assigned subjects only. */
  async getForAgent(agentId: string, id: string): Promise<AdminQuestion> {
    const { subjectId } = await this.prisma.question
      .findUniqueOrThrow({
        where: { id, deletedAt: null },
        select: { subjectId: true },
      })
      .catch(notFound);
    await this.assertAgentSubject(this.prisma, agentId, subjectId);
    return this.get(id);
  }

  async listForAgent(
    agentId: string,
    subjectId: string,
    query: Partial<ListQuestions>,
  ): Promise<QuestionPage> {
    await this.assertAgentSubject(this.prisma, agentId, subjectId);
    return this.list(subjectId, query);
  }

  /**
   * Copy-and-fix (D53): the new question takes the old one's number; the old
   * one is archived. The new version records who made it (D108). An agent's
   * fix works the same and takes effect at once, but only in a subject
   * assigned to them; the subject comes from the question in the database.
   */
  fix(id: string, input: FixQuestion, editor: Editor): Promise<AdminQuestion> {
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.question
        .findUniqueOrThrow({
          where: { id },
          select: {
            subjectId: true,
            topicId: true,
            status: true,
            position: true,
            isSample: true,
          },
        })
        .catch(notFound);
      if (editor.agent)
        await this.assertAgentSubject(tx, editor.id, old.subjectId);
      if (old.status !== "PUBLISHED")
        throw new ConflictException("Only a published question can be fixed");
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
          topicId: old.topicId,
          position: old.position,
          type: q.type,
          status: "PUBLISHED",
          text: q.text,
          explanation: q.explanation,
          contentHash: q.contentHash,
          isSample: old.isSample,
          replacesId: id,
          createdById: editor.id,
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
