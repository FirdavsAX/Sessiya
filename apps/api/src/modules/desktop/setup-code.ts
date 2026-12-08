import { createHash, createHmac, randomBytes } from 'node:crypto';

/** Crockford base32: no I, L, O, U (D127). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 16 characters (80 bits) shown as XXXX-XXXX-XXXX-XXXX. */
export function newSetupCode(): string {
  const bytes = randomBytes(10);
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let out = '';
  for (let i = 0; i < 16; i++) {
    out = ALPHABET[Number(bits & 31n)] + out;
    bits >>= 5n;
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Uppercase, no spaces or dashes, O→0 and I/L→1, so a mistyped look-alike still matches. */
export function normalizeSetupCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

/** Only this is stored, with the last 4 characters as a hint. */
export function hashSetupCode(pepper: string, code: string): string {
  return createHmac('sha256', pepper).update(normalizeSetupCode(code)).digest('hex');
}

/** A well-formed code: 16 alphabet characters after normalising. */
export function isSetupCodeShape(code: string): boolean {
  const n = normalizeSetupCode(code);
  return n.length === 16 && [...n].every((c) => ALPHABET.includes(c));
}

/** 32 random bytes, base64url: kept by the app, stored here only as sha256. */
export function newActivationToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashActivationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** "Aziza Karimova" → "Aziza K.": enough for the teacher to see the code is theirs. */
export function displayNameHint(name: string): string {
  const [first = '', second] = name.trim().split(/\s+/);
  return second ? `${first} ${second[0]!.toUpperCase()}.` : first;
}
