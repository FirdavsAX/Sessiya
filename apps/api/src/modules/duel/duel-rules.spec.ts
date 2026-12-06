import { decideDuel, isExactlyCorrect, selectionError, tally, winnerPoints } from './duel-rules.js';

describe('duel rules', () => {
  it('more correct answers wins', () => {
    expect(decideDuel({ correct: 17, correctMs: 300_000 }, { correct: 14, correctMs: 10_000 })).toBe('PLAYER_ONE_WON');
    expect(decideDuel({ correct: 3, correctMs: 1 }, { correct: 4, correctMs: 99_000 })).toBe('PLAYER_TWO_WON');
  });

  it('equal counts: lower correct-answer time wins, equal time is a draw', () => {
    expect(decideDuel({ correct: 15, correctMs: 180_000 }, { correct: 15, correctMs: 210_000 })).toBe('PLAYER_ONE_WON');
    expect(decideDuel({ correct: 15, correctMs: 210_000 }, { correct: 15, correctMs: 180_000 })).toBe('PLAYER_TWO_WON');
    expect(decideDuel({ correct: 15, correctMs: 180_000 }, { correct: 15, correctMs: 180_000 })).toBe('DRAW');
    expect(decideDuel({ correct: 0, correctMs: 0 }, { correct: 0, correctMs: 0 })).toBe('DRAW');
  });

  it('counts only correctly answered questions in the time', () => {
    expect(tally([
      { isCorrect: true, responseMs: 1000 },
      { isCorrect: false, responseMs: 500 },
      { isCorrect: true, responseMs: 2500 },
    ])).toEqual({ correct: 2, correctMs: 3500 });
  });

  it('validates a selection against the shown options', () => {
    const shown = ['a', 'b', 'c', 'd'];
    expect(selectionError(['a'], shown, 'SINGLE_CHOICE', 1)).toBeNull();
    expect(selectionError([], shown, 'SINGLE_CHOICE', 1)).not.toBeNull();
    expect(selectionError(['a', 'b'], shown, 'SINGLE_CHOICE', 1)).not.toBeNull();
    expect(selectionError(['a', 'a'], shown, 'MULTIPLE_CHOICE', 2)).not.toBeNull();
    expect(selectionError(['x'], shown, 'SINGLE_CHOICE', 1)).not.toBeNull();
  });

  it('a multiple-choice answer must pick exactly as many options as the question has correct ones', () => {
    const shown = ['a', 'b', 'c', 'd'];
    expect(selectionError(['a', 'b'], shown, 'MULTIPLE_CHOICE', 2)).toBeNull();
    expect(selectionError(['a'], shown, 'MULTIPLE_CHOICE', 2)).toBe('Choose exactly 2 options');
    expect(selectionError(['a', 'b', 'c'], shown, 'MULTIPLE_CHOICE', 2)).toBe('Choose exactly 2 options');
    expect(selectionError(['a', 'b', 'c'], shown, 'MULTIPLE_CHOICE', 3)).toBeNull();
    expect(selectionError(['a', 'b'], shown, 'MULTIPLE_CHOICE', 3)).not.toBeNull();
    expect(selectionError(['a', 'b', 'c', 'd'], shown, 'MULTIPLE_CHOICE', 3)).not.toBeNull();
  });

  it('a multiple-choice answer is correct only with exactly the correct set', () => {
    expect(isExactlyCorrect(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(isExactlyCorrect(['a'], ['a', 'b'])).toBe(false);
    expect(isExactlyCorrect(['a', 'b', 'c'], ['a', 'b'])).toBe(false);
  });

  it('gives the winner 2.4 per correct answer', () => {
    expect(winnerPoints(17)).toBe(40.8);
    expect(winnerPoints(25)).toBe(60);
    expect(winnerPoints(0)).toBe(0);
  });
});
