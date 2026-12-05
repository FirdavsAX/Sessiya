import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { UserRole } from '../../generated/prisma/client.js';
import { IS_PUBLIC } from './public.decorator.js';
import { ROLES } from './roles.decorator.js';
import { SESSION_COOKIE, readCookie } from './session-token.js';
import { SessionsService, type AuthContext } from './sessions.service.js';

type AuthedRequest = Request & { auth?: AuthContext };

/**
 * Global guard: every route needs a valid session unless marked @Public(),
 * and the user's role must match @Roles() when it is set (403 otherwise).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Socket.IO handlers (Duel) are authenticated once per connection with a
    // ws-ticket in DuelGateway; this guard covers HTTP only.
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const auth = token ? await this.sessions.validate(token) : null;
    if (!auth) throw new UnauthorizedException();
    req.auth = auth;

    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles?.length && auth.user.role !== 'SUPER_ADMIN' && !roles.includes(auth.user.role)) {
      throw new ForbiddenException();
    }
    return true;
  }
}

/** The current session and user, set by AuthGuard. */
export const CurrentAuth = createParamDecorator((_: unknown, context: ExecutionContext): AuthContext => {
  const auth = context.switchToHttp().getRequest<AuthedRequest>().auth;
  if (!auth) throw new UnauthorizedException();
  return auth;
});
