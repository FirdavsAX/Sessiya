import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import type { AuthContext, SessionsService } from './sessions.service.js';

function contextFor(cookie: string | undefined, isPublic = false): { ctx: ExecutionContext; req: Record<string, unknown> } {
  const req: Record<string, unknown> = { headers: { cookie } };
  const handler = (): void => undefined;
  if (isPublic) Reflect.defineMetadata('isPublic', true, handler);
  const ctx = {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

describe('AuthGuard', () => {
  const auth = { sessionId: 's1', user: { id: 'u1' } } as AuthContext;
  const validate = vi.fn(async (token: string) => (token === 'good' ? auth : null));
  const guard = new AuthGuard(new Reflector(), { validate } as unknown as SessionsService);

  it('lets public routes through without a cookie', async () => {
    await expect(guard.canActivate(contextFor(undefined, true).ctx)).resolves.toBe(true);
  });

  it('rejects a missing or invalid session with 401', async () => {
    await expect(guard.canActivate(contextFor(undefined).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(contextFor('__Host-sid=bad').ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('attaches the session to the request', async () => {
    const { ctx, req } = contextFor('x=1; __Host-sid=good');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.auth).toBe(auth);
  });
});
