import { isActive, modeAccess } from './access.service.js';

describe('isActive', () => {
  const now = new Date('2026-12-05T10:00:00Z');
  it('is closed without a row or after revoking', () => {
    expect(isActive(null, now)).toBe(false);
    expect(isActive({ revokedAt: now, expiresAt: null }, now)).toBe(false);
  });
  it('is open forever without an end date, and until the end date with one', () => {
    expect(isActive({ revokedAt: null, expiresAt: null }, now)).toBe(true);
    expect(isActive({ revokedAt: null, expiresAt: new Date('2026-12-06T00:00:00Z') }, now)).toBe(true);
    expect(isActive({ revokedAt: null, expiresAt: now }, now)).toBe(false);
  });
});

describe('modeAccess (D37)', () => {
  it('opens every mode with access', () => {
    expect(modeAccess(true, 'EXAM_SIMULATION')).toBe('FULL');
    expect(modeAccess(true, 'PRACTICE')).toBe('FULL');
  });
  it('allows only sample Practice without access', () => {
    expect(modeAccess(false, 'PRACTICE')).toBe('SAMPLE');
    for (const mode of ['ALL_QUESTIONS', 'SHADOW', 'ENDLESS', 'EXAM_SIMULATION'] as const) {
      expect(modeAccess(false, mode)).toBe('DENIED');
    }
  });
});
