import { BadRequestException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { QuestionType } from '../../generated/prisma/client.js';

/** Most options one answer may hold; also the most places of a matching or ordering question. */
export const MAX_ANSWER_OPTIONS = 10;

/** Stands in an answer for a place the student left empty (D142). Never an option's id. */
export const EMPTY_PLACE = '00000000-0000-0000-0000-000000000000';

/** An answer as the browser sends it. Only empty places means no answer. */
export const answerSchema = z
  .array(z.uuid())
  .max(MAX_ANSWER_OPTIONS)
  .transform((ids) => (ids.every((id) => id === EMPTY_PLACE) ? [] : ids));

/**
 * Matching and ordering questions (D142): every option has one right place,
 * its `position`, and the answer lists an option for each place in turn. In a
 * matching question the place is the left side of the pair (`prompt`).
 */
export const isPlacement = (type: QuestionType): boolean => type === 'MATCHING' || type === 'ORDERING';

export interface KeyOption {
  id: string;
  position: number;
  isCorrect: boolean;
}

/** The answer key: the correct options, in the order of their places. */
export const correctIds = (options: readonly KeyOption[]): string[] =>
  options
    .filter((o) => o.isCorrect)
    .sort((a, b) => a.position - b.position)
    .map((o) => o.id);

/** Left sides of a matching question in their order; undefined for other types. */
export function promptsOf(type: QuestionType, options: readonly { position: number; prompt: string | null }[]): string[] | undefined {
  if (type !== 'MATCHING') return undefined;
  return [...options].sort((a, b) => a.position - b.position).map((o) => o.prompt ?? '');
}

export const shuffle = <T>(items: readonly T[]): T[] => {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/** The order a student sees the options in; an ordering question never comes already solved. */
export function shuffleOptions(question: { type: QuestionType; options: readonly KeyOption[] }): string[] {
  const ids = question.options.map((o) => o.id);
  if (question.type !== 'ORDERING' || ids.length < 2) return shuffle(ids);
  const key = correctIds(question.options);
  for (;;) {
    const order = shuffle(ids);
    if (order.some((id, i) => id !== key[i])) return order;
  }
}

/** How many of the chosen options are right: in their place, or for a choice question simply correct. */
export function countCorrect(type: QuestionType, key: readonly string[], selected: readonly string[]): number {
  if (isPlacement(type)) return key.filter((id, i) => selected[i] === id).length;
  const correct = new Set(key);
  return selected.filter((id) => correct.has(id)).length;
}

/**
 * Checks a student's answer to one question (D27, D142) and returns how many
 * of the chosen options are right. Rejects options that were not shown,
 * repeats, more picks than the question has correct options and, for matching
 * and ordering, an answer that does not name every place. Shared by the
 * attempts of every mode and by assessment attempts (D134).
 */
export function checkSelection(type: QuestionType, shown: readonly string[], key: readonly string[], selected: readonly string[]): number {
  const placement = isPlacement(type);
  const picked = placement ? selected.filter((id) => id !== EMPTY_PLACE) : selected;
  const visible = new Set(shown);
  if (new Set(picked).size !== picked.length || picked.some((id) => !visible.has(id))) {
    throw new BadRequestException('Invalid options');
  }
  if (selected.length > key.length) throw new BadRequestException('Too many options selected');
  if (placement && selected.length > 0 && selected.length !== key.length) {
    throw new BadRequestException('Every place must be listed');
  }
  return countCorrect(type, key, selected);
}
