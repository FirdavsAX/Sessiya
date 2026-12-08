import { updateNameSchema } from './profile.service.js';

describe('updateNameSchema', () => {
  const ok = (displayName: string) => updateNameSchema.safeParse({ displayName }).success;

  it('refuses names that look like the staff (D115)', () => {
    for (const name of ['Admin', 'Sessiya admin', 'ADMINISTRATOR', 'sessiya', 'Asosan', 'asosan.uz admin', 'Support 24/7', 'moderator Ali']) expect(ok(name)).toBe(false);
  });

  it('keeps ordinary names, also ones that only contain those letters', () => {
    for (const name of ['Ali Valiyev', 'Adminov Jasur', 'Sessiyachi', 'Asosanov', 'Муҳаммад']) expect(ok(name)).toBe(true);
  });
});
