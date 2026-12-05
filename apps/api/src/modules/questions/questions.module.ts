import { Module } from "@nestjs/common";
import { QuestionImportService } from "./question-import.service.js";
import { QuestionsAdminController } from "./questions-admin.controller.js";
import { QuestionsAdminService } from "./questions-admin.service.js";

@Module({
  controllers: [QuestionsAdminController],
  providers: [QuestionImportService, QuestionsAdminService],
})
export class QuestionsModule {}
