import { areasSchema, checkAnswer, correctCountOf, hits, isAnswered, type Area } from './hotspot.js';

const rect: Area = { shape: 'rect', left: 27, top: 49, width: 50, height: 21 };
const ellipse: Area = { shape: 'ellipse', left: 20, top: 20, width: 40, height: 20 };

describe('hits', () => {
  it('takes a point inside a rectangle, its edge included', () => {
    expect(hits({ x: 50, y: 60 }, [rect])).toBe(true);
    expect(hits({ x: 27, y: 49 }, [rect])).toBe(true);
    expect(hits({ x: 26.9, y: 60 }, [rect])).toBe(false);
    expect(hits({ x: 50, y: 70.1 }, [rect])).toBe(false);
  });

  it('leaves out the corners of the box around an ellipse', () => {
    expect(hits({ x: 40, y: 30 }, [ellipse])).toBe(true);
    expect(hits({ x: 20, y: 30 }, [ellipse])).toBe(true);
    expect(hits({ x: 21, y: 21 }, [ellipse])).toBe(false);
  });

  it('is right in any one of the areas', () => {
    expect(hits({ x: 40, y: 30 }, [rect, ellipse])).toBe(true);
    expect(hits({ x: 5, y: 5 }, [rect, ellipse])).toBe(false);
  });
});

describe('areasSchema', () => {
  it('refuses no areas, areas past the edge and tiny ones', () => {
    expect(areasSchema.safeParse([rect]).success).toBe(true);
    expect(areasSchema.safeParse([]).success).toBe(false);
    expect(areasSchema.safeParse([{ ...rect, left: 60 }]).success).toBe(false);
    expect(areasSchema.safeParse([{ ...rect, width: 0 }]).success).toBe(false);
  });
});

describe('checkAnswer', () => {
  const hotspot = { type: 'HOTSPOT' as const, optionIds: [], correctOptionIds: [], areas: [rect] };
  const choice = { type: 'SINGLE_CHOICE' as const, optionIds: ['a', 'b'], correctOptionIds: ['a'], areas: null };

  it('counts a hotspot as one right thing', () => {
    expect(correctCountOf(hotspot)).toBe(1);
    expect(checkAnswer(hotspot, { selectedOptionIds: [], point: { x: 50, y: 60 } })).toBe(1);
    expect(checkAnswer(hotspot, { selectedOptionIds: [], point: { x: 5, y: 5 } })).toBe(0);
    expect(checkAnswer(hotspot, { selectedOptionIds: [] })).toBe(0);
  });

  it('refuses an answer of the other kind', () => {
    expect(() => checkAnswer(hotspot, { selectedOptionIds: ['a'] })).toThrow();
    expect(() => checkAnswer(choice, { selectedOptionIds: [], point: { x: 1, y: 1 } })).toThrow();
    expect(checkAnswer(choice, { selectedOptionIds: ['a'] })).toBe(1);
  });

  it('knows an answered question', () => {
    expect(isAnswered({ selectedOptionIds: [], point: { x: 0, y: 0 } })).toBe(true);
    expect(isAnswered({ selectedOptionIds: [], point: null })).toBe(false);
  });
});
