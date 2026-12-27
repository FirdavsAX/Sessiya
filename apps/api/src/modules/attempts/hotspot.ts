import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { QuestionType } from '../../generated/prisma/client.js';
import { checkSelection } from './answer-check.js';

// HOTSPOT questions (D141): the student puts a marker on the picture; it is
// right when its point is inside one of the question's areas. Everything is in
// percent of the picture, so it is the same place on every screen.

const percent = z.number().min(0).max(100);

export const pointSchema = z.strictObject({ x: percent, y: percent });
export type Point = z.infer<typeof pointSchema>;

export const areaSchema = z
  .object({
    shape: z.enum(['rect', 'ellipse']),
    /** The box around the area */
    left: percent,
    top: percent,
    width: percent.min(1),
    height: percent.min(1),
  })
  // The small allowance is for sums like 27.6 + 72.4
  .refine((a) => a.left + a.width <= 100.01 && a.top + a.height <= 100.01, { message: 'The area is outside the picture' });
export type Area = z.infer<typeof areaSchema>;

export const MAX_AREAS = 10;
export const areasSchema = z.array(areaSchema).min(1).max(MAX_AREAS);

/** The edge belongs to the area. */
function inside(p: Point, a: Area): boolean {
  if (a.shape === 'rect') return p.x >= a.left && p.x <= a.left + a.width && p.y >= a.top && p.y <= a.top + a.height;
  const dx = (p.x - a.left) / a.width - 0.5;
  const dy = (p.y - a.top) / a.height - 0.5;
  return dx * dx + dy * dy <= 0.25;
}

export const hits = (p: Point, areas: readonly Area[]): boolean => areas.some((a) => inside(p, a));

/** The database columns are written only by us, through the schemas above. */
export const asAreas = (value: unknown): Area[] | null => (value as Area[] | null) ?? null;
export const asPoint = (value: unknown): Point | null => (value as Point | null) ?? null;

/** What a question's answer is checked against: its options, or its areas (HOTSPOT). */
export interface AnswerKey {
  type: QuestionType;
  optionIds: readonly string[];
  correctOptionIds: readonly string[];
  areas: readonly Area[] | null;
}

export interface GivenAnswer {
  selectedOptionIds: readonly string[];
  point?: Point | null;
}

/** How many right things the question asks for: a HOTSPOT has one place. */
export const correctCountOf = (key: Pick<AnswerKey, 'correctOptionIds' | 'areas'>): number => (key.areas ? 1 : key.correctOptionIds.length);

export const isAnswered = (a: GivenAnswer): boolean => a.selectedOptionIds.length > 0 || !!a.point;

/** How much of the answer is right (0..correctCountOf). Refuses an answer that does not fit the question. */
export function checkAnswer(key: AnswerKey, given: GivenAnswer): number {
  if (!key.areas) {
    if (given.point) throw new BadRequestException('This question takes options, not a point');
    return checkSelection(key.type, key.optionIds, key.correctOptionIds, given.selectedOptionIds);
  }
  if (given.selectedOptionIds.length > 0) throw new BadRequestException('This question takes a point, not options');
  return given.point && hits(given.point, key.areas) ? 1 : 0;
}
