import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AppException } from './app-exception.js';
import { IS_PUBLIC, type AuthContext } from './auth.decorators.js';
import type { UserRole } from '../generated/prisma/enums.js';

interface AccessTokenPayload {
  sub: string;
  sid: string;
  role: UserRole;
}

/**
 * Global guard: every route needs a valid Bearer access token unless it is
 * marked @Public(). Access tokens are short-lived (15 min by default), so a
 * revoked session stops working when its token expires.
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthContext }>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppException('UNAUTHENTICATED', 'Missing access token', HttpStatus.UNAUTHORIZED);
    }
    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(header.slice(7));
      req.user = { userId: payload.sub, sessionId: payload.sid, role: payload.role };
      return true;
    } catch {
      throw new AppException('ACCESS_TOKEN_INVALID', 'Access token is invalid or expired', HttpStatus.UNAUTHORIZED);
    }
  }
}
