import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AttemptsController } from './attempts.controller.js';
import { AttemptsService } from './attempts.service.js';
import { ExamController } from './exam.controller.js';
import { ExamService } from './exam.service.js';
import { PracticeController } from './practice.controller.js';
import { PracticeService } from './practice.service.js';

@Module({
  imports: [AccessModule],
  controllers: [AttemptsController, PracticeController, ExamController],
  providers: [AttemptsService, PracticeService, ExamService],
  exports: [AttemptsService],
})
export class AttemptsModule {}
