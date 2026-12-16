import { Module } from "@nestjs/common";
import { AssessmentGrantsAdminController } from "./assessment-grants.controller.js";
import { AssessmentGrantsService } from "./assessment-grants.service.js";

/**
 * Collection and Assessment permissions (D131). The checks themselves are
 * plain functions (collection-policy, assessment-policy) over the subject
 * scope; this module only serves the admin's Assessment grants.
 */
@Module({
  controllers: [AssessmentGrantsAdminController],
  providers: [AssessmentGrantsService],
  exports: [AssessmentGrantsService],
})
export class PermissionsModule {}
