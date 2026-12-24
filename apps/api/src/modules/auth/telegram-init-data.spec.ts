import { signInitData } from '../../test/telegram-init-data.js';
import { INIT_DATA_TTL_MS, miniAppLoginId, readInitData } from './telegram-init-data.js';

const TOKEN = '123:abc';
const now = new Date('2026-12-24T10:00:00Z');
const user = { id: 42, first_name: "O'g'iloy & Co", username: 'ogiloy' };
const signed = signInitData(TOKEN, user, now);

describe('readInitData (D137)', () => {
  it('reads the user of data signed for this bot', () => {
    expect(readInitData(signed, TOKEN, now)).toEqual({ user, fresh: true });
  });

  it('refuses another bot, a changed user, a missing hash, a repeated field and junk', () => {
    expect(readInitData(signed, '123:other', now)).toBeNull();
    const changed = new URLSearchParams(signed);
    changed.set('user', JSON.stringify({ ...user, id: 43 }));
    expect(readInitData(changed.toString(), TOKEN, now)).toBeNull();
    const unsigned = new URLSearchParams(signed);
    unsigned.delete('hash');
    expect(readInitData(unsigned.toString(), TOKEN, now)).toBeNull();
    expect(readInitData(`user=%7B%22id%22%3A43%7D&${signed}`, TOKEN, now)).toBeNull();
    expect(readInitData('hash=zz', TOKEN, now)).toBeNull();
  });

  it('refuses a bot and data without a user', () => {
    expect(readInitData(signInitData(TOKEN, { ...user, is_bot: true }, now), TOKEN, now)).toBeNull();
    expect(readInitData(signInitData(TOKEN, user, now, { user: '' }), TOKEN, now)).toBeNull();
  });

  it('marks old data and data from the future as not fresh', () => {
    const at = (ms: number) => readInitData(signed, TOKEN, new Date(now.getTime() + ms))?.fresh;
    expect(at(INIT_DATA_TTL_MS)).toBe(true);
    expect(at(INIT_DATA_TTL_MS + 1)).toBe(false);
    expect(at(-5 * 60 * 1000)).toBe(false);
  });
});

describe('miniAppLoginId', () => {
  it('is a uuid, the same for one user and device kind', () => {
    const id = miniAppLoginId('u1', 'Telegram · Android');
    expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(miniAppLoginId('u1', 'Telegram · Android')).toBe(id);
    expect(miniAppLoginId('u1', 'Telegram · iOS')).not.toBe(id);
    expect(miniAppLoginId('u2', 'Telegram · Android')).not.toBe(id);
  });
});
