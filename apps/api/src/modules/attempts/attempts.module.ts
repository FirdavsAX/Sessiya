import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { AllQuestionsController } from './all-questions.controller.js';
import { AllQuestionsService } from './all-questions.service.js';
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
  controllers: [AttemptsController, PracticeController, ExamController, EndlessController, AllQuestionsController, ShadowController],
  providers: [AttemptsService, PracticeService, ExamService, EndlessService, AllQuestionsService, ShadowService],
  exports: [AttemptsService],
})
export class AttemptsModule {}
