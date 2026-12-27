import { z } from "zod";
import {
  checkCount,
  finishQuestion,
  type ImportImage,
  type ImportIssue,
  type ParsedOption,
  type ParseResult,
  type ParsedQuestion,
} from "./parsed-question.js";

import { areasSchema } from "../../attempts/hotspot.js";
import { fromExport } from "./export-format.js";

export const JSON_FORMAT = "sessiya.questions.v1";

const questionSchema = z.object({
  id: z.string().trim().max(100).nullish(),
  topic: z.string().nullish(),
  type: z.enum(["SINGLE_CHOICE", "MULTIPLE_CHOICE", "MATCHING", "ORDERING", "HOTSPOT"]).nullish(),
  text: z.string(),
  /** Name of the image inside the file's set, e.g. images/img_001.jpg (D140) */
  image: z.string().nullish(),
  explanation: z.string().nullish(),
  options: z.array(z.object({ text: z.string(), correct: z.boolean() })).nullish(),
  /** MATCHING: the right pairs (D142) */
  pairs: z.array(z.object({ left: z.string(), right: z.string() })).nullish(),
  /** ORDERING: the rows in the right order (D142) */
  items: z.array(z.string()).nullish(),
  /** The right places on the image, in percent of it (D141) */
  hotspot: z.object({ areas: areasSchema }).nullish(),
});

type JsonQuestion = z.infer<typeof questionSchema>;

/** The one list its type uses; null when it is missing or another type's list is there. */
function readOptions(q: JsonQuestion): ParsedOption[] | null {
  const given = [q.options, q.pairs, q.items].filter((list) => list != null);
  if (q.hotspot && given.length === 0) return [];
  if (given.length !== 1) return null;
  if (q.type === "MATCHING")
    return q.pairs?.map((p) => ({ prompt: p.left, text: p.right, correct: true })) ?? null;
  if (q.type === "ORDERING")
    return q.items?.map((text) => ({ text, correct: true })) ?? null;
  return q.options ?? null;
}

/** Fields of the v1 format that are not stored yet (D69). */
const IGNORED = ["difficulty", "keywords"] as const;

/**
 * JSON format (docs/07 §2.2). Problems are reported by question number
 * (1-based); a question with a problem is left out, the rest still import.
 * `images`: the uploaded images by the name the file uses for them (D140). A
 * file whose root is a list is a web export (docs/07 §2.3).
 */
export function parseJsonFormat(
  content: string,
  images: ReadonlyMap<string, ImportImage> = new Map(),
): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(content.replace(/^﻿/, ""));
  } catch {
    return fileError("JSON o'qib bo'lmadi: fayl tuzilishi buzilgan");
  }
  if (Array.isArray(data)) {
    const converted = fromExport(data);
    return readItems(converted.items, images, converted);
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
  return readItems(items, images);
}

/** `found`: problems already known; an item with one is not read again. */
function readItems(
  items: readonly unknown[],
  images: ReadonlyMap<string, ImportImage>,
  found: { errors: ImportIssue[]; warnings: ImportIssue[] } = {
    errors: [],
    warnings: [],
  },
): ParseResult {
  const questions: ParsedQuestion[] = [];
  const errors = [...found.errors];
  const warnings = [...found.warnings];
  const broken = new Set(errors.map((e) => e.at));
  items.forEach((item, i) => {
    const at = i + 1;
    if (broken.has(at)) return;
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
    const options = readOptions(q);
    if (!options)
      return errors.push({
        at,
        message: 'Javoblar turga mos emas: tanlovda "options", MATCHING da "pairs", ORDERING da "items", HOTSPOT da "hotspot" bo\'ladi',
      });
    const image = q.image ? images.get(q.image) : null;
    // Never published without the picture it asks about
    if (image === undefined)
      return errors.push({ at, message: `Rasm yuklanmagan: ${q.image}` });
    const r = finishQuestion({
      at,
      topic: q.topic ?? null,
      type: q.type,
      text: q.text,
      explanation: q.explanation ?? null,
      options,
      areas: q.hotspot?.areas,
      image,
      sourceId: q.id || null,
    });
    if ("error" in r) return errors.push({ at, message: r.error });
    if (q.type && q.type !== r.question.type) {
      return errors.push({
        at,
        message: `"type" ${q.type}, lekin savolning javobi boshqa turni bildiradi`,
      });
    }
    questions.push(r.question);
  });
  errors.sort((a, b) => a.at - b.at);
  return checkCount({ questions, errors, warnings });
}

function fileError(message: string): ParseResult {
  return { questions: [], errors: [{ at: 0, message }], warnings: [] };
}
