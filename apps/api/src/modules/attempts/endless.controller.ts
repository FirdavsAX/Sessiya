import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { RateLimit, perMinute } from '../auth/rate-limit.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { EndlessService, type EndlessOverview } from './endless.service.js';

/** Endless: start or continue, and finished runs (D41, D59). */
@Controller('subjects/:subjectId/endless')
export class EndlessController {
  constructor(private readonly endless: EndlessService) {}

  @Post()
  // Starting writes an attempt with its questions (D112)
  @RateLimit(perMinute('user', 20))
  start(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<{ id: string }> {
    return this.endless.start(user.id, subjectId);
  }

  @Get()
  overview(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<EndlessOverview> {
    return this.endless.overview(user.id, subjectId);
  }
}
