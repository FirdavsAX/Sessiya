import { Module } from '@nestjs/common';
import { AcademicAdminController } from './academic-admin.controller.js';
import { AcademicAdminService } from './academic-admin.service.js';

@Module({
  controllers: [AcademicAdminController],
  providers: [AcademicAdminService],
})
export class AcademicModule {}
