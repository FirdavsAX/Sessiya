import type { CollectionPurpose, CollectionStatus } from "../../generated/prisma/client.js";
import { isAdmin, type Actor, type SubjectScope } from "./academic-scope.js";
import { allow, forbid, notFound, type Decision } from "./decision.js";

/**
 * Collection permissions (D130, D131), kept apart from Assessment ones.
 * - Admins: every collection; changes need a subject that is not archived.
 * - Teachers: create in a live subject where they write questions
 *   (teacher_subjects) or run assessments (assessment_grants), and see and
 *   change only the collections they made there. Losing both grants takes
 *   the right away at once.
 * - Everyone else (students, agents): nothing.
 */

export interface CollectionRef {
  createdById: string;
  status?: CollectionStatus;
  purposes?: CollectionPurpose[];
}

const notAssigned = forbid("SUBJECT_NOT_ASSIGNED", "This subject is not assigned to you");
const archived = forbid("SUBJECT_ARCHIVED", "The subject is archived");
const missing = notFound("Collection not found");

/** A teacher's own right in the subject, whatever the collection. */
function teacherInSubject(actor: Actor, scope: SubjectScope): Decision {
  if (actor.role !== "TEACHER") return forbid("ROLE_NOT_ALLOWED", "Collections are for teachers and admins");
  // A teacher cannot use an archived subject at all, the same as in Savolchi (D126)
  if (scope.archived || !(scope.writesQuestions || scope.runsAssessments)) return notAssigned;
  return allow;
}

export function canCreateCollection(actor: Actor, scope: SubjectScope | null): Decision {
  if (!scope) return notFound("Subject not found");
  if (isAdmin(actor)) return scope.archived ? archived : allow;
  return teacherInSubject(actor, scope);
}

/** `scope` is the collection's subject; null when that subject is gone. */
export function canReadCollection(actor: Actor, scope: SubjectScope | null, c: CollectionRef): Decision {
  if (!scope) return missing;
  if (isAdmin(actor)) return allow;
  if (c.createdById !== actor.id) return missing;
  return teacherInSubject(actor, scope);
}

/** Edit, publish, archive, restore, delete, and the question list. */
export function canChangeCollection(actor: Actor, scope: SubjectScope | null, c: CollectionRef): Decision {
  if (!scope) return missing;
  if (isAdmin(actor)) return scope.archived ? archived : allow;
  if (c.createdById !== actor.id) return missing;
  return teacherInSubject(actor, scope);
}
