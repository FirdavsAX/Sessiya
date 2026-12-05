import { Module } from '@nestjs/common';
import { AccessAdminController } from './access-admin.controller.js';
import { AccessAdminService } from './access-admin.service.js';
import { AccessService } from './access.service.js';
import { CodesAdminController, CodesController } from './codes.controller.js';
import { CodesService } from './codes.service.js';

@Module({
  controllers: [AccessAdminController, CodesAdminController, CodesController],
  providers: [AccessService, AccessAdminService, CodesService],
  exports: [AccessService],
})
export class AccessModule {}
