import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { devLoginEnabled, loadEnv } from '../../config/env.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { DevAuthController } from './dev-auth.controller.js';
import { SessionsService } from './sessions.service.js';

@Module({
  controllers: devLoginEnabled(loadEnv()) ? [AuthController, DevAuthController] : [AuthController],
  providers: [AuthService, SessionsService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [SessionsService],
})
export class AuthModule {}
