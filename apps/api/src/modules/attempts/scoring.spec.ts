import { describe, expect, it } from 'vitest';
import { bestStreak, questionValue, scoreQuestion, scoreSession, type ScoredQuestion } from './scoring.js';

const full = (n = 1): ScoredQuestion => ({ correctCount: n, foundCorrect: n });
const exam = { totalPoints: 30, questionCount: 25, passPercent: 70 };

describe('questionValue', () => {
  it('is total points / question count with 2 decimals', () => {
    expect(questionValue(30, 25)).toBe(1.2);
    expect(questionValue(10, 3)).toBe(3.33);
    expect(questionValue(30, 0)).toBe(0);
  });
});

describe('scoreQuestion', () => {
  it('splits the value between correct options (docs/05 table)', () => {
    expect(scoreQuestion({ correctCount: 1, foundCorrect: 1 }, 1.2).score).toBe(1.2);
    expect(scoreQuestion({ correctCount: 2, foundCorrect: 1 }, 1.2).score).toBe(0.6);
    expect(scoreQuestion({ correctCount: 3, foundCorrect: 2 }, 1.2).score).toBe(0.8);
    expect(scoreQuestion({ correctCount: 3, foundCorrect: 3 }, 1.2)).toEqual({ score: 1.2, isFullyCorrect: true });
  });

  it('gives 0 when nothing correct is found and never subtracts', () => {
    expect(scoreQuestion({ correctCount: 2, foundCorrect: 0 }, 1.2)).toEqual({ score: 0, isFullyCorrect: false });
  });

  it('ignores more found than correct', () => {
    expect(scoreQuestion({ correctCount: 2, foundCorrect: 5 }, 1.2).score).toBe(1.2);
  });
});

describe('scoreSession', () => {
  it('docs/08 example: 20 full + 2 of 3 on two questions + 3 wrong = 25.6/30, passed', () => {
    const qs = [
      ...Array.from({ length: 20 }, () => full()),
      { correctCount: 3, foundCorrect: 2 },
      { correctCount: 3, foundCorrect: 2 },
      ...Array.from({ length: 3 }, () => ({ correctCount: 1, foundCorrect: 0 })),
    ];
    const r = scoreSession(qs, exam);
    expect(r.score).toBe(25.6);
    expect(r.maxScore).toBe(30);
    expect(r.scorePercent).toBe(85.33);
    expect(r.passed).toBe(true);
  });

  it('18/30 is exactly 60% and fails at 70%', () => {
    const qs = [...Array.from({ length: 15 }, () => full()), ...Array.from({ length: 10 }, () => ({ correctCount: 1, foundCorrect: 0 }))];
    const r = scoreSession(qs, exam);
    expect(r.score).toBe(18);
    expect(r.scorePercent).toBe(60);
    expect(r.passed).toBe(false);
  });

  it('exactly the pass percent passes', () => {
    const qs = Array.from({ length: 10 }, (_, i) => ({ correctCount: 1, foundCorrect: i < 7 ? 1 : 0 }));
    const r = scoreSession(qs, { totalPoints: 10, questionCount: 10, passPercent: 70 });
    expect(r.scorePercent).toBe(70);
    expect(r.passed).toBe(true);
  });

  it('never loses points to rounding: every total is reachable', () => {
    for (const count of [3, 7, 26, 30, 100]) {
      const r = scoreSession(Array.from({ length: count }, () => full(3)), { totalPoints: 100, questionCount: count });
      expect([r.score, r.maxScore, r.scorePercent]).toEqual([100, 100, 100]);
    }
  });

  it('unanswered session scores 0 and has no passed flag without a threshold', () => {
    const r = scoreSession([{ correctCount: 1, foundCorrect: 0 }], { totalPoints: 1.2, questionCount: 1 });
    expect(r.score).toBe(0);
    expect(r.passed).toBeUndefined();
  });
});

describe('bestStreak', () => {
  it('is the longest run of fully correct answers; a wrong or missing answer breaks it', () => {
    expect(bestStreak([])).toBe(0);
    expect(bestStreak([false, null])).toBe(0);
    expect(bestStreak([true, true, false, true, true, true, null, true])).toBe(3);
  });
});
