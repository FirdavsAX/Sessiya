import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  AgentCodesService,
  agentCodesSchema,
  assignCodesSchema,
  cancelSaleSchema,
  recordSaleSchema,
  unassignCodesSchema,
  type AgentCodesQuery,
  type AssignCodes,
  type CancelSale,
  type RecordSale,
  type UnassignCodes,
} from './agent-codes.service.js';

/** Admin gives codes to agents, takes unsold ones back and cancels a wrong sale (D104). SUPER_ADMIN passes too. */
@Controller('admin')
@Roles('ADMIN')
export class AgentCodesAdminController {
  constructor(private readonly agentCodes: AgentCodesService) {}

  @Get('agents')
  agents() {
    return this.agentCodes.agents();
  }

  @Post('activation-codes/assign')
  @HttpCode(200)
  assign(@CurrentAuth() auth: AuthContext, @Body({ schema: assignCodesSchema }) body: AssignCodes) {
    return this.agentCodes.assign(auth.user.id, body);
  }

  @Post('activation-codes/unassign')
  @HttpCode(200)
  unassign(@CurrentAuth() auth: AuthContext, @Body({ schema: unassignCodesSchema }) body: UnassignCodes) {
    return this.agentCodes.unassign(auth.user.id, body);
  }

  @Post('agent-sales/:id/cancel')
  @HttpCode(200)
  cancelSale(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: cancelSaleSchema }) body: CancelSale,
  ) {
    return this.agentCodes.cancelSale(auth.user.id, id, body);
  }
}

/**
 * The agent's own codes and sales. Everything works on the signed-in agent's
 * id; nothing takes an agent id, a price or a state from the request (D104).
 */
@Controller('agent')
@Roles('AGENT')
export class AgentCodesController {
  constructor(private readonly agentCodes: AgentCodesService) {}

  @Get('codes')
  list(@CurrentAuth() auth: AuthContext, @Query({ schema: agentCodesSchema }) query: AgentCodesQuery) {
    return this.agentCodes.list(auth.user.id, query);
  }

  @Post('codes/:id/sale')
  recordSale(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: recordSaleSchema }) body: RecordSale,
  ) {
    return this.agentCodes.recordSale(auth.user.id, id, body);
  }

  @Post('sales/:id/confirm-cash')
  @HttpCode(200)
  confirmCash(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.agentCodes.confirmCash(auth.user.id, id);
  }
}
