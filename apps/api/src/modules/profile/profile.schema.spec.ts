import { updateNameSchema, updateProfileSchema } from './profile.service.js';

describe('profile schemas', () => {
  it('needs a university; the term id is optional for a teacher (D128)', () => {
    const ok = { universityId: crypto.randomUUID(), programTermId: crypto.randomUUID() };
    expect(updateProfileSchema.safeParse(ok).success).toBe(true);
    expect(updateProfileSchema.safeParse({ ...ok, programTermId: 'x' }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ universityId: ok.universityId, asTeacher: true }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ programTermId: ok.programTermId }).success).toBe(false);
  });

  it('takes the terms checkbox only as true (D111)', () => {
    const ok = { universityId: crypto.randomUUID(), programTermId: crypto.randomUUID() };
    expect(updateProfileSchema.safeParse({ ...ok, acceptTerms: true }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ ...ok, acceptTerms: false }).success).toBe(false);
  });

  it('trims the display name and rejects an empty one', () => {
    expect(updateNameSchema.parse({ displayName: '  Ali  ' }).displayName).toBe('Ali');
    expect(updateNameSchema.safeParse({ displayName: '   ' }).success).toBe(false);
  });
});
