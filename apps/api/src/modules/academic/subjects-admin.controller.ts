import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import { Roles } from "../auth/roles.decorator.js";
import {
  createSubjectSchema,
  SubjectsAdminService,
  updateSubjectSchema,
  type AdminSubject,
  type AdminSubjectDetail,
  type CreateSubject,
  type UpdateSubject,
  type SubjectOption,
} from "./subjects-admin.service.js";

/** Admin API for subjects (M3, D64). SUPER_ADMIN passes too. */
@Controller("admin")
@Roles("ADMIN")
export class SubjectsAdminController {
  constructor(private readonly subjects: SubjectsAdminService) {}

  @Get("subjects")
  options(): Promise<SubjectOption[]> {
    return this.subjects.options();
  }

  @Get("terms/:id/subjects")
  list(@Param("id", ParseUUIDPipe) termId: string): Promise<AdminSubject[]> {
    return this.subjects.listSubjects(termId);
  }

  @Post("terms/:id/subjects")
  create(
    @Param("id", ParseUUIDPipe) termId: string,
    @Body({ schema: createSubjectSchema }) body: CreateSubject,
  ): Promise<AdminSubject> {
    return this.subjects.createSubject(termId, body);
  }

  @Get("subjects/:id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<AdminSubjectDetail> {
    return this.subjects.getSubject(id);
  }

  @Patch("subjects/:id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateSubjectSchema }) body: UpdateSubject,
  ): Promise<AdminSubject> {
    return this.subjects.updateSubject(id, body);
  }
}
