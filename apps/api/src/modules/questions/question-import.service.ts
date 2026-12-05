import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import { notFound } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { findDuplicates, type Duplicate } from "./import/duplicates.js";
import { parseJsonFormat } from "./import/json-format.js";
import type {
  ImportIssue,
  ParseResult,
  ParsedQuestion,
} from "./import/parsed-question.js";
import { parseTextFormat } from "./import/text-format.js";
import { syncSamples } from "./question-samples.js";

export interface UploadedImport {
  originalname: string;
  buffer: Buffer;
}

export interface ImportPreview {
  format: "text" | "json";
  /** Questions that read fine (duplicates included) */
  valid: number;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  duplicates: Duplicate[];
  /** New topics the import would create */
  newTopics: string[];
  questions: {
    at: number;
    topic: string | null;
    type: ParsedQuestion["type"];
    text: string;
    options: number;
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

const PREVIEW_TEXT = 200;

/**
 * Question import (docs/07 §4, D69): preview reads the file without writing;
 * commit reads the same file again and publishes every valid question at once.
 * Broken questions and duplicates are skipped; the admin may include duplicates
 * by their line/question number.
 */
@Injectable()
export class QuestionImportService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(
    subjectId: string,
    file: UploadedImport,
  ): Promise<ImportPreview> {
    const { format, result, duplicates, newTopics } = await this.read(
      subjectId,
      file,
    );
    const duplicateAt = new Set(duplicates.map((d) => d.at));
    return {
      format,
      valid: result.questions.length,
      errors: result.errors,
      warnings: result.warnings,
      duplicates,
      newTopics,
      questions: result.questions.map((q) => ({
        at: q.at,
        topic: q.topic,
        type: q.type,
        text:
          q.text.length > PREVIEW_TEXT
            ? `${q.text.slice(0, PREVIEW_TEXT)}…`
            : q.text,
        options: q.options.length,
        duplicate: duplicateAt.has(q.at),
      })),
    };
  }

  async commit(
    subjectId: string,
    file: UploadedImport,
    includeDuplicates: readonly number[],
  ): Promise<ImportResult> {
    const { result, duplicates } = await this.read(subjectId, file);
    if (result.errors.some((e) => e.at === 0))
      throw new BadRequestException(result.errors[0]!.message);
    const include = new Set(includeDuplicates);
    const skip = new Set(
      duplicates.filter((d) => !include.has(d.at)).map((d) => d.at),
    );
    const questions = result.questions.filter((q) => !skip.has(q.at));
    if (questions.length === 0) {
      return {
        created: 0,
        skippedErrors: result.errors.length,
        skippedDuplicates: skip.size,
        firstNumber: null,
        lastNumber: null,
      };
    }

    const { first, last } = await this.prisma.$transaction(
      async (tx) => {
        // One import at a time per subject keeps question numbers gap-free (D70).
        await tx.$executeRaw`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR UPDATE`;

        const topicIds = new Map<string, string>();
        const existing = await tx.topic.findMany({
          where: { subjectId },
          select: { id: true, name: true, position: true },
        });
        for (const t of existing) topicIds.set(t.name, t.id);
        let topicPosition = Math.max(0, ...existing.map((t) => t.position));
        for (const name of new Set(
          questions.map((q) => q.topic).filter((t): t is string => t !== null),
        )) {
          if (topicIds.has(name)) continue;
          const topic = await tx.topic.create({
            data: { subjectId, name, position: ++topicPosition },
            select: { id: true },
          });
          topicIds.set(name, topic.id);
        }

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
            topicId: q.topic ? topicIds.get(q.topic)! : null,
            position,
            type: q.type,
            status: "PUBLISHED" as const,
            text: q.text,
            explanation: q.explanation,
            contentHash: q.contentHash,
          })),
        });
        await tx.questionOption.createMany({
          data: rows.flatMap(({ id, q }) =>
            q.options.map((o, j) => ({
              questionId: id,
              position: j + 1,
              text: o.text,
              isCorrect: o.correct,
            })),
          ),
        });
        await syncSamples(tx, subjectId);
        return { first: start, last: start + questions.length - 1 };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    return {
      created: questions.length,
      skippedErrors: result.errors.length,
      skippedDuplicates: skip.size,
      firstNumber: first,
      lastNumber: last,
    };
  }

  private async read(subjectId: string, file: UploadedImport) {
    await this.prisma.subject
      .findUniqueOrThrow({ where: { id: subjectId }, select: { id: true } })
      .catch(notFound);
    const content = decodeUtf8(file.buffer);
    const format: "text" | "json" = /\.json$/i.test(file.originalname)
      ? "json"
      : "text";
    const result: ParseResult =
      format === "json" ? parseJsonFormat(content) : parseTextFormat(content);

    const live = await this.prisma.question.findMany({
      where: { subjectId, status: { not: "ARCHIVED" } },
      select: { contentHash: true },
    });
    const duplicates = findDuplicates(
      result.questions,
      new Set(live.map((q) => q.contentHash)),
    );
    const topics = await this.prisma.topic.findMany({
      where: { subjectId },
      select: { name: true },
    });
    const known = new Set(topics.map((t) => t.name));
    const newTopics = [...new Set(result.questions.map((q) => q.topic))].filter(
      (t): t is string => t !== null && !known.has(t),
    );
    return { format, result, duplicates, newTopics };
  }
}

function decodeUtf8(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new BadRequestException("The file is not UTF-8 text");
  }
}
