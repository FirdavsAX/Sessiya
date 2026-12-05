import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { CatalogService, type SubjectCard, type SubjectView } from './catalog.service.js';

/** Student side of subjects (M6): catalog, "my subjects" and the subject page. */
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('subjects')
  list(@CurrentAuth() { user }: AuthContext): Promise<SubjectCard[]> {
    return this.catalog.catalog(user.id);
  }

  @Get('me/subjects')
  mine(@CurrentAuth() { user }: AuthContext): Promise<SubjectCard[]> {
    return this.catalog.mine(user.id);
  }

  @Get('subjects/:id')
  subject(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<SubjectView> {
    return this.catalog.subject(user.id, id);
  }
}
