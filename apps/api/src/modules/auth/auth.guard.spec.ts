import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import type { AuthContext, SessionsService } from './sessions.service.js';

function contextFor(cookie: string | undefined, isPublic = false, roles?: string[], type = 'http'): { ctx: ExecutionContext; req: Record<string, unknown> } {
  const req: Record<string, unknown> = { headers: { cookie } };
  const handler = (): void => undefined;
  if (isPublic) Reflect.defineMetadata('isPublic', true, handler);
  if (roles) Reflect.defineMetadata('roles', roles, handler);
  const ctx = {
    getType: () => type,
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

describe('AuthGuard', () => {
  const auth = { sessionId: 's1', user: { id: 'u1', role: 'STUDENT' } } as AuthContext;
  const admin = { sessionId: 's2', user: { id: 'u2', role: 'ADMIN' } } as AuthContext;
  const superAdmin = { sessionId: 's3', user: { id: 'u3', role: 'SUPER_ADMIN' } } as AuthContext;
  const agent = { sessionId: 's4', user: { id: 'u4', role: 'AGENT' } } as AuthContext;
  const byToken: Record<string, AuthContext> = { good: auth, admin, super: superAdmin, agent };
  const validate = vi.fn(async (token: string) => byToken[token] ?? null);
  const guard = new AuthGuard(new Reflector(), { validate } as unknown as SessionsService);

  it('lets public routes through without a cookie', async () => {
    await expect(guard.canActivate(contextFor(undefined, true).ctx)).resolves.toBe(true);
  });

  it('rejects a missing or invalid session with 401', async () => {
    await expect(guard.canActivate(contextFor(undefined).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(contextFor('__Host-sid=bad').ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('leaves Socket.IO handlers to the gateway, which checks a ws-ticket per connection', async () => {
    await expect(guard.canActivate(contextFor(undefined, false, undefined, 'ws').ctx)).resolves.toBe(true);
  });

  it('attaches the session to the request', async () => {
    const { ctx, req } = contextFor('x=1; __Host-sid=good');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.auth).toBe(auth);
  });

  it('keeps an agent out of admin routes and a student out of agent routes (D104)', async () => {
    await expect(guard.canActivate(contextFor('__Host-sid=agent', false, ['ADMIN']).ctx)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(guard.canActivate(contextFor('__Host-sid=agent', false, ['AGENT']).ctx)).resolves.toBe(true);
    await expect(guard.canActivate(contextFor('__Host-sid=good', false, ['AGENT']).ctx)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(guard.canActivate(contextFor('__Host-sid=admin', false, ['AGENT']).ctx)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('returns 403 when the role does not match @Roles()', async () => {
    await expect(guard.canActivate(contextFor('__Host-sid=good', false, ['ADMIN']).ctx)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(guard.canActivate(contextFor('__Host-sid=admin', false, ['ADMIN']).ctx)).resolves.toBe(true);
  });

  it('lets SUPER_ADMIN through every role check', async () => {
    await expect(guard.canActivate(contextFor('__Host-sid=super', false, ['ADMIN']).ctx)).resolves.toBe(true);
  });
});
