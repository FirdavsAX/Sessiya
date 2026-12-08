import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { RateLimit, perMinute } from '../auth/rate-limit.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  DuelService,
  answerSchema,
  createDuelSchema,
  exitSchema,
  type CreateDuel,
  type DuelAnswerInput,
  type DuelExit,
  type DuelHistoryItem,
  type DuelInvitation,
  type DuelView,
} from './duel.service.js';

/**
 * Duel actions (#63, docs/10). Every action answers with the caller's full
 * state; the opponent gets the change over Socket.IO (DuelGateway).
 */
@Controller('duels')
export class DuelController {
  constructor(private readonly duels: DuelService) {}

  @Post()
  @RateLimit(perMinute('user', 10))
  create(@CurrentAuth() { user }: AuthContext, @Body({ schema: createDuelSchema }) body: CreateDuel) {
    return this.duels.create(user.id, body.subjectId);
  }

  @Get()
  history(@CurrentAuth() { user }: AuthContext): Promise<DuelHistoryItem[]> {
    return this.duels.history(user.id);
  }

  /** Subjects the student may open a Duel on: owned and of their university. */
  @Get('subjects')
  subjects(@CurrentAuth() { user }: AuthContext): Promise<{ id: string; name: string }[]> {
    return this.duels.subjects(user.id);
  }

  @Get('invite/:code')
  invitation(@Param('code') code: string): Promise<DuelInvitation> {
    return this.duels.invitation(code);
  }

  @Post('invite/:code/join')
  @HttpCode(200)
  join(@CurrentAuth() { user }: AuthContext, @Param('code') code: string): Promise<DuelView> {
    return this.duels.join(user.id, code);
  }

  @Get(':id')
  view(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<DuelView> {
    return this.duels.view(user.id, id);
  }

  @Post(':id/ready')
  @HttpCode(200)
  ready(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<DuelView> {
    return this.duels.ready(user.id, id);
  }

  @Post(':id/answer')
  @HttpCode(200)
  answer(
    @CurrentAuth() { user }: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: answerSchema }) body: DuelAnswerInput,
  ): Promise<DuelView> {
    return this.duels.answer(user.id, id, body);
  }

  /** Creator only, before the match starts (D94). */
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentAuth() { user }: AuthContext, @Param('id', ParseUUIDPipe) id: string): Promise<DuelView> {
    return this.duels.cancelByCreator(user.id, id);
  }

  /** Only after the confirmation dialog: `{ "confirm": true }`. Technical defeat. */
  @Post(':id/exit')
  @HttpCode(200)
  exit(
    @CurrentAuth() { user }: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: exitSchema }) _body: DuelExit,
  ): Promise<DuelView> {
    return this.duels.exit(user.id, id);
  }
}
