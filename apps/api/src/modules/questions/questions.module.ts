import { Module } from "@nestjs/common";
import { QuestionImportService } from "./question-import.service.js";
import { AgentSubjectsService } from "./agent-subjects.service.js";
import {
  AgentQuestionsController,
  AgentSubjectsAdminController,
  QuestionsAdminController,
} from "./questions-admin.controller.js";
import { QuestionsAdminService } from "./questions-admin.service.js";

@Module({
  controllers: [
    QuestionsAdminController,
    AgentQuestionsController,
    AgentSubjectsAdminController,
  ],
  providers: [
    QuestionImportService,
    QuestionsAdminService,
    AgentSubjectsService,
  ],
})
export class QuestionsModule {}
