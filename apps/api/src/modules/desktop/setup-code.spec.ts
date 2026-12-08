import { displayNameHint, hashSetupCode, isSetupCodeShape, newSetupCode, normalizeSetupCode } from './setup-code.js';

describe('Savolchi setup codes (D127)', () => {
  it('makes 16 Crockford base32 characters in four groups', () => {
    const codes = new Set(Array.from({ length: 200 }, newSetupCode));
    expect(codes.size).toBe(200);
    for (const c of codes) {
      expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
      expect(isSetupCodeShape(c)).toBe(true);
    }
  });

  it('forgives case, spaces, dashes and look-alike letters', () => {
    expect(normalizeSetupCode(' 7kq2-m9xd 4hip-zr8o ')).toBe('7KQ2M9XD4H1PZR80');
    expect(hashSetupCode('p'.repeat(32), '7KQ2-M9XD-4H1P-ZR80')).toBe(hashSetupCode('p'.repeat(32), '7kq2m9xd4hlpzr8o'));
    expect(hashSetupCode('a'.repeat(32), 'X')).not.toBe(hashSetupCode('b'.repeat(32), 'X'));
    expect(isSetupCodeShape('ABCD-EFGH')).toBe(false);
    expect(isSetupCodeShape('UUUU-UUUU-UUUU-UUUU')).toBe(false);
  });

  it('shows the first name and the first letter of the surname', () => {
    expect(displayNameHint('Aziza Karimova')).toBe('Aziza K.');
    expect(displayNameHint('  Firdavs ')).toBe('Firdavs');
  });
});
