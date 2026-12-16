import { Module } from "@nestjs/common";
import { AssessmentAttemptsController } from "./assessment-attempts.controller.js";
import { AssessmentAttemptsService } from "./assessment-attempts.service.js";

@Module({
  controllers: [AssessmentAttemptsController],
  providers: [AssessmentAttemptsService],
  exports: [AssessmentAttemptsService],
})
export class AssessmentAttemptsModule {}
