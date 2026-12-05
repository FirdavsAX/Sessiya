import { z } from "zod";
import {
  checkCount,
  finishQuestion,
  type ImportIssue,
  type ParseResult,
  type ParsedQuestion,
} from "./parsed-question.js";

export const JSON_FORMAT = "sessiya.questions.v1";

const questionSchema = z.object({
  topic: z.string().nullish(),
  type: z.enum(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]).nullish(),
  text: z.string(),
  explanation: z.string().nullish(),
  options: z.array(z.object({ text: z.string(), correct: z.boolean() })),
});

/** Fields of the v1 format that are not stored yet (D69, docs/07 §7). */
const IGNORED = ["difficulty", "keywords", "image"] as const;

/**
 * JSON format (docs/07 §2.2). Problems are reported by question number
 * (1-based); a question with a problem is left out, the rest still import.
 */
export function parseJsonFormat(content: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(content.replace(/^﻿/, ""));
  } catch {
    return fileError("JSON o'qib bo'lmadi: fayl tuzilishi buzilgan");
  }
  if (
    typeof data !== "object" ||
    data === null ||
    !Array.isArray((data as { questions?: unknown }).questions)
  ) {
    return fileError("JSON'da \"questions\" ro'yxati yo'q");
  }
  const { format, questions: items } = data as {
    format?: unknown;
    questions: unknown[];
  };
  if (format !== JSON_FORMAT)
    return fileError(`"format" maydoni "${JSON_FORMAT}" bo'lishi kerak`);

  const questions: ParsedQuestion[] = [];
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  items.forEach((item, i) => {
    const at = i + 1;
    const parsed = questionSchema.safeParse(item);
    if (!parsed.success) {
      errors.push({
        at,
        message: `Maydonlar noto'g'ri: ${parsed.error.issues[0]?.path.join(".") || "savol"}`,
      });
      return;
    }
    const used = IGNORED.filter(
      (key) => (item as Record<string, unknown>)[key] !== undefined,
    );
    if (used.length)
      warnings.push({
        at,
        message: `Hozircha saqlanmaydi: ${used.join(", ")}`,
      });

    const q = parsed.data;
    const r = finishQuestion({
      at,
      topic: q.topic ?? null,
      text: q.text,
      explanation: q.explanation ?? null,
      options: q.options,
    });
    if ("error" in r) return errors.push({ at, message: r.error });
    if (q.type && q.type !== r.question.type) {
      return errors.push({
        at,
        message: `"type" ${q.type}, lekin to'g'ri javoblar soni boshqa turni bildiradi`,
      });
    }
    questions.push(r.question);
  });
  return checkCount({ questions, errors, warnings });
}

function fileError(message: string): ParseResult {
  return { questions: [], errors: [{ at: 0, message }], warnings: [] };
}
