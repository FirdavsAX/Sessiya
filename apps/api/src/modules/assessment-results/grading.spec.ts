import { describe, expect, it } from 'vitest';
import type { GradingPolicy } from './grading-policy.js';
import { gradeAssessment, type GradableQuestion } from './grading.js';

const q = (id: string, correct: string[], selected: string[], options = ['a', 'b', 'c', 'd']): GradableQuestion => ({
  questionId: id,
  type: correct.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE',
  optionIds: options,
  correctOptionIds: correct,
  selectedOptionIds: selected,
});

/** One point a question, no pass mark: how assessments before D138 are graded. */
const plain = (totalPoints: number): GradingPolicy => ({ totalPoints, passPoints: null, gradeScale: null });

describe('gradeAssessment', () => {
  it('counts correct, incorrect and unanswered and scores one point a question', () => {
    const g = gradeAssessment([q('1', ['a'], ['a']), q('2', ['b'], ['c']), q('3', ['a'], []), q('4', ['d'], ['d'])], plain(4));
    expect(g).toMatchObject({
      totalQuestions: 4,
      correctCount: 2,
      incorrectCount: 1,
      unansweredCount: 1,
      score: 2,
      maxScore: 4,
      scorePercent: 50,
    });
    expect(g.questions.map((x) => x.isCorrect)).toEqual([true, false, false, true]);
    expect(g.questions.map((x) => x.answered)).toEqual([true, true, false, true]);
  });

  it('gives partial credit for multi-answer questions, counted as incorrect', () => {
    const g = gradeAssessment([q('1', ['a', 'b'], ['a']), q('2', ['a', 'b', 'c'], ['a', 'b', 'd'])], plain(2));
    expect(g.questions.map((x) => x.score)).toEqual([0.5, 0.67]);
    expect(g).toMatchObject({ correctCount: 0, incorrectCount: 2, score: 1.17, maxScore: 2, scorePercent: 58.33 });
  });

  it('ignores options that were not shown and repeated picks', () => {
    const g = gradeAssessment([q('1', ['a'], ['zz']), q('2', ['a'], ['a', 'a'])], plain(2));
    expect(g.questions[0]).toMatchObject({ answered: false, score: 0 });
    expect(g.questions[1]).toMatchObject({ answered: true, isCorrect: true, score: 1 });
  });

  it('gives nothing for more picks than correct options', () => {
    const g = gradeAssessment([q('1', ['a'], ['a', 'b'])], plain(1));
    expect(g.questions[0]).toMatchObject({ answered: true, isCorrect: false, score: 0 });
  });

  it('handles an empty attempt', () => {
    expect(gradeAssessment([], plain(10))).toMatchObject({ totalQuestions: 0, score: 0, maxScore: 10, scorePercent: 0 });
  });

  it("applies the organiser's rule: points, pass mark and grade (D138)", () => {
    const rule: GradingPolicy = {
      totalPoints: 100,
      passPoints: 70,
      gradeScale: [
        { label: '5', minPercent: 90 },
        { label: '4', minPercent: 80 },
        { label: '3', minPercent: 70 },
        { label: '2', minPercent: 0 },
      ],
    };
    const of = (right: number, total: number) =>
      gradeAssessment(Array.from({ length: total }, (_, i) => q(String(i), ['a'], [i < right ? 'a' : 'b'])), rule);
    expect(of(20, 20)).toMatchObject({ score: 100, passed: true, grade: '5' });
    expect(of(14, 20)).toMatchObject({ score: 70, passed: true, grade: '3' });
    expect(of(13, 20)).toMatchObject({ score: 65, passed: false, grade: '2' });
    // 100 points over 30 questions: 3.33 each, but all correct is exactly 100
    expect(of(30, 30)).toMatchObject({ score: 100, maxScore: 100, scorePercent: 100, grade: '5' });
    expect(of(21, 30)).toMatchObject({ score: 70, passed: true });
  });

  it('is deterministic', () => {
    const input = [q('1', ['a', 'c'], ['c']), q('2', ['b'], ['b'])];
    expect(gradeAssessment(input, plain(2))).toEqual(gradeAssessment(input, plain(2)));
  });
});
