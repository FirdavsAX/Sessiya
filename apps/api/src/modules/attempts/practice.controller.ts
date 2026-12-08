import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { RateLimit, perMinute } from '../auth/rate-limit.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { PracticeService, startPracticeSchema, type PracticeSummaryView, type StartPractice } from './practice.service.js';

/** Practice → "Yangi mashq" (D40, D70). */
@Controller('subjects/:subjectId/practice')
export class PracticeController {
  constructor(private readonly practice: PracticeService) {}

  @Post()
  // Starting writes an attempt with its questions (D112)
  @RateLimit(perMinute('user', 20))
  start(
    @CurrentAuth() { user }: AuthContext,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @Body({ schema: startPracticeSchema }) body: StartPractice,
  ): Promise<{ id: string }> {
    return this.practice.start(user.id, subjectId, body);
  }

  @Get()
  summary(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<PracticeSummaryView> {
    return this.practice.summary(user.id, subjectId);
  }
}
