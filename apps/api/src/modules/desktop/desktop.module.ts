import { Module } from '@nestjs/common';
import { DesktopAccessService } from './desktop-access.service.js';
import { DesktopActivationGuard } from './desktop-activation.guard.js';
import { DesktopAdminController } from './desktop-admin.controller.js';
import { DesktopAuthController } from './desktop-auth.controller.js';
import { DesktopController } from './desktop.controller.js';

@Module({
  controllers: [DesktopController, DesktopAuthController, DesktopAdminController],
  providers: [DesktopAccessService, DesktopActivationGuard],
  exports: [DesktopAccessService, DesktopActivationGuard],
})
export class DesktopModule {}
