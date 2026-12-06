import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AttemptsController } from './attempts.controller.js';
import { AttemptsService } from './attempts.service.js';
import { EndlessController } from './endless.controller.js';
import { EndlessService } from './endless.service.js';
import { ExamController } from './exam.controller.js';
import { ExamService } from './exam.service.js';
import { PracticeController } from './practice.controller.js';
import { PracticeService } from './practice.service.js';
import { ShadowController } from './shadow.controller.js';
import { ShadowService } from './shadow.service.js';

@Module({
  imports: [AccessModule],
  controllers: [AttemptsController, PracticeController, ExamController, EndlessController, ShadowController],
  providers: [AttemptsService, PracticeService, ExamService, EndlessService, ShadowService],
  exports: [AttemptsService],
})
export class AttemptsModule {}
