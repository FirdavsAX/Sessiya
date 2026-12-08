import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  DesktopAccessService,
  eventsSchema,
  issueSchema,
  type DesktopAccess,
  type DesktopEventPage,
  type EventsQuery,
  type IssueInput,
  type SetupCodeIssued,
} from './desktop-access.service.js';

/** Admin: Savolchi setup codes and activated PCs of one user (D127). */
@Controller('admin/users/:id')
@Roles('ADMIN')
export class DesktopAdminController {
  constructor(private readonly desktop: DesktopAccessService) {}

  /** The plain code appears only in this response. */
  @Post('desktop-code')
  issue(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: issueSchema }) body: IssueInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SetupCodeIssued> {
    res.setHeader('Cache-Control', 'no-store');
    return this.desktop.issue(auth.user, id, body);
  }

  @Delete('desktop-code')
  @HttpCode(204)
  revokeCode(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.desktop.revokeCode(auth.user, id);
  }

  @Get('desktop')
  access(@Param('id', ParseUUIDPipe) id: string): Promise<DesktopAccess> {
    return this.desktop.access(id);
  }

  @Delete('desktop-activations/:activationId')
  @HttpCode(204)
  revokeActivation(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('activationId', ParseUUIDPipe) activationId: string,
  ): Promise<void> {
    return this.desktop.revokeActivation(auth.user, id, activationId);
  }

  @Get('desktop-events')
  events(@Param('id', ParseUUIDPipe) id: string, @Query({ schema: eventsSchema }) query: EventsQuery): Promise<DesktopEventPage> {
    return this.desktop.events(id, query);
  }
}
