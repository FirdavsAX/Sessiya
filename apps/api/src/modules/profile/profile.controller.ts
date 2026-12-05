import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Put, Query } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  ProfileService,
  updateNameSchema,
  updateProfileSchema,
  type Option,
  type ProgramOption,
  type ProfileView,
  type UpdateProfile,
} from './profile.service.js';
import { PointsService, type PointsView } from './points.service.js';
import { RankingService, rankingQuerySchema, type RankingQuery, type RankingView } from './ranking.service.js';

@Controller()
export class ProfileController {
  constructor(
    private readonly profiles: ProfileService,
    private readonly points: PointsService,
    private readonly ranking: RankingService,
  ) {}

  @Get('universities')
  universities(): Promise<Option[]> {
    return this.profiles.listUniversities();
  }

  @Get('universities/:id/programs')
  programs(@Param('id', ParseUUIDPipe) id: string): Promise<ProgramOption[]> {
    return this.profiles.listPrograms(id);
  }

  @Get('me/profile')
  profile(@CurrentAuth() { user }: AuthContext): Promise<ProfileView | null> {
    return this.profiles.get(user.id);
  }

  @Get('me/points')
  myPoints(@CurrentAuth() { user }: AuthContext): Promise<PointsView> {
    return this.points.forUser(user.id);
  }

  @Get('ranking')
  rank(@CurrentAuth() { user }: AuthContext, @Query({ schema: rankingQuerySchema }) query: RankingQuery): Promise<RankingView> {
    return this.ranking.forUser(user.id, query);
  }

  @Put('me/profile')
  update(
    @CurrentAuth() { user }: AuthContext,
    @Body({ schema: updateProfileSchema }) body: UpdateProfile,
  ): Promise<ProfileView> {
    return this.profiles.upsert(user.id, body);
  }

  @Patch('me')
  @HttpCode(204)
  async rename(
    @CurrentAuth() { user }: AuthContext,
    @Body({ schema: updateNameSchema }) body: z.infer<typeof updateNameSchema>,
  ): Promise<void> {
    await this.profiles.rename(user.id, body.displayName);
  }
}
