import { Controller, Delete, Get, Param, ParseUUIDPipe, Put } from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import type { AuthContext } from "../auth/sessions.service.js";
import { AssessmentGrantsService, type AssessmentGrantRow } from "./assessment-grants.service.js";

/** Admin gives and takes back a teacher's Assessment subjects (D131), like teacher_subjects (D126). */
@Controller("admin/teachers/:teacherId/assessment-subjects")
@Roles("ADMIN")
export class AssessmentGrantsAdminController {
  constructor(private readonly grants: AssessmentGrantsService) {}

  @Get()
  list(@Param("teacherId", ParseUUIDPipe) teacherId: string): Promise<AssessmentGrantRow[]> {
    return this.grants.list(teacherId);
  }

  @Put(":subjectId")
  assign(
    @CurrentAuth() auth: AuthContext,
    @Param("teacherId", ParseUUIDPipe) teacherId: string,
    @Param("subjectId", ParseUUIDPipe) subjectId: string,
  ): Promise<AssessmentGrantRow[]> {
    return this.grants.assign(auth.user.id, teacherId, subjectId);
  }

  @Delete(":subjectId")
  unassign(
    @CurrentAuth() auth: AuthContext,
    @Param("teacherId", ParseUUIDPipe) teacherId: string,
    @Param("subjectId", ParseUUIDPipe) subjectId: string,
  ): Promise<AssessmentGrantRow[]> {
    return this.grants.unassign(auth.user.id, teacherId, subjectId);
  }
}
