import { updateNameSchema, updateProfileSchema } from './profile.service.js';

describe('profile schemas', () => {
  const ok = { universityId: crypto.randomUUID(), programId: crypto.randomUUID(), courseYear: 1 };

  it('accepts course years 1–7 only', () => {
    expect(updateProfileSchema.safeParse(ok).success).toBe(true);
    expect(updateProfileSchema.safeParse({ ...ok, courseYear: 7 }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ ...ok, courseYear: 0 }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ ...ok, courseYear: 8 }).success).toBe(false);
  });

  it('trims the display name and rejects an empty one', () => {
    expect(updateNameSchema.parse({ displayName: '  Ali  ' }).displayName).toBe('Ali');
    expect(updateNameSchema.safeParse({ displayName: '   ' }).success).toBe(false);
  });
});
