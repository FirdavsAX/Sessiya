import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { UserRole } from '../generated/prisma/enums.js';

/** What the access-token guard puts on request.user. */
export interface AuthContext {
  userId: string;
  sessionId: string;
  role: UserRole;
}

export const IS_PUBLIC = 'isPublic';
/** Skip the access-token guard for this route or controller. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = 'roles';
/** Restrict a route to the given roles. SUPER_ADMIN always passes. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<{ user?: AuthContext }>();
  if (!req.user) throw new Error('CurrentUser used on a public route');
  return req.user;
});
