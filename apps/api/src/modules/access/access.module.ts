import { Module } from '@nestjs/common';
import { AccessAdminController } from './access-admin.controller.js';
import { AccessAdminService } from './access-admin.service.js';
import { AccessService } from './access.service.js';
import { AgentCodesAdminController, AgentCodesController } from './agent-codes.controller.js';
import { AgentCodesService } from './agent-codes.service.js';
import { AgentFinanceAdminController, AgentFinanceController } from './agent-finance.controller.js';
import { AgentFinanceService } from './agent-finance.service.js';
import { CodeActionsAdminController, CodesAdminController, CodesController } from './codes.controller.js';
import { CodesService } from './codes.service.js';

@Module({
  controllers: [AccessAdminController, CodesAdminController, CodeActionsAdminController, CodesController, AgentCodesAdminController, AgentCodesController, AgentFinanceAdminController, AgentFinanceController],
  providers: [AccessService, AccessAdminService, CodesService, AgentCodesService, AgentFinanceService],
  exports: [AccessService],
})
export class AccessModule {}
