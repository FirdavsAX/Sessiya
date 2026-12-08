import { Module } from '@nestjs/common';
import { DesktopController } from './desktop.controller.js';

@Module({ controllers: [DesktopController] })
export class DesktopModule {}
