import { Module } from '@nestjs/common';
import { AccessAdminController } from './access-admin.controller.js';
import { AccessAdminService } from './access-admin.service.js';
import { AccessService } from './access.service.js';

@Module({
  controllers: [AccessAdminController],
  providers: [AccessService, AccessAdminService],
  exports: [AccessService],
})
export class AccessModule {}
