import { EXAM_MIN_MS_PER_QUESTION, finishedTooFast, tashkentDayStart } from './points-limits.js';

describe('tashkentDayStart', () => {
  it('is midnight in Tashkent (19:00 UTC of the day before)', () => {
    expect(tashkentDayStart(new Date('2026-12-07T16:39:00Z')).toISOString()).toBe('2026-12-06T19:00:00.000Z');
    // 00:30 in Tashkent is already the next day
    expect(tashkentDayStart(new Date('2026-12-07T19:30:00Z')).toISOString()).toBe('2026-12-07T19:00:00.000Z');
    expect(tashkentDayStart(new Date('2026-12-07T19:00:00Z')).toISOString()).toBe('2026-12-07T19:00:00.000Z');
  });
});

describe('finishedTooFast', () => {
  const start = new Date('2026-12-07T10:00:00Z');
  it('needs at least 5 seconds per question', () => {
    expect(finishedTooFast(start, new Date(start.getTime() + 25 * EXAM_MIN_MS_PER_QUESTION - 1), 25)).toBe(true);
    expect(finishedTooFast(start, new Date(start.getTime() + 25 * EXAM_MIN_MS_PER_QUESTION), 25)).toBe(false);
  });
});
