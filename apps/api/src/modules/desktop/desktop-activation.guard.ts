import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { clientIp } from '../auth/rate-limit.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { DesktopAccessService } from './desktop-access.service.js';

/** The header the Savolchi app sends on every call once its PC is activated (D127). */
export const ACTIVATION_HEADER = 'x-savolchi-activation';

/** Reads the activation token; never logged. */
export function activationToken(req: Pick<Request, 'headers'>): string | undefined {
  const value = req.headers[ACTIVATION_HEADER];
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

/**
 * Only for /teacher/* (they exist only for the desktop app, D127): the session
 * user must send the token of one of their live activated PCs, otherwise 403
 * `DESKTOP_NOT_ACTIVATED`. Runs after the global AuthGuard. SUPER_ADMIN is not exempt.
 */
@Injectable()
export class DesktopActivationGuard implements CanActivate {
  constructor(private readonly desktop: DesktopAccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    if (!req.auth) return false;
    await this.desktop.verify(req.auth.user.id, activationToken(req), {
      ip: clientIp(req),
      userAgent: req.headers['user-agent'],
    });
    return true;
  }
}
