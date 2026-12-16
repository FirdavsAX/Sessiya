import { Module } from '@nestjs/common';
import { AssessmentAttemptsModule } from '../assessment-attempts/assessment-attempts.module.js';
import { AssessmentReportController, MyAssessmentResultsController } from './assessment-results.controller.js';
import { AssessmentResultsService } from './assessment-results.service.js';

@Module({
  imports: [AssessmentAttemptsModule],
  controllers: [MyAssessmentResultsController, AssessmentReportController],
  providers: [AssessmentResultsService],
})
export class AssessmentResultsModule {}
