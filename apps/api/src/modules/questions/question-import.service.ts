import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client.js";
import { notFound } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { findDuplicates, type Duplicate } from "./import/duplicates.js";
import { parseJsonFormat } from "./import/json-format.js";
import { ImagesService, imageSelect, type ImageView } from "../images/images.service.js";
import type {
  ImportImage,
  ImportIssue,
  ParsedOption,
  ParseResult,
  ParsedQuestion,
} from "./import/parsed-question.js";
import { parseTextFormat } from "./import/text-format.js";
import { syncSamples } from "./question-samples.js";

export interface UploadedImport {
  originalname: string;
  buffer: Buffer;
  /** Uploaded image ids by the name the JSON file uses for them (D140) */
  images?: Readonly<Record<string, string>>;
}

export interface ImportPreview {
  format: "text" | "json";
  /** Questions that read fine (duplicates included) */
  valid: number;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  duplicates: Duplicate[];
  questions: {
    at: number;
    type: ParsedQuestion["type"];
    text: string;
    options: number;
    image: ImageView | null;
    sourceId: string | null;
    duplicate: boolean;
  }[];
}

export interface ImportResult {
  created: number;
  skippedErrors: number;
  skippedDuplicates: number;
  firstNumber: number | null;
  lastNumber: number | null;
}

export type PublishDecision =
  | "PUBLISHED"
  | "SKIPPED_BY_ADMIN"
  | "SKIPPED_DUPLICATE"
  | "SKIPPED_ERROR";

/** What happened to one question of the file, by its `at` (D126). */
export interface PublishItem {
  at: number;
  decision: PublishDecision;
  number?: number;
  questionId?: string;
}

export interface PublishResult extends ImportResult {
  skippedByAdmin: number;
  items: PublishItem[];
}

/** Like ImportPreview, with the full question for an admin's review (D126). */
export interface ImportReview extends Omit<ImportPreview, "questions"> {
  questions: {
    at: number;
    type: ParsedQuestion["type"];
    text: string;
    explanation: string | null;
    options: ParsedOption[];
    image: ImageView | null;
    /** HOTSPOT only (D141) */
    areas: ParsedQuestion["areas"];
    duplicate: boolean;
    /** Earlier copy in the same file; null when not a duplicate or already in the subject */
    firstAt: number | null;
  }[];
}

const PREVIEW_TEXT = 200;

/**
 * Question import (docs/07 §4, D69): preview reads the file without writing;
 * commit reads the same file again and publishes every valid question at once.
 * Broken questions and duplicates are skipped; the admin may include duplicates
 * by their line/question number.
 */
