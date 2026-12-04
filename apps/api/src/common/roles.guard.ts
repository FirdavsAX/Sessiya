import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from './app-exception.js';
import { ROLES, type AuthContext } from './auth.decorators.js';
import type { UserRole } from '../generated/prisma/enums.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest<{ user?: AuthContext }>().user;
    if (user && (user.role === 'SUPER_ADMIN' || roles.includes(user.role))) return true;
    throw new AppException('FORBIDDEN', 'You do not have permission for this action', HttpStatus.FORBIDDEN);
  }
}
