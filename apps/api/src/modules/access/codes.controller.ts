import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  CodesService,
  createCodesSchema,
  listCodesSchema,
  redeemSchema,
  type AdminCode,
  type CreateCodes,
  type ListCodes,
  type Redeem,
  type Redeemed,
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

/** A signed-in student enters a code. */
@Controller('me/activation-codes')
export class CodesController {
  constructor(private readonly codes: CodesService) {}

  @Post()
  redeem(@CurrentAuth() auth: AuthContext, @Body({ schema: redeemSchema }) body: Redeem): Promise<Redeemed> {
    return this.codes.redeem(auth.user.id, body);
  }
}
