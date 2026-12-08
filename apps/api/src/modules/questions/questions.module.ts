import { Module } from "@nestjs/common";
import { DesktopModule } from "../desktop/desktop.module.js";
import { QuestionImportService } from "./question-import.service.js";
import { AgentSubjectsService } from "./agent-subjects.service.js";
import {
  AgentQuestionsController,
  AgentSubjectsAdminController,
  QuestionsAdminController,
} from "./questions-admin.controller.js";
import { QuestionsAdminService } from "./questions-admin.service.js";
import { SubmissionsService } from "./submissions.service.js";
import {
  SubmissionsAdminController,
  TeacherController,
  TeacherSubjectsAdminController,
} from "./teacher.controller.js";
import { TeacherSubjectsService } from "./teacher-subjects.service.js";

@Module({
  imports: [DesktopModule],
  controllers: [
    QuestionsAdminController,
    AgentQuestionsController,
    AgentSubjectsAdminController,
    TeacherController,
    TeacherSubjectsAdminController,
    SubmissionsAdminController,
  ],
  providers: [
    QuestionImportService,
    QuestionsAdminService,
    AgentSubjectsService,
    TeacherSubjectsService,
    SubmissionsService,
  ],
})
export class QuestionsModule {}
