import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { ExamService, type ExamOverview } from './exam.service.js';

/** Exam Simulation: start or continue, and history (D21, D80, D86). */
@Controller('subjects/:subjectId/exam')
export class ExamController {
  constructor(private readonly exam: ExamService) {}

  @Post()
  start(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<{ id: string }> {
    return this.exam.start(user.id, subjectId);
  }

  @Get()
  overview(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<ExamOverview> {
    return this.exam.overview(user.id, subjectId);
  }
}
