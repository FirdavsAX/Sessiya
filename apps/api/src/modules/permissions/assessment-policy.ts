import type { CollectionPurpose, CollectionStatus } from "../../generated/prisma/client.js";
import { isAdmin, type Actor, type SubjectScope } from "./academic-scope.js";
import { allow, forbid, notFound, type Decision } from "./decision.js";

/**
 * Assessment permissions (D131), kept apart from Collection ones. Pure: the
 * caller loads the subject scope (`loadSubjectScope`) and the rows.
 * - Admins: every assessment; changes need a subject that is not archived.
 * - Authorized Teacher (`runsAssessments`): creates assessments in the
 *   subject and manages and sees results of only their own.
 * - Question Creator (`writesQuestions` only): no assessment right.
 * - Any signed-in user (a teacher too, D128): takes part in a published
 *   assessment of their academic scope and sees their own results.
 */

export interface AssessmentRef {
  createdById: string;
  /** The effective status (e.g. IN_PROGRESS computed from the start time) */
  status?: string;
}

export interface CollectionForAssessment {
  subjectId: string;
  status: CollectionStatus;
  purposes: CollectionPurpose[];
}

const notAuthorized = forbid("ASSESSMENT_NOT_AUTHORIZED", "You are not authorized to run assessments in this subject");
const archived = forbid("SUBJECT_ARCHIVED", "The subject is archived");
const missing = notFound("Assessment not found");

/** Authorized Teacher in a live subject; a Question Creator grant alone is not enough. */
function authorizedTeacher(actor: Actor, scope: SubjectScope): Decision {
  if (actor.role !== "TEACHER" || scope.archived || !scope.runsAssessments) return notAuthorized;
  return allow;
}

export function canCreateAssessment(actor: Actor, scope: SubjectScope | null): Decision {
  if (!scope) return notFound("Subject not found");
  if (isAdmin(actor)) return scope.archived ? archived : allow;
  return authorizedTeacher(actor, scope);
}

/** See, edit, publish, close, cancel or archive an assessment. Others' assessments are 404. */
export function canManageAssessment(actor: Actor, scope: SubjectScope | null, a: AssessmentRef): Decision {
  if (!scope) return missing;
  if (isAdmin(actor)) return allow;
  if (a.createdById !== actor.id) return missing;
  return authorizedTeacher(actor, scope);
}

/**
 * An assessment draws its questions from a published collection of the same
 * subject made for assessment (purpose ASSESSMENT, D130), whoever made it.
 */
export function canUseCollection(
  actor: Actor,
  scope: SubjectScope | null,
  assessmentSubjectId: string,
  c: CollectionForAssessment,
): Decision {
  const create = canCreateAssessment(actor, scope);
  if (!create.ok) return create;
  if (c.subjectId !== assessmentSubjectId) return forbid("COLLECTION_NOT_USABLE", "The collection belongs to another subject");
  if (c.status !== "PUBLISHED" || !c.purposes.includes("ASSESSMENT")) {
    return forbid("COLLECTION_NOT_USABLE", "Only a published collection made for assessment can be used");
  }
  return allow;
}

/** Effective statuses in which participants may start or continue (late joining until the end). */
export const OPEN_FOR_PARTICIPATION: readonly string[] = ["PUBLISHED", "IN_PROGRESS"];

/**
 * Take part: only an assessment open for participation (`status` is the
 * effective one, computed from its times), in a subject that is not archived.
 * Any role may take part (D128). Academic scope is checked when the caller
 * passes `inScope` (`participantInScope`): false denies; assessments open to
 * anyone with the access code leave it out. Drafts are 404.
 */
export function canParticipate(
  _actor: Actor,
  scope: SubjectScope | null,
  a: AssessmentRef,
  { inScope }: { inScope?: boolean } = {},
): Decision {
  if (!scope || inScope === false || !OPEN_FOR_PARTICIPATION.includes(a.status ?? "")) return missing;
  if (scope.archived) return archived;
  return allow;
}

/** All results of an assessment: admins, or the owner while still authorized. */
export function canViewAssessmentResults(actor: Actor, scope: SubjectScope | null, a: AssessmentRef): Decision {
  return canManageAssessment(actor, scope, a);
}

/** One participant's result: the participant, an admin, or the assessment's owner. */
export function canViewResult(
  actor: Actor,
  scope: SubjectScope | null,
  a: AssessmentRef,
  result: { userId: string },
): Decision {
  if (result.userId === actor.id) return allow;
  const d = canViewAssessmentResults(actor, scope, a);
  return d.ok ? allow : notFound("Result not found");
}
