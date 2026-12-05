import { Module } from '@nestjs/common';
import { UsersAdminController } from './users-admin.controller.js';
import { UsersAdminService } from './users-admin.service.js';

@Module({
  controllers: [UsersAdminController],
  providers: [UsersAdminService],
})
export class UsersModule {}
