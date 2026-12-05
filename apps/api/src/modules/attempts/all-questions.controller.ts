import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  AllQuestionsService,
  saveProgressSchema,
  startAllQuestionsSchema,
  type AllQuestionsTopic,
  type SaveProgress,
  type StartAllQuestions,
} from './all-questions.service.js';

/** All Questions (D39) */
@Controller('subjects/:subjectId/all-questions')
export class AllQuestionsController {
  constructor(private readonly service: AllQuestionsService) {}

  @Get()
  topics(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<AllQuestionsTopic[]> {
    return this.service.topics(user.id, subjectId);
  }

  @Post()
  start(
    @CurrentAuth() { user }: AuthContext,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @Body({ schema: startAllQuestionsSchema }) body: StartAllQuestions,
  ): Promise<{ id: string }> {
    return this.service.start(user.id, subjectId, body);
  }

  @Put('progress')
  @HttpCode(204)
  async saveProgress(
    @CurrentAuth() { user }: AuthContext,
    @Param('subjectId', ParseUUIDPipe) subjectId: string,
    @Body({ schema: saveProgressSchema }) body: SaveProgress,
  ): Promise<void> {
    await this.service.saveProgress(user.id, subjectId, body);
  }
}
