import { describe, expect, it } from 'vitest';
import { gradeAssessment, type GradableQuestion } from './grading.js';

const q = (id: string, correct: string[], selected: string[], options = ['a', 'b', 'c', 'd']): GradableQuestion => ({
  questionId: id,
  optionIds: options,
  correctOptionIds: correct,
  selectedOptionIds: selected,
});

describe('gradeAssessment', () => {
  it('counts correct, incorrect and unanswered and scores one point a question', () => {
    const g = gradeAssessment([q('1', ['a'], ['a']), q('2', ['b'], ['c']), q('3', ['a'], []), q('4', ['d'], ['d'])]);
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
    const g = gradeAssessment([q('1', ['a', 'b'], ['a']), q('2', ['a', 'b', 'c'], ['a', 'b', 'd'])]);
    expect(g.questions.map((x) => x.score)).toEqual([0.5, 0.67]);
    expect(g).toMatchObject({ correctCount: 0, incorrectCount: 2, score: 1.17, maxScore: 2, scorePercent: 58.5 });
  });

  it('ignores options that were not shown and repeated picks', () => {
    const g = gradeAssessment([q('1', ['a'], ['zz']), q('2', ['a'], ['a', 'a'])]);
    expect(g.questions[0]).toMatchObject({ answered: false, score: 0 });
    expect(g.questions[1]).toMatchObject({ answered: true, isCorrect: true, score: 1 });
  });

  it('gives nothing for more picks than correct options', () => {
    const g = gradeAssessment([q('1', ['a'], ['a', 'b'])]);
    expect(g.questions[0]).toMatchObject({ answered: true, isCorrect: false, score: 0 });
  });

  it('handles an empty attempt', () => {
    expect(gradeAssessment([])).toMatchObject({ totalQuestions: 0, score: 0, maxScore: 0, scorePercent: 0 });
  });

  it('is deterministic', () => {
    const input = [q('1', ['a', 'c'], ['c']), q('2', ['b'], ['b'])];
    expect(gradeAssessment(input)).toEqual(gradeAssessment(input));
  });
});
