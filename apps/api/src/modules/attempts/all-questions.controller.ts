import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { AllQuestionsService, saveProgressSchema, type AllQuestionsOverview, type SaveProgress } from './all-questions.service.js';

/** All Questions (D39, D90): the whole subject, no topics */
@Controller('subjects/:subjectId/all-questions')
export class AllQuestionsController {
  constructor(private readonly service: AllQuestionsService) {}

  @Get()
  overview(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<AllQuestionsOverview> {
    return this.service.overview(user.id, subjectId);
  }

  @Post()
  start(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<{ id: string }> {
    return this.service.start(user.id, subjectId);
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
