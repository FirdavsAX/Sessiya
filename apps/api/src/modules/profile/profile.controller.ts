import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Put } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentAuth } from '../auth/auth.guard.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  ProfileService,
  updateNameSchema,
  updateProfileSchema,
  type Option,
  type ProfileView,
  type UpdateProfile,
} from './profile.service.js';

@Controller()
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get('universities')
  universities(): Promise<Option[]> {
    return this.profiles.listUniversities();
  }

  @Get('universities/:id/faculties')
  faculties(@Param('id', ParseUUIDPipe) id: string): Promise<Option[]> {
    return this.profiles.listFaculties(id);
  }

  @Get('universities/:id/programs')
  universityPrograms(@Param('id', ParseUUIDPipe) id: string): Promise<Option[]> {
    return this.profiles.listUniversityPrograms(id);
  }

  @Get('faculties/:id/programs')
  programs(@Param('id', ParseUUIDPipe) id: string): Promise<Option[]> {
    return this.profiles.listPrograms(id);
  }

  @Get('me/profile')
  profile(@CurrentAuth() { user }: AuthContext): Promise<ProfileView | null> {
    return this.profiles.get(user.id);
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
