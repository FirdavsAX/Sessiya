import { BadRequestException } from '@nestjs/common';
import { checkSelection } from './answer-check.js';

describe('checkSelection', () => {
  const shown = ['a', 'b', 'c', 'd'];

  it('counts the correct options picked', () => {
    expect(checkSelection(shown, ['a', 'c'], ['a', 'b'])).toBe(1);
    expect(checkSelection(shown, ['a', 'c'], ['c', 'a'])).toBe(2);
    expect(checkSelection(shown, ['a'], [])).toBe(0);
  });

  it('rejects options not shown, repeats and too many picks', () => {
    expect(() => checkSelection(shown, ['a'], ['x'])).toThrow(BadRequestException);
    expect(() => checkSelection(shown, ['a', 'b'], ['a', 'a'])).toThrow('Invalid options');
    expect(() => checkSelection(shown, ['a'], ['a', 'b'])).toThrow('Too many options selected');
  });
});
