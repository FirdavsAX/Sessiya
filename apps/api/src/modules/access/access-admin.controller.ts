import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { Purchase } from '../../generated/prisma/client.js';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  AccessAdminService,
  grantSchema,
  refundSchema,
  revokeSchema,
  type Grant,
  type Refund,
  type Revoke,
} from './access-admin.service.js';

/** Admin opens, closes and refunds subjects for a user (docs/06). SUPER_ADMIN passes too. */
@Controller('admin')
@Roles('ADMIN')
export class AccessAdminController {
  constructor(private readonly access: AccessAdminService) {}

  @Post('users/:userId/access')
  grant(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body({ schema: grantSchema }) body: Grant,
  ): Promise<Purchase> {
    return this.access.grant(auth.user.id, userId, body);
  }

  /** POST, not DELETE: it carries a comment and closes, it does not remove. */
  @Post('users/:userId/access/:subjectId/revoke')
  @HttpCode(204)
  revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @Body({ schema: revokeSchema }) body: Revoke,
  ): Promise<void> {
    return this.access.revoke(auth.user.id, userId, subjectId, body);
  }

  @Post('purchases/:id/refund')
  refund(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: refundSchema }) body: Refund,
  ): Promise<Purchase> {
    return this.access.refund(auth.user.id, id, body);
  }
}
