import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  AttemptsService,
  checkSchema,
  finishSchema,
  type AttemptResult,
  type AttemptView,
  type Check,
  type Checked,
  type Finish,
} from './attempts.service.js';

/** Common attempt endpoints for every mode. Modes start their own attempts (Practice, Exam, ...). */
@Controller('attempts')
export class AttemptsController {
  constructor(private readonly attempts: AttemptsService) {}

  @Get(':id')
  view(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AttemptView> {
    return this.attempts.view(user.id, id);
  }

  @Get(':id/result')
  result(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AttemptResult> {
    return this.attempts.getResult(user.id, id);
  }

  @Post(':id/check')
  check(
    @CurrentAuth() { user }: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: checkSchema }) body: Check,
  ): Promise<Checked> {
    return this.attempts.check(user.id, id, body);
  }

  @Post(':id/finish')
  finish(
    @CurrentAuth() { user }: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: finishSchema }) body: Finish,
  ): Promise<AttemptResult> {
    return this.attempts.finish(user.id, id, body);
  }
}
