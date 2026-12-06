import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import { AgentCodesService } from './agent-codes.service.js';
import {
  AgentFinanceService,
  agentSalesSchema,
  handoverSchema,
  periodSchema,
  reverseHandoverSchema,
  type AgentSalesQuery,
  type HandoverInput,
  type Period,
  type ReverseHandover,
} from './agent-finance.service.js';

/** Admin: every agent's codes, sales, customers and money; cash handovers (D107). SUPER_ADMIN passes too. */
@Controller('admin')
@Roles('ADMIN')
export class AgentFinanceAdminController {
  constructor(
    private readonly finance: AgentFinanceService,
    private readonly agentCodes: AgentCodesService,
  ) {}

  @Get('agents')
  agents() {
    return this.finance.agents();
  }

  @Get('agents/:id')
  agent(@Param('id', ParseUUIDPipe) id: string, @Query({ schema: periodSchema }) period: Period) {
    return this.finance.agent(id, period);
  }

  @Get('agents/:id/codes')
  codes(@Param('id', ParseUUIDPipe) id: string) {
    return this.agentCodes.list(id, { state: 'all' });
  }

  @Get('agents/:id/sales')
  sales(@Param('id', ParseUUIDPipe) id: string, @Query({ schema: agentSalesSchema }) query: AgentSalesQuery) {
    return this.finance.sales(id, query);
  }

  @Get('agents/:id/customers')
  customers(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.customers(id);
  }

  @Get('agents/:id/handovers')
  handovers(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.handovers(id);
  }

  @Post('agents/:id/handovers')
  recordHandover(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: handoverSchema }) body: HandoverInput,
  ) {
    return this.finance.recordHandover(auth.user.id, id, body);
  }

  @Post('agent-handovers/:id/reverse')
  reverseHandover(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: reverseHandoverSchema }) body: ReverseHandover,
  ) {
    return this.finance.reverseHandover(auth.user.id, id, body);
  }
}

/** The agent's own money: only the signed-in agent's id is ever used (D107). Read only. */
@Controller('agent')
@Roles('AGENT')
export class AgentFinanceController {
  constructor(private readonly finance: AgentFinanceService) {}

  @Get('summary')
  summary(@CurrentAuth() auth: AuthContext, @Query({ schema: periodSchema }) period: Period) {
    return this.finance.summary(auth.user.id, period);
  }

  @Get('sales')
  sales(@CurrentAuth() auth: AuthContext, @Query({ schema: agentSalesSchema }) query: AgentSalesQuery) {
    return this.finance.sales(auth.user.id, query);
  }

  @Get('customers')
  customers(@CurrentAuth() auth: AuthContext) {
    return this.finance.customers(auth.user.id);
  }

  @Get('handovers')
  handovers(@CurrentAuth() auth: AuthContext) {
    return this.finance.handovers(auth.user.id);
  }
}
