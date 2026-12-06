import { safeReturnPath } from './return-path.js';

describe('safeReturnPath', () => {
  it('keeps plain site paths with their query', () => {
    expect(safeReturnPath('/')).toBe('/');
    expect(safeReturnPath('/fanlar/abc?tab=katalog')).toBe('/fanlar/abc?tab=katalog');
    expect(safeReturnPath('/arena/duel/1#x')).toBe('/arena/duel/1');
  });

  it('rejects other origins and odd values', () => {
    for (const bad of [
      undefined,
      null,
      42,
      '',
      'fanlar',
      'https://evil.example/',
      '//evil.example/x',
      '/\\evil.example',
      '/%0d%0aSet-Cookie:x'.replace('%0d%0a', '\r\n'),
      'javascript:alert(1)',
      '/' + 'a'.repeat(600),
    ]) {
      expect(safeReturnPath(bad)).toBeNull();
    }
  });

  it('never returns to the login page or the API', () => {
    expect(safeReturnPath('/login')).toBeNull();
    expect(safeReturnPath('/login?next=/x')).toBeNull();
    expect(safeReturnPath('/api/auth/logout')).toBeNull();
    expect(safeReturnPath('/./login')).toBeNull();
  });
});
