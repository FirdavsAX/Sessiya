// Duel rules that need no database (#63, docs/10). Times are server times.

export const DUEL_QUESTION_COUNT = 25;
export const INVITE_TTL_MS = 10 * 60 * 1000;
export const READY_TTL_MS = 2 * 60 * 1000;
export const QUESTION_TIME_MS = 30 * 1000;
/** After both answers (or the deadline) the question's result is shown this long before the next one starts. */
export const REVEAL_MS = 5 * 1000;
/** Competitive points per correct answer, for the winner only (docs/08, D93). */
export const DUEL_POINTS_PER_CORRECT = 2.4;

export type DuelOutcome = 'PLAYER_ONE_WON' | 'PLAYER_TWO_WON' | 'DRAW';

export interface PlayerTally {
  /** Fully correct answers. */
  correct: number;
  /** Sum of response times of the correctly answered questions only. */
  correctMs: number;
}

/** More correct answers wins; on equal counts the lower correct-answer time wins; else a draw. */
export function decideDuel(one: PlayerTally, two: PlayerTally): DuelOutcome {
  if (one.correct !== two.correct) return one.correct > two.correct ? 'PLAYER_ONE_WON' : 'PLAYER_TWO_WON';
  if (one.correctMs !== two.correctMs) return one.correctMs < two.correctMs ? 'PLAYER_ONE_WON' : 'PLAYER_TWO_WON';
  return 'DRAW';
}

export function tally(answers: { isCorrect: boolean; responseMs: number }[]): PlayerTally {
  let correct = 0;
  let correctMs = 0;
  for (const a of answers) {
    if (!a.isCorrect) continue;
    correct++;
    correctMs += a.responseMs;
  }
  return { correct, correctMs };
}

/**
 * Checks a submission against the question shown. Returns the error text, or
 * null when the selection is valid: no repeats, every id one of the question's
 * shown options, and exactly as many options as the question has correct ones
 * (`required`; 1 for a single-choice question). Both players see `required`
 * as the question's `correctCount`, so the rule is the same for both.
 */
export function selectionError(selected: string[], shown: string[], type: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE', required: number): string | null {
  if (selected.length === 0) return 'Choose an answer';
  if (new Set(selected).size !== selected.length) return 'An option is repeated';
  const allowed = new Set(shown);
  if (!selected.every((id) => allowed.has(id))) return 'The option does not belong to this question';
  const want = type === 'SINGLE_CHOICE' ? 1 : required;
  if (selected.length !== want) return want === 1 ? 'Choose exactly one option' : `Choose exactly ${want} options`;
  return null;
}

/** Fully correct: exactly the set of correct options, nothing more, nothing less. */
export function isExactlyCorrect(selected: string[], correct: string[]): boolean {
  if (selected.length !== correct.length) return false;
  const want = new Set(correct);
  return selected.every((id) => want.has(id));
}

/** Winner's points: 2.4 for each correct answer, in hundredths to avoid float drift. A draw gives none. */
export function winnerPoints(correct: number): number {
  return (Math.round(DUEL_POINTS_PER_CORRECT * 100) * correct) / 100;
}
