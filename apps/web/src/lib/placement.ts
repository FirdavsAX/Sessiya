// Matching and ordering questions (D142): an answer names an option for each
// place in turn. The left sides of a matching question are its places.
import type { QuestionType } from './hotspot';

/** Stands in an answer for a place left empty; the API's own value. */
export const EMPTY_PLACE = '00000000-0000-0000-0000-000000000000';

export const isPlacement = (type: QuestionType): boolean => type === 'MATCHING' || type === 'ORDERING';

/** The option in each of `count` places; an unanswered question has only empty ones. */
export const placesOf = (selected: readonly string[], count: number): string[] =>
  Array.from({ length: count }, (_, i) => selected[i] ?? EMPTY_PLACE);

/** `places` with option `id` put in `place`. An option has one place only, so the one it had before is left empty. */
export const putOption = (places: readonly string[], place: number, id: string): string[] =>
  places.map((x, i) => (i === place ? id : x === id ? EMPTY_PLACE : x));

/** An answer without any option in place is no answer. */
export const toAnswer = (places: string[]): string[] => (places.every((id) => id === EMPTY_PLACE) ? [] : places);

export const filledCount = (selected: readonly string[]): number => selected.filter((id) => id !== EMPTY_PLACE).length;

/** How many of the chosen options are right: in their place, or for a choice question simply correct. */
export const countRight = (type: QuestionType, selected: readonly string[], correct: readonly string[]): number =>
  isPlacement(type) ? correct.filter((id, i) => selected[i] === id).length : selected.filter((id) => correct.includes(id)).length;

/**
 * The rows of an ordering question as the student sees them: the answer so far,
 * with whatever it does not place yet in the order the question came in.
 */
export function rowsOf(selected: readonly string[], shown: readonly string[]): string[] {
  const rest = shown.filter((id) => !selected.includes(id));
  return placesOf(selected, shown.length).map((id) => (id === EMPTY_PLACE ? rest.shift()! : id));
}

/** `items` with the one at `from` moved to `to`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** What to do, under the question's text. An ordering list is always full, so only matching counts its places. */
export const placementHint = (type: QuestionType, selected: readonly string[], count: number): string =>
  type === 'MATCHING'
    ? `Har qatorga mos variantni tanlang · ${filledCount(selected)}\u00a0/\u00a0${count}`
    : "Qatorlarni to'g'ri tartibga keltiring: o'ng chetidan ushlab suring yoki ustiga bosib, strelkalar bilan ko'chiring.";
