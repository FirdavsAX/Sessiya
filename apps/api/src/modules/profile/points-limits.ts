/**
 * Limits on competitive points (D114, security audit H1). The exam result is
 * always stored; only `points_awarded` / `winner_points` is 0 when a limit
 * says so. Written once at finish, like the points themselves (D54).
 */

/** Passed exams of one subject that give points per Tashkent day. */
export const EXAM_POINTS_PER_DAY = 8;
/** An exam finished faster than this per question gives no points (a script, not a student). */
export const EXAM_MIN_MS_PER_QUESTION = 5_000;
/** Duels between the same two players that give points per Tashkent day. */
export const DUEL_POINTS_PER_PAIR_PER_DAY = 10;

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC+5, no daylight saving
const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight in Tashkent at the start of `now`'s day, as a UTC instant. */
export function tashkentDayStart(now: Date): Date {
  const local = now.getTime() + TASHKENT_OFFSET_MS;
  return new Date(local - (local % DAY_MS) - TASHKENT_OFFSET_MS);
}

/** True when the exam was finished too fast to count for points. */
export function finishedTooFast(startedAt: Date, finishedAt: Date, questionCount: number): boolean {
  return finishedAt.getTime() - startedAt.getTime() < questionCount * EXAM_MIN_MS_PER_QUESTION;
}