@Injectable()
export class QuestionImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly images: ImagesService,
  ) {}

  async preview(
    subjectId: string,
    file: UploadedImport,
  ): Promise<ImportPreview> {
    const { format, result, duplicates } = await this.read(subjectId, file);
    const duplicateAt = new Set(duplicates.map((d) => d.at));
    const image = await this.imageViews(result);
    return {
      format,
      valid: result.questions.length,
      errors: result.errors,
      warnings: result.warnings,
      duplicates,
      questions: result.questions.map((q) => ({
        at: q.at,
        type: q.type,
        text:
          q.text.length > PREVIEW_TEXT
            ? `${q.text.slice(0, PREVIEW_TEXT)}…`
            : q.text,
        options: q.options.length,
        image: image(q.imageId),
        sourceId: q.sourceId,
        duplicate: duplicateAt.has(q.at),
      })),
    };
  }

  async commit(
    subjectId: string,
    file: UploadedImport,
    includeDuplicates: readonly number[],
    adminId: string,
  ): Promise<ImportResult> {
    const { result } = await this.read(subjectId, file);
    if (result.errors.some((e) => e.at === 0))
      throw new BadRequestException(result.errors[0]!.message);
    const { items: _items, skippedByAdmin: _skipped, ...summary } =
      await this.prisma.$transaction(
        (tx) =>
          this.publishParsed(tx, subjectId, result, {
            createdById: adminId,
            includeDuplicates,
          }),
        { timeout: 60_000, maxWait: 10_000 },
      );
    return summary;
  }

  /**
   * Publishes parsed questions inside the caller's transaction (admin import
   * and a teacher's submission, D126). Locks the subject first: one import at
   * a time per subject keeps question numbers gap-free (D70), and duplicates
   * are found against the bank as it is under the lock. `skip` are positions
   * the admin chose not to publish.
   */
  async publishParsed(
    tx: Prisma.TransactionClient,
    subjectId: string,
    result: ParseResult,
    opts: {
      createdById: string;
      includeDuplicates?: readonly number[];
      skip?: readonly number[];
    },
  ): Promise<PublishResult> {
    await tx.$executeRaw`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR UPDATE`;
    const duplicates = await findBankDuplicates(tx, subjectId, result);
    const include = new Set(opts.includeDuplicates ?? []);
    const byAdmin = new Set(opts.skip ?? []);
    const asDuplicate = new Set(
      duplicates.filter((d) => !include.has(d.at)).map((d) => d.at),
    );
    const questions = result.questions.filter(
      (q) => !byAdmin.has(q.at) && !asDuplicate.has(q.at),
    );
    const skippedByAdmin = result.questions.filter((q) =>
      byAdmin.has(q.at),
    ).length;
    const skippedDuplicates = result.questions.filter(
      (q) => !byAdmin.has(q.at) && asDuplicate.has(q.at),
    ).length;

    let first: number | null = null;
    const created = new Map<number, { number: number; questionId: string }>();
    if (questions.length > 0) {
      const max = await tx.question.aggregate({
        where: { subjectId },
        _max: { position: true },
      });
      const start = (max._max.position ?? 0) + 1;
      const rows = questions.map((q, i) => ({
        id: randomUUID(),
        q,
        position: start + i,
      }));
      await tx.question.createMany({
        data: rows.map(({ id, q, position }) => ({
          id,
          subjectId,
          position,
          type: q.type,
          status: "PUBLISHED" as const,
          text: q.text,
          imageId: q.imageId,
          sourceId: q.sourceId,
          explanation: q.explanation,
          contentHash: q.contentHash,
          hotspotAreas: q.areas ?? undefined,
          createdById: opts.createdById,
        })),
      });
      await tx.questionOption.createMany({
        data: rows.flatMap(({ id, q }) =>
          q.options.map((o, j) => ({
            questionId: id,
            position: j + 1,
            text: o.text,
            prompt: o.prompt ?? null,
            isCorrect: o.correct,
          })),
        ),
      });
      await syncSamples(tx, subjectId);
      first = start;
      for (const r of rows)
        created.set(r.q.at, { number: r.position, questionId: r.id });
    }

    const items: PublishItem[] = [
      ...result.questions.map((q): PublishItem => {
        const made = created.get(q.at);
        if (made) return { at: q.at, decision: "PUBLISHED", ...made };
        return {
          at: q.at,
          decision: byAdmin.has(q.at) ? "SKIPPED_BY_ADMIN" : "SKIPPED_DUPLICATE",
        };
      }),
      ...result.errors
        .filter((e) => e.at > 0)
        .map((e): PublishItem => ({ at: e.at, decision: "SKIPPED_ERROR" })),
    ].sort((a, b) => a.at - b.at);

    return {
      created: questions.length,
      skippedErrors: result.errors.length,
      skippedDuplicates,
      skippedByAdmin,
      firstNumber: first,
      lastNumber: first === null ? null : first + questions.length - 1,
      items,
    };
  }

  /**
   * Everything an admin needs to review a file (D126): full text, options
   * with correct marks and explanation, unlike the cut-down import preview.
   */
  async review(subjectId: string, file: UploadedImport): Promise<ImportReview> {
    const { format, result, duplicates } = await this.read(subjectId, file);
    const dup = new Map(duplicates.map((d) => [d.at, d.firstAt]));
    const image = await this.imageViews(result);
    return {
      format,
      valid: result.questions.length,
      errors: result.errors,
      warnings: result.warnings,
      duplicates,
      questions: result.questions.map((q) => ({
        at: q.at,
        type: q.type,
        text: q.text,
        explanation: q.explanation,
        options: q.options,
        image: image(q.imageId),
        areas: q.areas,
        duplicate: dup.has(q.at),
        firstAt: dup.get(q.at) ?? null,
      })),
    };
  }

  /** Reads a file without the database: format from the name (`.json` → JSON). */
  parse(
    file: UploadedImport,
    images?: ReadonlyMap<string, ImportImage>,
  ): { format: "text" | "json"; result: ParseResult } {
    const content = decodeUtf8(file.buffer);
    const format: "text" | "json" = /\.json$/i.test(file.originalname)
      ? "json"
      : "text";
    const result: ParseResult =
      format === "json" ? parseJsonFormat(content, images) : parseTextFormat(content);
    return { format, result };
  }

  private async read(subjectId: string, file: UploadedImport) {
    await this.prisma.subject
      .findUniqueOrThrow({ where: { id: subjectId, deletedAt: null }, select: { id: true } })
      .catch(notFound);
    const { format, result } = await this.parseWithImages(file);
    const duplicates = await findBankDuplicates(this.prisma, subjectId, result);
    return { format, result, duplicates };
  }

  /** `parse`, with the images the file came with looked up in the database (D140). */
  async parseWithImages(file: UploadedImport) {
    return this.parse(file, await this.uploadedImages(file.images ?? {}));
  }

  /** The named images from the database; an id that was never uploaded is refused. */
  private async uploadedImages(
    names: Readonly<Record<string, string>>,
  ): Promise<Map<string, ImportImage>> {
    const rows = await this.prisma.questionImage.findMany({
      where: { id: { in: Object.values(names) } },
      select: { id: true, sha256: true },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return new Map(
      Object.entries(names).map(([name, id]) => {
        const image = byId.get(id);
        if (!image) throw new BadRequestException(`Unknown image: ${name}`);
        return [name, image];
      }),
    );
  }

  private async imageViews(
    result: ParseResult,
  ): Promise<(id: string | null) => ImageView | null> {
    const ids = result.questions.flatMap((q) => q.imageId ?? []);
    const rows = await this.prisma.questionImage.findMany({
      where: { id: { in: ids } },
      select: imageSelect,
    });
    const views = new Map(rows.map((r) => [r.id, this.images.view(r)]));
    return (id) => (id && views.get(id)) || null;
  }
}

/** Duplicates in the file and against the subject's non-archived questions. */
async function findBankDuplicates(
  db: Prisma.TransactionClient,
  subjectId: string,
  result: ParseResult,
): Promise<Duplicate[]> {
  const live = await db.question.findMany({
    where: { subjectId, status: { not: "ARCHIVED" } },
    select: { contentHash: true },
  });
  return findDuplicates(
    result.questions,
    new Set(live.map((q) => q.contentHash)),
  );
}

function decodeUtf8(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new BadRequestException("The file is not UTF-8 text");
  }
}
