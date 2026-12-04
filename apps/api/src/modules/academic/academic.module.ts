import { Module } from '@nestjs/common';
import { AcademicAdminController } from './academic-admin.controller.js';
import { AcademicAdminService } from './academic-admin.service.js';
import { SubjectsAdminController } from './subjects-admin.controller.js';
import { SubjectsAdminService } from './subjects-admin.service.js';

@Module({
  controllers: [AcademicAdminController, SubjectsAdminController],
  providers: [AcademicAdminService, SubjectsAdminService],
})
export class AcademicModule {}
