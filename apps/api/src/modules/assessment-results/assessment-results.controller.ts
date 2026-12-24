import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  AssessmentResultsService,
  resultSettingsSchema,
  type AssessmentReport,
  type MyResult,
  type ParticipantResult,
  type ResultSettings,
} from './assessment-results.service.js';
import { rankingQuerySchema, type RankingQuery, type RankingView } from './ranking.js';

/**
 * A participant's own assessment results (D135). Any signed-in user; only
 * their own rows exist here. The score and the answer key follow the
 * assessment's visibility settings.
 */
@Controller('assessment-results')
export class MyAssessmentResultsController {
  constructor(private readonly results: AssessmentResultsService) {}

  @Get()
  mine(@CurrentAuth() { user }: AuthContext): Promise<MyResult[]> {
    return this.results.mine(user.id);
  }

  @Get(':assessmentId')
  get(@CurrentAuth() { user }: AuthContext, @Param('assessmentId', ParseUUIDPipe) assessmentId: string): Promise<MyResult> {
    return this.results.myResult(user.id, assessmentId);
  }

  @Get(':assessmentId/ranking')
  ranking(
    @CurrentAuth() { user }: AuthContext,
    @Param('assessmentId', ParseUUIDPipe) assessmentId: string,
    @Query({ schema: rankingQuerySchema }) query: RankingQuery,
  ): Promise<RankingView> {
    return this.results.ranking(user.id, assessmentId, query);
  }
}

/**
 * Results of an assessment for its organisers (D131, D135): the owner
 * Authorized Teacher and admins; others' assessments are 404.
 */
@Controller('assessments')
@Roles('TEACHER', 'ADMIN')
export class AssessmentReportController {
  constructor(private readonly results: AssessmentResultsService) {}

  @Get(':id/report')
  report(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<AssessmentReport> {
    return this.results.report(user, id);
  }

  @Get(':id/results/:userId')
  participant(
    @CurrentAuth() { user }: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<ParticipantResult> {
    return this.results.participantResult(user, id, userId);
  }

  @Patch(':id/result-settings')
  settings(
    @CurrentAuth() { user }: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: resultSettingsSchema }) body: ResultSettings,
  ) {
    return this.results.updateSettings(user, id, body);
  }
}
