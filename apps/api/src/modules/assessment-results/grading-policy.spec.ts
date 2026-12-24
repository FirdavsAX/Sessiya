import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defaultGrading, gradingFields, judge, policyProblem, type GradeLevel } from './grading-policy.js';

const scale: GradeLevel[] = [
  { label: '5', minPercent: 90 },
  { label: '3', minPercent: 56 },
  { label: '2', minPercent: 0 },
];

describe('policyProblem', () => {
  it('accepts the default and a pass mark where a grade starts', () => {
    expect(policyProblem(defaultGrading())).toBeNull();
    expect(policyProblem({ totalPoints: 30, passPoints: 16.8, gradeScale: scale })).toBeNull();
    expect(policyProblem({ totalPoints: 30, passPoints: null, gradeScale: scale })).toBeNull();
  });

  it('refuses a pass mark above the total or inside a grade', () => {
    expect(policyProblem({ totalPoints: 30, passPoints: 31, gradeScale: null })).toMatch(/above/);
    expect(policyProblem({ totalPoints: 100, passPoints: 70, gradeScale: scale })).toMatch(/grade starts/);
  });
});

describe('judge', () => {
  it('compares points at the exact boundary', () => {
    const p = { totalPoints: 30, passPoints: 16.8, gradeScale: scale };
    expect(judge(16.8, p)).toEqual({ passed: true, grade: '3' });
    expect(judge(16.79, p)).toEqual({ passed: false, grade: '2' });
    expect(judge(0, p)).toEqual({ passed: false, grade: '2' });
  });

  it('gives neither without a pass mark and a scale', () => {
    expect(judge(5, { totalPoints: 10, passPoints: null, gradeScale: null })).toEqual({ passed: null, grade: null });
  });
});

describe('gradingFields', () => {
  const schema = z.object(gradingFields);
  it('sorts the scale and refuses repeats and a scale that does not reach 0', () => {
    expect(schema.parse({ gradeScale: scale.toReversed() }).gradeScale).toEqual(scale);
    expect(schema.safeParse({ gradeScale: scale.slice(0, 2) }).success).toBe(false);
    expect(schema.safeParse({ gradeScale: [...scale, { label: '1', minPercent: 0 }] }).success).toBe(false);
    expect(schema.safeParse({ gradeScale: [...scale, { label: '5', minPercent: 10 }] }).success).toBe(false);
  });

  it('refuses points outside the range or finer than hundredths', () => {
    for (const totalPoints of [0, -1, 1000.01, 10.005]) expect(schema.safeParse({ totalPoints }).success).toBe(false);
    expect(schema.parse({ totalPoints: 33.33 })).toEqual({ totalPoints: 33.33 });
  });
});
