import { BadRequestException } from '@nestjs/common';
import { EMPTY_PLACE, answerSchema, checkSelection, shuffleOptions } from './answer-check.js';

describe('checkSelection', () => {
  const shown = ['a', 'b', 'c', 'd'];

  it('counts the correct options picked', () => {
    expect(checkSelection('MULTIPLE_CHOICE', shown, ['a', 'c'], ['a', 'b'])).toBe(1);
    expect(checkSelection('MULTIPLE_CHOICE', shown, ['a', 'c'], ['c', 'a'])).toBe(2);
    expect(checkSelection('MULTIPLE_CHOICE', shown, ['a'], [])).toBe(0);
  });

  it('rejects options not shown, repeats and too many picks', () => {
    expect(() => checkSelection('MULTIPLE_CHOICE', shown, ['a'], ['x'])).toThrow(BadRequestException);
    expect(() => checkSelection('MULTIPLE_CHOICE', shown, ['a', 'b'], ['a', 'a'])).toThrow('Invalid options');
    expect(() => checkSelection('MULTIPLE_CHOICE', shown, ['a'], ['a', 'b'])).toThrow('Too many options selected');
  });

  it('counts the right places of matching and ordering answers (D142)', () => {
    const key = ['a', 'b', 'c'];
    expect(checkSelection('ORDERING', ['c', 'a', 'b'], key, ['a', 'b', 'c'])).toBe(3);
    expect(checkSelection('ORDERING', ['c', 'a', 'b'], key, ['a', 'c', 'b'])).toBe(1);
    expect(checkSelection('MATCHING', ['c', 'a', 'b'], key, [EMPTY_PLACE, EMPTY_PLACE, 'c'])).toBe(1);
    expect(checkSelection('MATCHING', ['c', 'a', 'b'], key, [])).toBe(0);
    expect(() => checkSelection('ORDERING', key, key, ['a', 'b'])).toThrow('Every place must be listed');
    expect(() => checkSelection('MATCHING', key, key, ['a', 'a', EMPTY_PLACE])).toThrow('Invalid options');
    expect(() => checkSelection('MULTIPLE_CHOICE', key, ['a', 'b'], ['a', EMPTY_PLACE])).toThrow('Invalid options');
  });
});

it('reads an answer of empty places only as no answer', () => {
  expect(answerSchema.parse([EMPTY_PLACE, EMPTY_PLACE])).toEqual([]);
});

it('never shows an ordering question already solved', () => {
  const options = ['a', 'b'].map((id, i) => ({ id, position: i + 1, isCorrect: true }));
  for (let i = 0; i < 20; i++) expect(shuffleOptions({ type: 'ORDERING', options })).toEqual(['b', 'a']);
});
