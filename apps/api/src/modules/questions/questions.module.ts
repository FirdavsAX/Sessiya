import { Module } from "@nestjs/common";
import { DesktopModule } from "../desktop/desktop.module.js";
import { QuestionImportService } from "./question-import.service.js";
import { QuestionsAdminController } from "./questions-admin.controller.js";
import { QuestionsAdminService } from "./questions-admin.service.js";
import { SubmissionsService } from "./submissions.service.js";
import {
  SavolchiAdminController,
  SubmissionsAdminController,
  TeacherController,
  TeacherSubjectsAdminController,
} from "./teacher.controller.js";
import { TeacherSubjectsService } from "./teacher-subjects.service.js";

@Module({
  imports: [DesktopModule],
  controllers: [
    QuestionsAdminController,
    TeacherController,
    TeacherSubjectsAdminController,
    SubmissionsAdminController,
    SavolchiAdminController,
  ],
  providers: [
    QuestionImportService,
    QuestionsAdminService,
    TeacherSubjectsService,
    SubmissionsService,
  ],
  exports: [TeacherSubjectsService],
})
export class QuestionsModule {}
