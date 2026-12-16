import type { Prisma, UserRole } from "../../generated/prisma/client.js";

/** The caller of a permission check: the signed-in user's id and role. */
export interface Actor {
  id: string;
  role: UserRole;
}

/** ADMIN and SUPER_ADMIN manage everything within the admin scope (D20). */
export const isAdmin = (actor: Actor): boolean => actor.role === "ADMIN" || actor.role === "SUPER_ADMIN";

/**
 * What one user may do in one subject (D131). A user has one role, but a
 * teacher may hold several grants per subject at once:
 * - `writesQuestions`: an admin assigned the subject in teacher_subjects
 *   (Question Creator, D126). Gives Collections, never Assessments.
 * - `runsAssessments`: an admin assigned the subject in assessment_grants
 *   (Authorized Teacher). Gives Collections and own Assessments.
 * Grants count only while the user is a TEACHER; admins need none.
 */
export interface SubjectScope {
  subjectId: string;
  /** Archived subjects take no changes (D109) */
  archived: boolean;
  writesQuestions: boolean;
  runsAssessments: boolean;
}

/** Loads the actor's scope in a subject; null when the subject is unknown or deleted. */
export async function loadSubjectScope(
  db: Prisma.TransactionClient,
  actor: Actor,
  subjectId: string,
): Promise<SubjectScope | null> {
  const teacher = actor.role === "TEACHER";
  const subject = await db.subject.findUnique({
    where: { id: subjectId },
    select: {
      archivedAt: true,
      deletedAt: true,
      ...(teacher && {
        teacherSubjects: { where: { teacherId: actor.id }, select: { teacherId: true } },
        assessmentGrants: { where: { teacherId: actor.id }, select: { teacherId: true } },
      }),
    },
  });
  if (!subject || subject.deletedAt) return null;
  return {
    subjectId,
    archived: subject.archivedAt !== null,
    writesQuestions: (subject.teacherSubjects?.length ?? 0) > 0,
    runsAssessments: (subject.assessmentGrants?.length ?? 0) > 0,
  };
}

/**
 * Prisma filter for subjects in which a teacher holds a grant of the given
 * kinds (both by default). Used for lists, where loading one scope per row
 * would be too slow.
 */
export function grantedSubjects(
  teacherId: string,
  kinds: { questions?: boolean; assessments?: boolean } = { questions: true, assessments: true },
): Prisma.SubjectWhereInput {
  return {
    deletedAt: null,
    OR: [
      ...(kinds.questions ? [{ teacherSubjects: { some: { teacherId } } }] : []),
      ...(kinds.assessments ? [{ assessmentGrants: { some: { teacherId } } }] : []),
    ],
  };
}

/**
 * Academic scope of a participant: their profile is at the university (or
 * school) the subject belongs to.
 */
export async function participantInScope(
  db: Prisma.TransactionClient,
  userId: string,
  subjectId: string,
): Promise<boolean> {
  const count = await db.subject.count({
    where: {
      id: subjectId,
      programTerm: { program: { university: { students: { some: { userId } } } } },
    },
  });
  return count > 0;
}
