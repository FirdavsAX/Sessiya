import { tashkentDayStart } from './tashkent-day.js';

describe('tashkentDayStart', () => {
  it('is midnight in Tashkent (19:00 UTC of the day before)', () => {
    expect(tashkentDayStart(new Date('2026-12-07T16:39:00Z')).toISOString()).toBe('2026-12-06T19:00:00.000Z');
    // 00:30 in Tashkent is already the next day
    expect(tashkentDayStart(new Date('2026-12-07T19:30:00Z')).toISOString()).toBe('2026-12-07T19:00:00.000Z');
    expect(tashkentDayStart(new Date('2026-12-07T19:00:00Z')).toISOString()).toBe('2026-12-07T19:00:00.000Z');
  });
});
