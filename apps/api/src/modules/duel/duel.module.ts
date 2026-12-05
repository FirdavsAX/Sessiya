import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DuelController } from './duel.controller.js';
import { DuelGateway } from './duel.gateway.js';
import { DuelService } from './duel.service.js';
import { DuelTimers } from './duel-timers.js';

@Module({
  imports: [AccessModule, AuthModule],
  controllers: [DuelController],
  providers: [DuelService, DuelTimers, DuelGateway],
})
export class DuelModule {}
