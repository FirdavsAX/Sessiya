import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import type { AuthContext } from "../auth/sessions.service.js";
import {
  createSubjectSchema,
  SubjectsAdminService,
  updateSubjectSchema,
  type AdminSubject,
  type AdminSubjectDetail,
  type ArchivedSubject,
  type DeletedSubject,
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

  /** Before "subjects/:id", so "archived" is not read as an id. */
  @Get("subjects/archived")
  archived(): Promise<ArchivedSubject[]> {
    return this.subjects.archived();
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

  @Post("subjects/:id/archive")
  archive(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<AdminSubject> {
    return this.subjects.archive(id, auth.user.id);
  }

  @Post("subjects/:id/restore")
  restore(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<AdminSubject> {
    return this.subjects.restore(id, auth.user.id);
  }

  /** Permanent delete of an archived subject (hybrid: removed, or hidden for good). */
  @Delete("subjects/:id")
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<DeletedSubject> {
    return this.subjects.remove(id, auth.user.id);
  }
}
