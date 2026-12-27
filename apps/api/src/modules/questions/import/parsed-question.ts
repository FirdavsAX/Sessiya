import { createHash } from "node:crypto";
import type { Area } from "../../attempts/hotspot.js";
import type { QuestionType } from "../../../generated/prisma/client.js";
import { MAX_ANSWER_OPTIONS, isPlacement } from "../../attempts/answer-check.js";

/** `prompt`: the left side of a pair, in matching questions only (D142) */
export interface ParsedOption {
  text: string;
  correct: boolean;
  prompt?: string;
}

/** One question read from an import file, before it is saved. */
export interface ParsedQuestion {
  /** Where it starts: line number (text) or 1-based position (JSON) */
  at: number;
  topic: string | null;
  type: QuestionType;
  text: string;
  explanation: string | null;
  /** Matching and ordering: in the right order (D142) */
  options: ParsedOption[];
  /** HOTSPOT only, else null (D141) */
  areas: Area[] | null;
  imageId: string | null;
  /** The question's id in the file (D140) */
  sourceId: string | null;
  contentHash: string;
}

/** An uploaded image a question may point at (D140). */
export interface ImportImage {
  id: string;
  sha256: string;
}

/** A problem that keeps one question (or the whole file) out of the import. */
export interface ImportIssue {
  /** Line number (text) or question number (JSON); 0 for the whole file */
  at: number;
  message: string;
}

export interface ParseResult {
  questions: ParsedQuestion[];
  errors: ImportIssue[];
  /** Ignored fields and the like: the questions still import */
  warnings: ImportIssue[];
}

/** Limits from D69 */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_QUESTIONS = 5000;
export const MAX_QUESTION_TEXT = 5000;
export const MAX_OPTION_TEXT = 1000;
export const MAX_EXPLANATION = 5000;

const APOSTROPHES = /[‘’ʻʼ`´]/g;

/** Lowercase, one apostrophe shape (o‘ oʻ o' → o'), single spaces (docs/07 §4). */
export function normalize(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(APOSTROPHES, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Same text, image and options in any order give the same hash; correctness is
 * not part of it. Without an image the hash is what it was before D140. A
 * matching or ordering question never equals a choice one (`placement`, D142).
 */
export function contentHash(
  text: string,
  options: readonly { text: string; prompt?: string }[],
  imageSha256?: string,
  placement?: QuestionType,
): string {
  const parts = [
    normalize(text),
    ...options
      .map((o) => normalize(o.prompt === undefined ? o.text : `${o.prompt} ↔ ${o.text}`))
      .sort(),
    ...(imageSha256 ? [`image:${imageSha256}`] : []),
    ...(placement ? [`type:${placement}`] : []),
  ];
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

/**
 * Checks one question; returns the problems in Uzbek for the admin, or the
 * question with its type and hash when it is fine.
 */
export function finishQuestion(draft: {
  at: number;
  topic: string | null;
  /** Needed for matching and ordering (D142); a choice question is told by its correct options */
  type?: QuestionType | null;
  text: string;
  explanation: string | null;
  options: ParsedOption[];
  /** Given: a HOTSPOT question, without options (D141) */
  areas?: Area[] | null;
  image?: ImportImage | null;
  sourceId?: string | null;
}): { question: ParsedQuestion } | { error: string } {
  const text = draft.text.trim();
  const placement = draft.type && isPlacement(draft.type) ? draft.type : null;
  const matching = placement === "MATCHING";
  const options = draft.options.map((o) => ({
    text: o.text.trim(),
    // Every option of a matching or ordering question has its place
    correct: placement ? true : o.correct,
    ...(matching && { prompt: o.prompt?.trim() ?? "" }),
  }));
  if (!text && !draft.image) return { error: "Savol matni bo'sh" };
  if (text.length > MAX_QUESTION_TEXT)
    return { error: `Savol matni ${MAX_QUESTION_TEXT} belgidan uzun` };
  if (draft.areas) {
    if (options.length > 0) return { error: "Nuqtali savolda variant bo'lmaydi" };
    if (!draft.image) return { error: "Nuqtali savolga rasm kerak" };
    if (!text) return { error: "Savol matni bo'sh" };
  }
  if (options.some((o) => !o.text)) return { error: "Bo'sh variant bor" };
  if (options.some((o) => o.text.length > MAX_OPTION_TEXT))
    return { error: `Variant ${MAX_OPTION_TEXT} belgidan uzun` };
  if (!draft.areas && options.length < 2) return { error: "Variantlar 2 tadan kam" };
  if (placement && options.length > MAX_ANSWER_OPTIONS)
    return { error: `Moslashtirish va ketma-ketlikda ko'pi bilan ${MAX_ANSWER_OPTIONS} ta qator bo'ladi` };
  if (matching && options.some((o) => !o.prompt))
    return { error: "Juftlikning chap tomoni bo'sh" };
  if (matching && options.some((o) => o.prompt!.length > MAX_OPTION_TEXT))
    return { error: `Juftlikning chap tomoni ${MAX_OPTION_TEXT} belgidan uzun` };
  if (matching && new Set(options.map((o) => normalize(o.prompt!))).size !== options.length)
    return { error: "Juftlikning chap tomoni takrorlangan" };
  const correct = options.filter((o) => o.correct).length;
  if (!draft.areas && correct === 0) return { error: "To'g'ri javob yo'q" };
  const seen = new Set<string>();
  for (const o of options) {
    const key = normalize(o.text);
    if (seen.has(key)) return { error: `Variant takrorlangan: "${o.text}"` };
    seen.add(key);
  }
  const explanation = draft.explanation?.trim() || null;
  if (explanation && explanation.length > MAX_EXPLANATION)
    return { error: `Izoh ${MAX_EXPLANATION} belgidan uzun` };
  return {
    question: {
      at: draft.at,
      topic: draft.topic?.trim() || null,
      type: draft.areas ? "HOTSPOT" : (placement ?? (correct > 1 ? "MULTIPLE_CHOICE" : "SINGLE_CHOICE")),
      text,
      explanation,
      options,
      areas: draft.areas ?? null,
      imageId: draft.image?.id ?? null,
      sourceId: draft.sourceId ?? null,
      contentHash: contentHash(text, options, draft.image?.sha256, placement ?? undefined),
    },
  };
}

/** Adds the "too many questions" error once the list passes the limit. */
export function checkCount(result: ParseResult): ParseResult {
  if (result.questions.length <= MAX_QUESTIONS) return result;
  return {
    ...result,
    errors: [
      {
        at: 0,
        message: `Faylda ${result.questions.length} ta savol bor: bir faylda ko'pi bilan ${MAX_QUESTIONS} ta`,
      },
      ...result.errors,
    ],
  };
}
