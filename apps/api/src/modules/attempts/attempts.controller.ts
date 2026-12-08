import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { RateLimit, perMinute } from '../auth/rate-limit.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  AttemptsService,
  finishSchema,
  type AttemptQuestionView,
  type AttemptResult,
  type AttemptView,
  type Finish,
} from './attempts.service.js';

/** Common attempt endpoints for every mode. Modes start their own attempts (Practice, Exam, ...). Answers are checked in the browser (D96) or at finish; there is no per-answer endpoint. */
@Controller('attempts')
export class AttemptsController {
  constructor(private readonly attempts: AttemptsService) {}

  @Get(':id')
  // An Endless view carries the whole subject (D99, D112)
  @RateLimit(perMinute('user', 60))
  view(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AttemptView> {
    return this.attempts.view(user.id, id);
  }

  @Get(':id/result')
  result(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AttemptResult> {
    return this.attempts.getResult(user.id, id);
  }

  /** Endless: the next batch of questions (D116). */
  @Post(':id/endless/next')
  @HttpCode(200)
  @RateLimit(perMinute('user', 30))
  endlessNext(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<{ questions: AttemptQuestionView[]; total: number }> {
    return this.attempts.endlessNext(user.id, id);
  }

  @Post(':id/finish')
  @RateLimit(perMinute('user', 30))
  finish(
    @CurrentAuth() { user }: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: finishSchema }) body: Finish,
  ): Promise<AttemptResult> {
    return this.attempts.finish(user.id, id, body);
  }
}
