import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { ShadowService, type ShadowOverview } from './shadow.service.js';

/** Practice → "Qayta ishlash" (D44, D84). */
@Controller('subjects/:subjectId/shadow')
export class ShadowController {
  constructor(private readonly shadow: ShadowService) {}

  @Get()
  overview(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<ShadowOverview> {
    return this.shadow.overview(user.id, subjectId);
  }

  @Post()
  start(@CurrentAuth() { user }: AuthContext, @Param('subjectId', ParseUUIDPipe) subjectId: string): Promise<{ id: string }> {
    return this.shadow.start(user.id, subjectId);
  }
}
