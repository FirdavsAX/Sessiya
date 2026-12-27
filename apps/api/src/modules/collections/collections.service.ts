import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import type { CollectionStatus, Prisma, QuestionType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { isPlacement, promptsOf } from "../attempts/answer-check.js";
import { ImagesService, imageSelect, type ImageView } from "../images/images.service.js";
import { withCode } from "../questions/coded-error.js";
import { grantedSubjects, isAdmin, loadSubjectScope, type Actor } from "../permissions/academic-scope.js";
import { canChangeCollection, canCreateCollection, canReadCollection } from "../permissions/collection-policy.js";
import { assertAllowed } from "../permissions/decision.js";
import {
  MAX_COLLECTION_QUESTIONS,
  lockCollection,
  parkPositions,
  parkedSlot,
  renumber,
} from "./collection-positions.js";

type Db = Prisma.TransactionClient;

const purposes = z
  .array(z.enum(["PREPARATION", "ASSESSMENT"]))
  .min(1)
  .max(2)
  .refine((p) => new Set(p).size === p.length, { message: "Purposes must not repeat" });
const title = z.string().trim().min(1).max(200);
const description = z.string().trim().max(2000).nullish();
const questionIds = z
  .array(z.uuid())
  .max(MAX_COLLECTION_QUESTIONS)
  .refine((ids) => new Set(ids).size === ids.length, { message: "Question ids must not repeat" });

export const createCollectionSchema = z.object({
  subjectId: z.uuid(),
  title,
  description,
  purposes,
  /** Optional first questions, in this order */
  questionIds: questionIds.optional(),
});
export const updateCollectionSchema = z
  .object({ title: title.optional(), description, purposes: purposes.optional() })
  .refine((v) => v.title !== undefined || v.description !== undefined || v.purposes !== undefined, {
    message: "Nothing to change",
  });
export const addQuestionsSchema = z.object({
  questionIds: questionIds.min(1),
  /** 1-based place of the first added question; the end of the list by default */
  position: z.int().min(1).optional(),
});
export const reorderSchema = z.object({ questionIds: questionIds.min(1) });
export const listCollectionsSchema = z.object({
  subjectId: z.uuid().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
  purpose: z.enum(["PREPARATION", "ASSESSMENT"]).optional(),
  /** Words from the title */
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

/** Published questions of a subject, for choosing what to add (D130). */
export const listSubjectQuestionsSchema = z.object({
  /** Words from the text, or the question's number */
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type ListSubjectQuestions = z.infer<typeof listSubjectQuestionsSchema>;

export type CreateCollection = z.infer<typeof createCollectionSchema>;
export type UpdateCollection = z.infer<typeof updateCollectionSchema>;
export type AddQuestions = z.infer<typeof addQuestionsSchema>;
export type Reorder = z.infer<typeof reorderSchema>;
export type ListCollections = z.infer<typeof listCollectionsSchema>;

export type { Actor };

const PAGE_SIZE = 50;

const collectionSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  purposes: true,
  publishedAt: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  subject: { select: { id: true, name: true, code: true } },
  createdBy: { select: { id: true, displayName: true, role: true } },
  _count: { select: { questions: true } },
} satisfies Prisma.CollectionSelect;

type CollectionRow = Prisma.CollectionGetPayload<{ select: typeof collectionSelect }>;

export type CollectionView = Omit<CollectionRow, "_count"> & { questionCount: number };

export interface CollectionQuestionView {
  position: number;
  addedAt: Date;
  question: {
    id: string;
    /** The question's permanent number in its subject (D70) */
    number: number;
    type: QuestionType;
    /** ARCHIVED when an admin archived it after it was added */
    status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
    text: string;
  };
}

export type CollectionDetail = CollectionView & { questions: CollectionQuestionView[] };

export interface CollectionPage {
  items: CollectionView[];
  total: number;
  page: number;
  pageSize: number;
}

/** A subject the caller may make collections in. */
export interface CollectionSubject {
  id: string;
  name: string;
  code: string | null;
  /** University or school, programme and term, for telling same-named subjects apart */
  place: string;
}

/** A question that can join a collection: published and not deleted. */
export interface AddableQuestion {
  id: string;
  number: number;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  /** Matching only: the left sides (D142) */
  prompts?: string[];
  options: { id: string; text: string }[];
}

export interface AddableQuestionPage {
  items: AddableQuestion[];
  total: number;
  page: number;
  pageSize: number;
}

const QUESTION_PAGE_SIZE = 30;

const subjectPlaceSelect = {
  id: true,
  name: true,
  code: true,
  programTerm: {
    select: { course: true, semester: true, program: { select: { name: true, university: { select: { name: true } } } } },
  },
} satisfies Prisma.SubjectSelect;

type SubjectPlaceRow = Prisma.SubjectGetPayload<{ select: typeof subjectPlaceSelect }>;

export const subjectPlace = ({ programTerm: t }: SubjectPlaceRow): string =>
  `${t.program.university.name} · ${t.program.name} · ${t.course}-kurs ${t.semester}-semestr`;

const view = ({ _count, ...c }: CollectionRow): CollectionView => ({ ...c, questionCount: _count.questions });

/**
 * Collections (reusable question groups of one subject). Questions are not
 * copied: published questions are immutable (D53), so a collection only
 * points at them and orders them. Who may do what is decided by the
 * collection policy (D131): admins manage all collections; a teacher manages
 * the collections they made, and only while an admin keeps a grant in the
 * subject (teacher_subjects or assessment_grants). A subject that is archived
 * or deleted takes no changes.
 */
@Injectable()
export class CollectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly images: ImagesService,
  ) {}

  async list(actor: Actor, query: ListCollections): Promise<CollectionPage> {
    const where: Prisma.CollectionWhereInput = {
      subject: { deletedAt: null },
      ...(query.subjectId && { subjectId: query.subjectId }),
      ...(query.status && { status: query.status }),
      ...(query.purpose && { purposes: { has: query.purpose } }),
      ...(query.q && { title: { contains: query.q, mode: "insensitive" } }),
      ...(!isAdmin(actor) && { createdById: actor.id, subject: grantedSubjects(actor.id) }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.collection.findMany({
        where,
        select: collectionSelect,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.collection.count({ where }),
    ]);
    return { items: rows.map(view), total, page: query.page, pageSize: PAGE_SIZE };
  }

  /**
   * Subjects in which the caller may create a collection: every live subject
   * for admins, the assigned ones (either grant) for a teacher. Archived
   * subjects take no changes, so they are left out.
   */
  async subjects(actor: Actor): Promise<CollectionSubject[]> {
    const rows = await this.prisma.subject.findMany({
      where: { deletedAt: null, archivedAt: null, ...(!isAdmin(actor) && grantedSubjects(actor.id)) },
      select: subjectPlaceSelect,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    return rows.map((r) => ({ id: r.id, name: r.name, code: r.code, place: subjectPlace(r) }));
  }

  /** Published questions of a subject the caller may make collections in, by number. */
  async addableQuestions(actor: Actor, subjectId: string, query: ListSubjectQuestions): Promise<AddableQuestionPage> {
    assertAllowed(canCreateCollection(actor, await loadSubjectScope(this.prisma, actor, subjectId)));
    const q = query.q;
    const number = q && /^\d{1,9}$/.test(q) ? Number(q) : null;
    const where: Prisma.QuestionWhereInput = {
      subjectId,
      status: "PUBLISHED",
      deletedAt: null,
      ...(q && { OR: [{ text: { contains: q, mode: "insensitive" } }, ...(number !== null ? [{ position: number }] : [])] }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.question.findMany({
        where,
        select: { id: true, position: true, type: true, text: true, image: { select: imageSelect }, options: { select: { id: true, text: true, position: true, prompt: true }, orderBy: { position: "asc" } } },
        orderBy: [{ position: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * QUESTION_PAGE_SIZE,
        take: QUESTION_PAGE_SIZE,
      }),
      this.prisma.question.count({ where }),
    ]);
    return {
      items: rows.map(({ position, options, ...r }) => ({
        ...r,
        image: this.images.view(r.image),
        number: position,
        prompts: promptsOf(r.type, options),
        // The stored order of a matching or ordering question is its answer: not shown here (D142)
        options: (isPlacement(r.type) ? options.toSorted((a, b) => a.id.localeCompare(b.id)) : options).map(({ id, text }) => ({ id, text })),
      })),
      total,
      page: query.page,
      pageSize: QUESTION_PAGE_SIZE,
    };
  }

  async get(actor: Actor, id: string): Promise<CollectionDetail> {
    await this.access(this.prisma, actor, id, false);
    return this.detail(this.prisma, id);
  }

  async create(actor: Actor, input: CreateCollection): Promise<CollectionDetail> {
    return this.prisma.$transaction(async (tx) => {
      assertAllowed(canCreateCollection(actor, await loadSubjectScope(tx, actor, input.subjectId)));
      const ids = input.questionIds ?? [];
      await this.assertAddable(tx, input.subjectId, ids);
      const created = await tx.collection.create({
        data: {
          subjectId: input.subjectId,
          title: input.title,
          description: input.description || null,
          purposes: input.purposes,
          createdById: actor.id,
          questions: {
            createMany: { data: ids.map((questionId, i) => ({ questionId, position: i + 1, addedById: actor.id })) },
          },
        },
        select: { id: true },
      });
      return this.detail(tx, created.id);
    });
  }

  async update(actor: Actor, id: string, input: UpdateCollection): Promise<CollectionDetail> {
    return this.change(actor, id, async (tx) => {
      await tx.collection.update({
        where: { id },
        data: {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.description !== undefined && { description: input.description || null }),
          ...(input.purposes !== undefined && { purposes: input.purposes }),
        },
      });
    });
  }

  /** DRAFT → PUBLISHED: needs at least one question, and every question still published. */
  async publish(actor: Actor, id: string): Promise<CollectionDetail> {
    return this.change(actor, id, async (tx, status) => {
      if (status !== "DRAFT") throw notInStatus("Only a draft collection can be published");
      const rows = await tx.collectionQuestion.findMany({
        where: { collectionId: id },
        select: { position: true, question: { select: { status: true, deletedAt: true } } },
      });
      if (rows.length === 0) throw withCode(ConflictException, "Add questions before publishing", "COLLECTION_EMPTY");
      const stale = rows.filter((r) => r.question.status !== "PUBLISHED" || r.question.deletedAt).map((r) => r.position);
      if (stale.length > 0) {
        throw withCode(
          ConflictException,
          `Questions at positions ${stale.join(", ")} are no longer published; remove them first`,
          "COLLECTION_HAS_UNPUBLISHED",
        );
      }
      await tx.collection.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    });
  }

  /** DRAFT or PUBLISHED → ARCHIVED. Questions stay, so restoring brings it back as it was. */
  async archive(actor: Actor, id: string): Promise<CollectionDetail> {
    return this.change(
      actor,
      id,
      async (tx) => {
        await tx.collection.update({ where: { id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
      },
      { allowArchived: false },
    );
  }

  /** ARCHIVED → DRAFT: it must be published again before use. `publishedAt` keeps the last publication. */
  async restore(actor: Actor, id: string): Promise<CollectionDetail> {
    return this.change(
      actor,
      id,
      async (tx, status) => {
        if (status !== "ARCHIVED") throw notInStatus("The collection is not archived");
        await tx.collection.update({ where: { id }, data: { status: "DRAFT", archivedAt: null } });
      },
      { allowArchived: true },
    );
  }

  /** Only a draft that was never published is removed; anything else is archived instead. */
  async remove(actor: Actor, id: string): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const { status, publishedAt } = await this.access(tx, actor, id, true);
      if (status !== "DRAFT" || publishedAt) {
        throw notInStatus("Only a draft that was never published can be deleted; archive it instead");
      }
      await tx.collection.delete({ where: { id } });
      return { id };
    });
  }

  /** Adds published questions of the collection's subject at `position` (the end by default). */
  async addQuestions(actor: Actor, id: string, input: AddQuestions): Promise<CollectionDetail> {
    return this.change(actor, id, async (tx, _status, subjectId) => {
      const current = await this.order(tx, id);
      const present = new Set(current);
      const already = input.questionIds.filter((q) => present.has(q));
      if (already.length > 0) {
        throw withCode(ConflictException, "Some questions are already in the collection", "QUESTION_ALREADY_IN_COLLECTION");
      }
      if (current.length + input.questionIds.length > MAX_COLLECTION_QUESTIONS) {
        throw new BadRequestException(`A collection holds at most ${MAX_COLLECTION_QUESTIONS} questions`);
      }
      await this.assertAddable(tx, subjectId, input.questionIds);
      const at = Math.min(input.position ?? current.length + 1, current.length + 1) - 1;
      const ordered = [...current.slice(0, at), ...input.questionIds, ...current.slice(at)];
      await parkPositions(tx, id);
      await tx.collectionQuestion.createMany({
        data: input.questionIds.map((questionId, i) => ({
          collectionId: id,
          questionId,
          position: parkedSlot(i),
          addedById: actor.id,
        })),
      });
      await renumber(tx, id, ordered);
    });
  }

  /** Takes a question out; the ones after it move up. A published collection keeps at least one. */
  async removeQuestion(actor: Actor, id: string, questionId: string): Promise<CollectionDetail> {
    return this.change(actor, id, async (tx, status) => {
      const { count } = await tx.collectionQuestion.deleteMany({ where: { collectionId: id, questionId } });
      if (count === 0) throw new NotFoundException("The question is not in this collection");
      if (status === "PUBLISHED" && (await tx.collectionQuestion.count({ where: { collectionId: id } })) === 0) {
        throw withCode(ConflictException, "A published collection keeps at least one question", "COLLECTION_EMPTY");
      }
      await renumber(tx, id);
    });
  }

  /** New order: exactly the collection's questions, each once. */
  async reorder(actor: Actor, id: string, input: Reorder): Promise<CollectionDetail> {
    return this.change(actor, id, async (tx) => {
      const current = new Set(await this.order(tx, id));
      if (input.questionIds.length !== current.size || input.questionIds.some((q) => !current.has(q))) {
        throw withCode(
          BadRequestException,
          "List every question of the collection exactly once",
          "ORDER_MISMATCH",
        );
      }
      await renumber(tx, id, input.questionIds);
    });
  }

  // ───────────────────────────── helpers ─────────────────────────────

  /**
   * Runs a change under the collection's lock after the permission checks; an
   * archived collection takes no changes unless `allowArchived`.
   */
  private change(
    actor: Actor,
    id: string,
    run: (tx: Db, status: CollectionStatus, subjectId: string) => Promise<void>,
    { allowArchived = false } = {},
  ): Promise<CollectionDetail> {
    return this.prisma.$transaction(async (tx) => {
      const { status, subjectId } = await this.access(tx, actor, id, true);
      if (status === "ARCHIVED" && !allowArchived) throw notInStatus("An archived collection cannot be changed; restore it first");
      await run(tx, status, subjectId);
      return this.detail(tx, id);
    });
  }

  /**
   * Finds the collection and asks the collection policy: another teacher's
   * collection is 404, a subject without a grant 403. `write`: takes the row
   * lock and needs a subject that is not archived.
   */
  private async access(
    db: Db,
    actor: Actor,
    id: string,
    write: boolean,
  ): Promise<{ status: CollectionStatus; subjectId: string; publishedAt: Date | null }> {
    if (write) await lockCollection(db, id);
    const row = await db.collection.findUnique({
      where: { id },
      select: { status: true, subjectId: true, createdById: true, publishedAt: true },
    });
    if (!row) throw new NotFoundException("Collection not found");
    const scope = await loadSubjectScope(db, actor, row.subjectId);
    assertAllowed(write ? canChangeCollection(actor, scope, row) : canReadCollection(actor, scope, row));
    return row;
  }

  /** Only live (published, not deleted) questions of the same subject can join a collection. */
  private async assertAddable(db: Db, subjectId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const found = await db.question.count({
      where: { id: { in: ids }, subjectId, status: "PUBLISHED", deletedAt: null },
    });
    if (found !== ids.length) {
      throw withCode(
        BadRequestException,
        "Only published questions of the collection's subject can be added",
        "QUESTION_NOT_ADDABLE",
      );
    }
  }

  private async order(db: Db, id: string): Promise<string[]> {
    const rows = await db.collectionQuestion.findMany({
      where: { collectionId: id },
      select: { questionId: true },
      orderBy: { position: "asc" },
    });
    return rows.map((r) => r.questionId);
  }

  private async detail(db: Db, id: string): Promise<CollectionDetail> {
    const row = await db.collection.findUniqueOrThrow({
      where: { id },
      select: {
        ...collectionSelect,
        questions: {
          orderBy: { position: "asc" },
          select: {
            position: true,
            addedAt: true,
            question: { select: { id: true, position: true, type: true, status: true, text: true, image: { select: imageSelect } } },
          },
        },
      },
    });
    const { questions, ...rest } = row;
    return {
      ...view(rest),
      questions: questions.map(({ position, addedAt, question: { position: number, ...q } }) => ({
        position,
        addedAt,
        question: { ...q, image: this.images.view(q.image), number },
      })),
    };
  }
}

const notInStatus = (message: string) => withCode(ConflictException, message, "COLLECTION_STATUS");
