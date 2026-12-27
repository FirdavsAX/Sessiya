import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { notFound } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction, logAdminActions } from "../access/admin-journal.js";
import {
  ImagesService,
  imageSelect,
  type ImageView,
} from "../images/images.service.js";
import { areasSchema, asAreas, type Area } from "../attempts/hotspot.js";
import { QuestionImportService } from "./question-import.service.js";
import { finishQuestion } from "./import/parsed-question.js";
import { syncSamples } from "./question-samples.js";
import {
  moveToFixedVersion,
  removeFromCollections,
} from "../collections/collection-positions.js";
import { moveNotStartedAssessments } from "../assessments/assessment-codes.js";

export const listQuestionsSchema = z.object({
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
  /** Question number (D70) or words from the text */
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const fixQuestionSchema = z.object({
  text: z.string().max(5000),
  explanation: z.string().max(5000).nullish(),
  /** Left out: the image stays; null removes it (D140) */
  imageId: z.uuid().nullish(),
  /** Matching and ordering: in the right order; the type itself never changes (D142) */
  options: z
    .array(z.object({
        text: z.string().max(1000),
        correct: z.boolean(),
        /** Matching only: the left side of the pair (D142) */
        prompt: z.string().max(1000).optional(),
      }))
    .max(20)
    .default([]),
  /** HOTSPOT: the new areas; left out, they stay (D141) */
  areas: areasSchema.nullish(),
});

/** A HOTSPOT question made in the admin panel (D141). */
export const createHotspotSchema = z.object({
  text: z.string().max(5000),
  explanation: z.string().max(5000).nullish(),
  imageId: z.uuid(),
  areas: areasSchema,
});

export type ListQuestions = z.infer<typeof listQuestionsSchema>;
export type FixQuestion = z.infer<typeof fixQuestionSchema>;
export type CreateHotspot = z.infer<typeof createHotspotSchema>;

const questionSelect = {
  id: true,
  position: true,
  type: true,
  status: true,
  text: true,
  image: { select: imageSelect },
  hotspotAreas: true,
  sourceId: true,
  explanation: true,
  isSample: true,
  replacesId: true,
  /** Set when a fix replaced it (D53): such an archived question cannot be restored */
  replacedBy: { select: { id: true } },
  createdAt: true,
  createdBy: { select: { id: true, displayName: true, role: true } },
  options: {
    select: { id: true, position: true, text: true, prompt: true, isCorrect: true },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.QuestionSelect;

type QuestionRow = Prisma.QuestionGetPayload<{ select: typeof questionSelect }>;
export type AdminQuestion = Omit<QuestionRow, "image" | "hotspotAreas"> & {
  /** HOTSPOT only (D141) */
  areas: Area[] | null;
  image: (ImageView & { id: string }) | null;
};

/** What a permanent delete did: removed the row, or hid it because history points at it. */
export interface DeletedQuestion {
  id: string;
  removed: boolean;
}
/** How many questions one bulk archive moved. */
export interface ArchivedQuestions {
  archived: number;
}
export interface QuestionPage {
  items: AdminQuestion[];
  total: number;
  page: number;
  pageSize: number;
}

const PAGE_SIZE = 50;

/** Who makes a fix: an admin. Agents no longer fix questions (D128). */
export interface Editor {
  id: string;
}

/**
 * Admin view of a subject's questions. A published question and its options
 * never change (D53): only its status (→ ARCHIVED) and the sample mark move.
 * A fix is a copy that keeps the number and the sample mark.
 */
@Injectable()
export class QuestionsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly images: ImagesService,
    private readonly importer: QuestionImportService,
  ) {}

  private view({ hotspotAreas, ...q }: QuestionRow): AdminQuestion {
    return {
      ...q,
      areas: asAreas(hotspotAreas),
      image: q.image && { id: q.image.id, ...this.images.view(q.image) },
    };
  }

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
    return { items: items.map((q) => this.view(q)), total, page, pageSize: PAGE_SIZE };
  }

  async get(id: string): Promise<AdminQuestion> {
    return this.view(
      await this.prisma.question
        .findUniqueOrThrow({
          where: { id, deletedAt: null },
          select: questionSelect,
        })
        .catch(notFound),
    );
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
      return this.view(
        await tx.question.findUniqueOrThrow({
          where: { id },
          select: questionSelect,
        }),
      );
    });
  }

  /**
   * Archives every live question of a subject at once: the same effect and the
   * same journal row per question as `archive`, all or nothing. An archived
   * subject is read-only (D109).
   */
  archiveAll(subjectId: string, adminId: string): Promise<ArchivedQuestions> {
    return this.prisma.$transaction(
      async (tx) => {
        // Same lock as the import and restore, so none of them slips in between
        await tx.$queryRaw`SELECT id FROM subjects WHERE id = ${subjectId}::uuid FOR UPDATE`;
        const subject = await tx.subject
          .findUniqueOrThrow({
            where: { id: subjectId, deletedAt: null },
            select: { archivedAt: true },
          })
          .catch(notFound);
        if (subject.archivedAt)
          throw new ConflictException("The subject is archived");
        // No samples are left to draw: nothing stays published
        const rows = await tx.question.updateManyAndReturn({
          where: { subjectId, status: { not: "ARCHIVED" }, deletedAt: null },
          data: { status: "ARCHIVED", isSample: false },
          select: { id: true, position: true },
        });
        await logAdminActions(
          tx,
          rows.map((q) => ({
            adminId,
            action: "ARCHIVE_QUESTION",
            targetType: "questions",
            targetId: q.id,
            details: { subjectId, number: q.position, all: true },
          })),
        );
        return { archived: rows.length };
      },
      { timeout: 30_000 },
    );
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
      return this.view(
        await tx.question.findUniqueOrThrow({
          where: { id },
          select: questionSelect,
        }),
      );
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
            _count: { select: { attemptQuestions: true, duelQuestions: true, assessments: true } },
          },
        })
        .catch(notFound);
      if (question.status !== "ARCHIVED")
        throw new ConflictException(
          "Archive the question before deleting it permanently",
        );
      // Collections only point at questions; membership is not history
      await removeFromCollections(tx, id);
      const used =
        !!question.replacedBy ||
        question._count.attemptQuestions > 0 ||
        question._count.duelQuestions > 0 ||
        // A published assessment's frozen pool is history too (D132)
        question._count.assessments > 0;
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

  /**
   * Publishes one HOTSPOT question at once, through the import: the same
   * checks, the next free number, the samples (D69, D141). The same question
   * again is refused.
   */
  async createHotspot(subjectId: string, input: CreateHotspot, adminId: string): Promise<AdminQuestion> {
    await this.prisma.subject
      .findUniqueOrThrow({ where: { id: subjectId, deletedAt: null }, select: { id: true } })
      .catch(notFound);
    const image = await this.prisma.questionImage.findUnique({
      where: { id: input.imageId },
      select: { id: true, sha256: true },
    });
    if (!image) throw new BadRequestException("Unknown image");
    const checked = finishQuestion({
      at: 1,
      topic: null,
      text: input.text,
      explanation: input.explanation ?? null,
      options: [],
      areas: input.areas,
      image,
    });
    if ("error" in checked) throw new BadRequestException(checked.error);
    const { items } = await this.prisma.$transaction((tx) =>
      this.importer.publishParsed(tx, subjectId, { questions: [checked.question], errors: [], warnings: [] }, { createdById: adminId }),
    );
    const id = items[0]?.questionId;
    if (!id) throw new ConflictException("The subject already has this question");
    return this.get(id);
  }

  /**
   * Copy-and-fix (D53): the new question takes the old one's number; the old
   * one is archived. The new version records who made it (D108).
   */
  fix(id: string, input: FixQuestion, editor: Editor): Promise<AdminQuestion> {
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.question
        .findUniqueOrThrow({
          where: { id },
          select: {
            subjectId: true,
            topicId: true,
            type: true,
            status: true,
            position: true,
            isSample: true,
            sourceId: true,
            hotspotAreas: true,
            image: { select: { id: true, sha256: true } },
          },
        })
        .catch(notFound);
      if (old.status !== "PUBLISHED")
        throw new ConflictException("Only a published question can be fixed");
      const image =
        input.imageId === undefined
          ? old.image
          : input.imageId &&
            (await tx.questionImage.findUnique({
              where: { id: input.imageId },
              select: { id: true, sha256: true },
            }));
      if (input.imageId && !image)
        throw new BadRequestException("Unknown image");
      const checked = finishQuestion({
        at: old.position,
        topic: null,
        // A choice question may still move between one and several right answers
        type: old.type,
        text: input.text,
        explanation: input.explanation ?? null,
        options: input.options,
        areas: input.areas ?? (input.options.length ? null : asAreas(old.hotspotAreas)),
        image: image || null,
        sourceId: old.sourceId,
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
          imageId: q.imageId,
          hotspotAreas: q.areas ?? undefined,
          sourceId: q.sourceId,
          explanation: q.explanation,
          contentHash: q.contentHash,
          isSample: old.isSample,
          replacesId: id,
          createdById: editor.id,
          options: {
            create: q.options.map((o, j) => ({
              position: j + 1,
              text: o.text,
              prompt: o.prompt ?? null,
              isCorrect: o.correct,
            })),
          },
        },
        select: questionSelect,
      });
      // Collections keep their place for the question, now on its new version
      await moveToFixedVersion(tx, id, created.id);
      // Assessments that have not started take the fix too; running ones keep what they started with
      await moveNotStartedAssessments(tx, id, created.id);
      return this.view(created);
    });
  }
}
