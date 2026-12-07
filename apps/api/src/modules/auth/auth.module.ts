import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { devLoginEnabled, loadEnv } from '../../config/env.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { DevAuthController } from './dev-auth.controller.js';
import { RateLimiter } from './rate-limit.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { SessionsService } from './sessions.service.js';
import { TelegramLoginController } from './telegram-login.controller.js';
import { TelegramLoginService } from './telegram-login.service.js';
import { WsTicketsService } from './ws-tickets.service.js';

@Module({
  controllers: devLoginEnabled(loadEnv())
    ? [AuthController, TelegramLoginController, DevAuthController]
    : [AuthController, TelegramLoginController],
  providers: [
    TelegramLoginService,
    SessionsService,
    WsTicketsService,
    { provide: RateLimiter, useValue: new RateLimiter() },
    // Guards run in this order: the session first, then the limits (D112).
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
  exports: [SessionsService, WsTicketsService],
})
export class AuthModule {}
