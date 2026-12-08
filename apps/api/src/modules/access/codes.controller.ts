import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { RateLimit, perMinute } from '../auth/rate-limit.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  CodesService,
  codeExpirySchema,
  createCodesSchema,
  listCodesSchema,
  redeemSchema,
  revokeCodesSchema,
  type AdminCode,
  type CodeExpiry,
  type CreateCodes,
  type ListCodes,
  type Redeem,
  type Redeemed,
  type RevokeCodes,
} from './codes.service.js';

/** Admin makes and lists activation codes of a subject. SUPER_ADMIN passes too. */
@Controller('admin/subjects/:subjectId/codes')
@Roles('ADMIN')
export class CodesAdminController {
  constructor(private readonly codes: CodesService) {}

  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @Body({ schema: createCodesSchema }) body: CreateCodes,
  ): Promise<AdminCode[]> {
    return this.codes.create(auth.user.id, subjectId, body);
  }

  @Get()
  list(
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @Query({ schema: listCodesSchema }) query: ListCodes,
  ): Promise<AdminCode[]> {
    return this.codes.list(subjectId, query);
  }
}

/** Admin revokes unused codes and moves their end date. SUPER_ADMIN passes too. */
@Controller('admin/activation-codes')
@Roles('ADMIN')
export class CodeActionsAdminController {
  constructor(private readonly codes: CodesService) {}

  @Post('revoke')
  revoke(@CurrentAuth() auth: AuthContext, @Body({ schema: revokeCodesSchema }) body: RevokeCodes): Promise<{ revoked: number }> {
    return this.codes.revoke(auth.user.id, body);
  }

  @Patch(':id/expiry')
  setExpiry(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: codeExpirySchema }) body: CodeExpiry,
  ): Promise<AdminCode> {
    return this.codes.setExpiry(auth.user.id, id, body);
  }
}

/** A signed-in student enters a code on a subject's page. */
@Controller('me/activation-codes')
export class CodesController {
  constructor(private readonly codes: CodesService) {}

  @Post()
  // Also caps parallel guesses, which the wrong-code counter alone lets through (D112)
  @RateLimit(perMinute('user', 10))
  redeem(@CurrentAuth() auth: AuthContext, @Body({ schema: redeemSchema }) body: Redeem): Promise<Redeemed> {
    return this.codes.redeem(auth.user.id, body);
  }
}
