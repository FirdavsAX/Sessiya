import { sessionsOverLimit } from './sessions.service.js';

const at = (min: number) => new Date(Date.UTC(2026, 11, 10, 8, min));
const s = (id: string, min: number, loginId: string | null = null) => ({ id, userAgent: null, lastUsedAt: at(min), loginId });
const ids = (list: { id: string }[]) => list.map((x) => x.id).sort();

describe('sessionsOverLimit (D35)', () => {
  it('closes the least recently used session when 3 devices are signed in', () => {
    expect(ids(sessionsOverLimit([s('a', 1), s('b', 0), s('c', 2)]))).toEqual(['b']);
  });

  it('counts the two sessions of one Telegram login as one device', () => {
    // PC page + the bot button on the phone (login L1), then the phone's own login (L2)
    const active = [s('pc', 0, 'L1'), s('phone-tg', 1, 'L1'), s('phone', 2, 'L2'), s('phone-tg2', 3, 'L2')];
    expect(sessionsOverLimit(active)).toEqual([]);
  });

  it('closes every session of the least recently used login together, by its latest use', () => {
    const active = [s('a1', 0, 'L1'), s('a2', 9, 'L1'), s('b', 1), s('c', 2)];
    expect(ids(sessionsOverLimit(active))).toEqual(['b']);
    expect(ids(sessionsOverLimit([s('a1', 0, 'L1'), s('a2', 1, 'L1'), s('b', 5), s('c', 6)]))).toEqual(['a1', 'a2']);
  });

  it("needs no new slot for the second session of a login that is already counted", () => {
    const active = [s('pc', 0, 'L1'), s('b', 1), s('c', 2)];
    expect(sessionsOverLimit(active, 'L1')).toEqual([]);
    expect(ids(sessionsOverLimit(active, 'L9'))).toEqual(['pc']);
  });
});
