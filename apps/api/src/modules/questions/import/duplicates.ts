import type { ParsedQuestion } from "./parsed-question.js";

export interface Duplicate {
  /** The repeated question */
  at: number;
  /** The first copy in the same file, or null when it is already in the subject */
  firstAt: number | null;
}

/**
 * Questions that repeat an earlier one in the same file, or one the subject
 * already has (pass the hashes of its non-archived questions, docs/07 §4).
 * Nothing is removed here: the admin decides (D69: duplicates are skipped by default).
 */
export function findDuplicates(
  questions: readonly ParsedQuestion[],
  existing: ReadonlySet<string>,
): Duplicate[] {
  const first = new Map<string, number>();
  const duplicates: Duplicate[] = [];
  for (const q of questions) {
    if (existing.has(q.contentHash))
      duplicates.push({ at: q.at, firstAt: null });
    else if (first.has(q.contentHash))
      duplicates.push({ at: q.at, firstAt: first.get(q.contentHash)! });
    else first.set(q.contentHash, q.at);
  }
  return duplicates;
}
