import { z } from "zod";
import { areasSchema } from "../../attempts/hotspot.js";
import type { ImportIssue } from "./parsed-question.js";

const imageRef = z.object({ path: z.string().min(1) });
const exportedSchema = z.object({
  id: z.string(),
  question: z.string(),
  images: z.array(imageRef),
  answers: z.array(
    z.object({
      key: z.string(),
      text: z.string(),
      isCorrect: z.boolean(),
      images: z.array(imageRef).default([]),
    }),
  ),
  /** Questions answered on the picture (D141) */
  hotspot: z.object({ areas: areasSchema }).nullish(),
});

/** The page's own mark on the right answer, copied with its text: it would give the answer away. */
const TICK = /\s*✓\s*$/u;
const MENTIONS_TABLE = /\b(table|jadval)/i;

/**
 * A list of questions exported from a web page (docs/07 §2.3), turned into
 * items of the JSON format. Only choice and hotspot questions are taken: matching and
 * ordering ones mark every row as correct, so they would read as wrong
 * multiple-choice questions.
 */
export function fromExport(list: readonly unknown[]): {
  items: unknown[];
  errors: ImportIssue[];
  warnings: ImportIssue[];
} {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const items = list.map((raw, i) => {
    const at = i + 1;
    const fail = (message: string) => {
      errors.push({ at, message });
      return null;
    };
    const parsed = exportedSchema.safeParse(raw);
    if (!parsed.success)
      return fail(
        `Maydonlar noto'g'ri: ${parsed.error.issues[0]?.path.join(".") || "savol"}`,
      );
    const q = parsed.data;
    if (q.answers.length === 0 && !q.hotspot) return fail("Javob variantlari yo'q");
    // Choices are lettered (A, B); numbered rows are pairs or a sequence
    if (q.answers.some((a) => /^\s*\d/.test(a.key)))
      return fail("Moslashtirish yoki ketma-ketlik savoli hozircha qo'llanmaydi");
    if (q.images.length > 1) return fail("Bitta savolda bitta rasm bo'lishi mumkin");
    if (q.answers.some((a) => a.images.length > 0))
      return fail("Variantdagi rasm hozircha qo'llanmaydi");
    if (MENTIONS_TABLE.test(q.question) && !q.question.includes("|"))
      warnings.push({ at, message: "Savolda jadval tilga olingan, lekin faylda jadval yo'q" });
    return {
      id: q.id,
      text: q.question,
      image: q.images[0]?.path,
      hotspot: q.hotspot,
      options: q.answers.map((a) => ({
        text: a.text.replace(TICK, ""),
        correct: a.isCorrect,
      })),
    };
  });
  return { items, errors, warnings };
}
