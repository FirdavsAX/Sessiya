import { Module } from "@nestjs/common";
import { QuestionsModule } from "../questions/questions.module.js";
import { AssessmentsController } from "./assessments.controller.js";
import { AssessmentsService } from "./assessments.service.js";

@Module({
  imports: [QuestionsModule],
  controllers: [AssessmentsController],
  providers: [AssessmentsService],
})
export class AssessmentsModule {}
