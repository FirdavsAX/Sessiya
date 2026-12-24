import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { PASS_PERCENT } from '../academic/exam-rules.js';

/**
 * How an assessment's result is judged (D138). The organiser sets it, and it
 * is locked once the assessment starts, so every participant is graded by the
 * same rule. Exam Simulation has the platform's rule instead (exam-rules.ts).
 */

export interface GradeLevel {
  /** E.g. "5" or "A'lo" */
  label: string;
  /** The level starts at this share of the total points */
  minPercent: number;
}

export interface GradingPolicy {
  /** Points of a fully correct attempt; every question is worth an equal share */
  totalPoints: number;
  /** Points needed to pass; null: no pass mark */
  passPoints: number | null;
  /** Highest level first, the last one from 0; null: no grades */
  gradeScale: GradeLevel[] | null;
}

export const MAX_TOTAL_POINTS = 1000;
const hundredths = (n: number): number => Math.round(n * 100);
const points = z
  .number()
  .positive()
  .max(MAX_TOTAL_POINTS)
  .refine((n) => Math.abs(n * 100 - hundredths(n)) < 1e-6, 'At most 2 decimals');

const gradeScale = z
  .array(z.strictObject({ label: z.string().trim().min(1).max(20), minPercent: z.int().min(0).max(100) }))
  .min(2)
  .max(10)
  .transform((levels) => levels.toSorted((a, b) => b.minPercent - a.minPercent))
  .refine((l) => new Set(l.map((x) => x.minPercent)).size === l.length, 'Two levels start at the same percent')
  .refine((l) => new Set(l.map((x) => x.label)).size === l.length, 'Two levels have the same label')
  .refine((l) => l.at(-1)?.minPercent === 0, 'The lowest level must start at 0');

/** The rule's fields in a create or update request; all optional. */
export const gradingFields = {
  totalPoints: points.optional(),
  passPoints: points.nullable().optional(),
  gradeScale: gradeScale.nullable().optional(),
};

/** Points at which a share of the total starts, 2 decimals. */
export const pointsAt = (totalPoints: number, percent: number): number => Math.round(totalPoints * percent) / 100;

/** What a new assessment gets where the organiser does not choose: 100 points, the platform's pass percent, no grades. */
export const defaultGrading = (totalPoints = 100): GradingPolicy => ({
  totalPoints,
  passPoints: pointsAt(totalPoints, PASS_PERCENT),
  gradeScale: null,
});

/**
 * Why the parts do not fit together, or null. With grades, the pass mark must
 * be where one of them starts: otherwise one grade would hold both passed and
 * failed results.
 */
export function policyProblem(p: GradingPolicy): string | null {
  if (p.passPoints === null) return null;
  if (p.passPoints > p.totalPoints) return 'The pass mark is above the total points';
  const fits = p.gradeScale?.some((l) => l.minPercent > 0 && hundredths(pointsAt(p.totalPoints, l.minPercent)) === hundredths(p.passPoints!));
  return fits === false ? 'The pass mark must be where a grade starts' : null;
}

/** Passed or not, and the grade, of a score. Compares points, as the student sees them. */
export function judge(score: number, p: GradingPolicy): { passed: boolean | null; grade: string | null } {
  const got = hundredths(score);
  return {
    passed: p.passPoints === null ? null : got >= hundredths(p.passPoints),
    grade: p.gradeScale?.find((l) => got >= hundredths(pointsAt(p.totalPoints, l.minPercent)))?.label ?? null,
  };
}

/** The rule as stored on an assessment row. */
export const policyOf = (row: {
  totalPoints: Prisma.Decimal;
  passPoints: Prisma.Decimal | null;
  gradeScale: Prisma.JsonValue;
}): GradingPolicy => ({
  totalPoints: Number(row.totalPoints),
  passPoints: row.passPoints === null ? null : Number(row.passPoints),
  gradeScale: row.gradeScale as GradeLevel[] | null,
});
