import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import type { AuthContext } from "../auth/sessions.service.js";
import {
  AssessmentsService,
  createAssessmentSchema,
  listAssessmentsSchema,
  updateAssessmentSchema,
  type AssessmentPage,
  type AssessmentView,
  type AssessmentWithIdentityCode,
  type CreateAssessment,
  type ListAssessments,
  type UpdateAssessment,
  type UsableCollection,
} from "./assessments.service.js";

/**
 * Assessment management on the website for admins and teachers (D132).
 * SUPER_ADMIN passes the role check too; who may touch which assessment is
 * decided in the service. Participants join elsewhere.
 */
@Controller("assessments")
@Roles("TEACHER", "ADMIN")
export class AssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  @Get()
  list(@CurrentAuth() { user }: AuthContext, @Query({ schema: listAssessmentsSchema }) query: ListAssessments): Promise<AssessmentPage> {
    return this.assessments.list(user, query);
  }

  @Post()
  create(@CurrentAuth() { user }: AuthContext, @Body({ schema: createAssessmentSchema }) body: CreateAssessment): Promise<AssessmentWithIdentityCode> {
    return this.assessments.create(user, body);
  }

  /** Collections a new assessment can use (declared before :id). */
  @Get("collections")
  collections(@CurrentAuth() { user }: AuthContext): Promise<UsableCollection[]> {
    return this.assessments.usableCollections(user);
  }

  @Get(":id")
  get(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<AssessmentView> {
    return this.assessments.get(user, id);
  }

  @Patch(":id")
  update(
    @CurrentAuth() { user }: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateAssessmentSchema }) body: UpdateAssessment,
  ): Promise<AssessmentView> {
    return this.assessments.update(user, id, body);
  }

  @Delete(":id")
  remove(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<{ id: string }> {
    return this.assessments.remove(user, id);
  }

  @Post(":id/publish")
  @HttpCode(200)
  publish(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<AssessmentView> {
    return this.assessments.publish(user, id);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  cancel(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<AssessmentView> {
    return this.assessments.cancel(user, id);
  }

  @Post(":id/access-code")
  @HttpCode(200)
  renewAccess(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<AssessmentView> {
    return this.assessments.renewAccess(user, id);
  }

  @Post(":id/identity-code")
  @HttpCode(200)
  renewIdentityCode(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<AssessmentWithIdentityCode> {
    return this.assessments.renewIdentityCode(user, id);
  }
}
