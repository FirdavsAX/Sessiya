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
const PAIR = /\s*↔\s*/;
const MENTIONS_TABLE = /\b(table|jadval)/i;

/**
 * A list of questions exported from a web page (docs/07 §2.3), turned into
 * items of the JSON format. Lettered answers are choices; numbered rows are
 * the answer itself: pairs ("left ↔ right") or a sequence in the right order
 * (D142). A hotspot has areas in place of answers (D141).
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
    const numbered = q.answers.filter((a) => /^\s*\d/.test(a.key)).length;
    if (numbered > 0 && numbered < q.answers.length)
      return fail("Harfli va raqamli javoblar aralash");
    if (q.images.length > 1) return fail("Bitta savolda bitta rasm bo'lishi mumkin");
    if (q.answers.some((a) => a.images.length > 0))
      return fail("Variantdagi rasm hozircha qo'llanmaydi");
    if (MENTIONS_TABLE.test(q.question) && !q.question.includes("|"))
      warnings.push({ at, message: "Savolda jadval tilga olingan, lekin faylda jadval yo'q" });
    const question = { id: q.id, text: q.question, image: q.images[0]?.path };
    if (q.hotspot) return { ...question, hotspot: q.hotspot, options: q.answers.map((a) => ({ text: a.text, correct: a.isCorrect })) };
    const rows = q.answers.map((a) => a.text.replace(TICK, ""));
    if (numbered === 0)
      return { ...question, options: q.answers.map((a, j) => ({ text: rows[j], correct: a.isCorrect })) };
    const pairs = rows.map((row) => row.split(PAIR));
    if (pairs.every((p) => p.length === 1)) return { ...question, type: "ORDERING", items: rows };
    if (pairs.some((p) => p.length !== 2)) return fail('Juftlik "chap ↔ o\'ng" ko\'rinishida emas');
    return { ...question, type: "MATCHING", pairs: pairs.map(([left, right]) => ({ left, right })) };
  });
  return { items, errors, warnings };
}
