import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { PracticeService, startPracticeSchema, type PracticeHistoryItem, type StartPractice } from './practice.service.js';

/** Practice → "Yangi mashq" (D40, D70). */
@Controller('subjects/:subjectId/practice')
export class PracticeController {
  constructor(private readonly practice: PracticeService) {}

  @Post()
  start(
    @CurrentAuth() { user }: AuthContext,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @Body({ schema: startPracticeSchema }) body: StartPractice,
  ): Promise<{ id: string }> {
    return this.practice.start(user.id, subjectId, body);
  }

  @Get()
  history(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<PracticeHistoryItem[]> {
    return this.practice.history(user.id, subjectId);
  }
}
