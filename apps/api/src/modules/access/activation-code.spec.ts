import { CODE_ALPHABET, codeState, FailedAttempts, maskCode, newCode, normalizeCode } from './activation-code.js';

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
    for (let i = 0; i < 5; i++) expect(limiter.take('u', t + i)).toBe(0);
    expect(limiter.take('u', t + 10)).toBe(15 * 60_000 - 10);
    expect(limiter.waitMs('other', t + 10)).toBe(0);
    expect(limiter.waitMs('u', t + 15 * 60_000 + 1)).toBe(0);
  });

  it('counts parallel tries at once, so they cannot all pass the check (audit L1)', () => {
    const limiter = new FailedAttempts();
    const t = 1_000_000;
    // Ten requests at the same moment: only five get through.
    const passed = Array.from({ length: 10 }, () => limiter.take('u', t)).filter((w) => w === 0);
    expect(passed).toHaveLength(5);
  });

  it('gives back a try that was not a wrong code', () => {
    const limiter = new FailedAttempts();
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(limiter.take('u', t + i)).toBe(0);
    limiter.forgive('u', t + 4);
    expect(limiter.waitMs('u', t + 5)).toBe(0);
    limiter.forgive('u', t + 99); // never taken: nothing changes
    expect(limiter.take('u', t + 5)).toBe(0);
    expect(limiter.waitMs('u', t + 6)).toBeGreaterThan(0);
  });

  it('works out the state from the dates, redeemed and revoked first (D104)', () => {
    const now = new Date('2026-12-06T12:00:00Z');
    const past = new Date('2026-12-06T11:59:59Z');
    const future = new Date('2026-12-07T00:00:00Z');
    const base = { redeemedAt: null, revokedAt: null, expiresAt: null, agentId: null };
    expect(codeState(base, false, now)).toBe('CREATED');
    expect(codeState({ ...base, agentId: 'a' }, false, now)).toBe('ASSIGNED');
    expect(codeState({ ...base, agentId: 'a' }, true, now)).toBe('SOLD');
    expect(codeState({ ...base, agentId: 'a', expiresAt: future }, true, now)).toBe('SOLD');
    expect(codeState({ ...base, agentId: 'a', expiresAt: past }, true, now)).toBe('EXPIRED');
    expect(codeState({ ...base, expiresAt: now }, false, now)).toBe('EXPIRED');
    expect(codeState({ ...base, revokedAt: past, expiresAt: past }, false, now)).toBe('REVOKED');
    expect(codeState({ ...base, redeemedAt: past, expiresAt: past, agentId: 'a' }, true, now)).toBe('REDEEMED');
  });

  it('masks a code but keeps the last part for finding it', () => {
    expect(maskCode('SES-7K2M-9QXA')).toBe('SES-••••-9QXA');
  });
});
