import { pickExamQuestions } from './exam.service.js';

const pool = (single: number, multi: number) => [
  ...Array.from({ length: single }, (_, i) => ({ id: `s${i}`, type: 'SINGLE_CHOICE' as const })),
  ...Array.from({ length: multi }, (_, i) => ({ id: `m${i}`, type: 'MULTIPLE_CHOICE' as const })),
];

describe('pickExamQuestions', () => {
  it('never takes more multiple-choice questions than the cap', () => {
    for (let i = 0; i < 50; i++) {
      const picked = pickExamQuestions(pool(20, 40), 26, 13)!;
      expect(picked).toHaveLength(26);
      expect(picked.filter((q) => q.type === 'MULTIPLE_CHOICE').length).toBeLessThanOrEqual(13);
    }
  });
  it('is null when the pool cannot fill the exam within the cap', () => {
    expect(pickExamQuestions(pool(10, 40), 25, 12)).toBeNull();
    expect(pickExamQuestions(pool(10, 5), 25, 12)).toBeNull();
  });
});
