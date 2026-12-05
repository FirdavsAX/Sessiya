import { CODE_ALPHABET, FailedAttempts, newCode, normalizeCode } from './activation-code.js';

describe('activation codes', () => {
  it('makes SES-XXXX-XXXX codes without look-alike letters', () => {
    for (let i = 0; i < 200; i++) {
      const code = newCode();
      expect(code).toMatch(/^SES-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      expect([...code.slice(4).replace('-', '')].every((c) => CODE_ALPHABET.includes(c))).toBe(true);
      expect(normalizeCode(code)).toBe(code);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });

  it('accepts what students type', () => {
    expect(normalizeCode(' ses-7k2m-9qxa ')).toBe('SES-7K2M-9QXA');
    expect(normalizeCode('7K2M 9QXA')).toBe('SES-7K2M-9QXA');
    expect(normalizeCode('SES7K2M9QXA')).toBe('SES-7K2M-9QXA');
    expect(normalizeCode('SES-7K2M-9QX')).toBeNull();
    expect(normalizeCode('SES-0K2M-9QXA')).toBeNull();
  });
});

describe('FailedAttempts', () => {
  it('allows 5 wrong codes in 15 minutes, then makes the user wait', () => {
    const limiter = new FailedAttempts();
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(limiter.waitMs('u', t + i)).toBe(0);
      limiter.fail('u', t + i);
    }
    expect(limiter.waitMs('u', t + 10)).toBe(15 * 60_000 - 10);
    expect(limiter.waitMs('other', t + 10)).toBe(0);
    expect(limiter.waitMs('u', t + 15 * 60_000 + 1)).toBe(0);
  });
});
