import { z } from "zod";
import { areasSchema, type Area } from "../../attempts/hotspot.js";
import type { ImportIssue } from "./parsed-question.js";

/** The page's names of our question types (docs/07 §2.3) */
const TYPES = {
  single_choice: "SINGLE_CHOICE",
  multiple_choice: "MULTIPLE_CHOICE",
  matching: "MATCHING",
  correct_sequence: "ORDERING",
  marking: "HOTSPOT",
} as const;

const imageRef = z.object({ path: z.string().min(1) });
const hotspotSchema = z.object({
  isCorrect: z.boolean(),
  imagePath: z.string().min(1).nullish(),
  /** In percent of the picture; may go past its edge */
  percent: z.object({ left: z.number(), top: z.number(), width: z.number(), height: z.number() }),
});
const exportedSchema = z.object({
  id: z.string(),
  /** null: the page did not show the right answer; left out in older files */
  type: z.string().nullish(),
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
  /** "marking" questions: the zones on the picture (D141) */
  hotspots: z.array(hotspotSchema).nullish(),
  extra: z.string().nullish(),
  /** The same as in our own format (§2.2) */
  hotspot: z.object({ areas: areasSchema }).nullish(),
});

/** The page's own mark on the right answer, copied with its text: it would give the answer away. */
const TICK = /\s*✓\s*$/u;
const PAIR = /\s*↔\s*/;
/** The page's heading above a sequence; any other extra text is worth a look */
const SEQUENCE_HEADING = /^to.?g.?ri ketma-ketlik:?$/i;
const MENTIONS_TABLE = /\b(table|jadval)/i;

/** The part of a zone that lies on the picture: nobody can put the marker outside it. */
function clip({ left, top, width, height }: z.infer<typeof hotspotSchema>["percent"]): Area {
  const x = Math.max(0, left);
  const y = Math.max(0, top);
  return { shape: "rect", left: x, top: y, width: Math.min(100, left + width) - x, height: Math.min(100, top + height) - y };
}

/**
 * A list of questions exported from a web page (docs/07 §2.3), turned into
 * items of the JSON format. `type` says how to read the answers: as choices,
 * as pairs ("left ↔ right"), as a sequence in the right order (D142), or, for
 * a marking question, as zones in place of answers (D141). A file without
 * `type` is told by its answers: lettered ones are choices, numbered rows are
 * pairs or a sequence.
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
    if (q.type === null) return fail("To'g'ri javobi aniqlanmagan: qo'lda tekshiring");
    if (q.type !== undefined && !Object.hasOwn(TYPES, q.type)) return fail(`Savol turi noma'lum: ${q.type}`);
    if (q.images.length > 1) return fail("Bitta savolda bitta rasm bo'lishi mumkin");
    if (q.answers.some((a) => a.images.length > 0))
      return fail("Variantdagi rasm hozircha qo'llanmaydi");
    if (MENTIONS_TABLE.test(q.question) && !q.question.includes("|"))
      warnings.push({ at, message: "Savolda jadval tilga olingan, lekin faylda jadval yo'q" });
    const extra = q.extra?.trim();
    if (extra && !SEQUENCE_HEADING.test(extra))
      warnings.push({ at, message: `Qo'shimcha matn saqlanmaydi: ${extra.slice(0, 100)}` });

    const question = { id: q.id, text: q.question, image: q.images[0]?.path };
    const rows = q.answers.map((a) => a.text.replace(TICK, ""));
    const options = q.answers.map((a, j) => ({ text: rows[j], correct: a.isCorrect }));
    const type = q.type ? TYPES[q.type as keyof typeof TYPES] : undefined;

    if (type === "HOTSPOT" || (!type && (q.hotspot || q.hotspots?.length))) {
      if (q.hotspot) return { ...question, type: "HOTSPOT", hotspot: q.hotspot, options };
      const zones = (q.hotspots ?? []).filter((h) => h.isCorrect);
      if (zones.length === 0) return fail("To'g'ri hudud ko'rsatilmagan");
      const image = question.image ?? zones[0]!.imagePath ?? undefined;
      if (zones.some((h) => h.imagePath && h.imagePath !== image)) return fail("Hudud savolning rasmiga tegishli emas");
      const areas = areasSchema.safeParse(zones.map((h) => clip(h.percent)));
      if (!areas.success) return fail("Hudud rasmdan tashqarida yoki juda kichik, yoxud hududlar 10 tadan ko'p");
      return { ...question, image, type: "HOTSPOT", hotspot: { areas: areas.data }, options };
    }

    if (q.answers.length === 0) return fail("Javob variantlari yo'q");
    if (type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE") return { ...question, type, options };
    const pairs = rows.map((row) => row.split(PAIR));
    if (!type) {
      const numbered = q.answers.filter((a) => /^\s*\d/.test(a.key)).length;
      if (numbered === 0) return { ...question, options };
      if (numbered < q.answers.length) return fail("Harfli va raqamli javoblar aralash");
    }
    if (type === "ORDERING" || (!type && pairs.every((p) => p.length === 1)))
      return { ...question, type: "ORDERING", items: rows };
    if (pairs.some((p) => p.length !== 2)) return fail('Juftlik "chap ↔ o\'ng" ko\'rinishida emas');
    return { ...question, type: "MATCHING", pairs: pairs.map(([left, right]) => ({ left, right })) };
  });
  return { items, errors, warnings };
}
