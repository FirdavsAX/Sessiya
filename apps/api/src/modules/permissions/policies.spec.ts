import type { Actor, SubjectScope } from "./academic-scope.js";
import {
  canCreateAssessment,
  canManageAssessment,
  canParticipate,
  canUseCollection,
  canViewAssessmentResults,
  canViewResult,
} from "./assessment-policy.js";
import { canChangeCollection, canCreateCollection, canReadCollection } from "./collection-policy.js";
import type { Decision } from "./decision.js";

const admin: Actor = { id: "admin", role: "ADMIN" };
const superAdmin: Actor = { id: "super", role: "SUPER_ADMIN" };
const teacher: Actor = { id: "teacher", role: "TEACHER" };
const otherTeacher: Actor = { id: "other", role: "TEACHER" };
const student: Actor = { id: "student", role: "STUDENT" };
const agent: Actor = { id: "agent", role: "AGENT" };

const scope = (over: Partial<SubjectScope> = {}): SubjectScope => ({
  subjectId: "s1",
  archived: false,
  writesQuestions: false,
  runsAssessments: false,
  ...over,
});
const none = scope();
const creator = scope({ writesQuestions: true });
const authorized = scope({ runsAssessments: true });
const both = scope({ writesQuestions: true, runsAssessments: true });

/** "ok", 404, or the 403 code */
const out = (d: Decision): string | number => (d.ok ? "ok" : d.status === 404 ? 404 : d.code);

describe("collection policy", () => {
  const mine = { createdById: teacher.id };
  const theirs = { createdById: otherTeacher.id };

  it("lets admins manage every collection, but change nothing in an archived subject", () => {
    for (const a of [admin, superAdmin]) {
      expect(out(canCreateCollection(a, none))).toBe("ok");
      expect(out(canReadCollection(a, none, theirs))).toBe("ok");
      expect(out(canChangeCollection(a, none, theirs))).toBe("ok");
      expect(out(canReadCollection(a, scope({ archived: true }), theirs))).toBe("ok");
      expect(out(canChangeCollection(a, scope({ archived: true }), theirs))).toBe("SUBJECT_ARCHIVED");
      expect(out(canCreateCollection(a, scope({ archived: true })))).toBe("SUBJECT_ARCHIVED");
    }
  });

  it("lets a Question Creator and an Authorized Teacher manage their own collections", () => {
    for (const s of [creator, authorized, both]) {
      expect(out(canCreateCollection(teacher, s))).toBe("ok");
      expect(out(canReadCollection(teacher, s, mine))).toBe("ok");
      expect(out(canChangeCollection(teacher, s, mine))).toBe("ok");
    }
  });

  it("hides another teacher's collection and denies subjects without a grant", () => {
    expect(out(canReadCollection(teacher, both, theirs))).toBe(404);
    expect(out(canChangeCollection(teacher, both, theirs))).toBe(404);
    expect(out(canCreateCollection(teacher, none))).toBe("SUBJECT_NOT_ASSIGNED");
    // The grant was taken away: their own collection is closed at once
    expect(out(canReadCollection(teacher, none, mine))).toBe("SUBJECT_NOT_ASSIGNED");
    expect(out(canChangeCollection(teacher, none, mine))).toBe("SUBJECT_NOT_ASSIGNED");
    expect(out(canChangeCollection(teacher, scope({ archived: true, writesQuestions: true }), mine))).toBe("SUBJECT_NOT_ASSIGNED");
  });

  it("gives students and agents nothing, even their own id on a row", () => {
    for (const a of [student, agent]) {
      expect(out(canCreateCollection(a, both))).toBe("ROLE_NOT_ALLOWED");
      expect(out(canReadCollection(a, both, { createdById: a.id }))).toBe("ROLE_NOT_ALLOWED");
      expect(out(canChangeCollection(a, both, { createdById: a.id }))).toBe("ROLE_NOT_ALLOWED");
    }
  });

  it("answers 404 for a deleted subject", () => {
    expect(out(canCreateCollection(admin, null))).toBe(404);
    expect(out(canReadCollection(admin, null, mine))).toBe(404);
    expect(out(canChangeCollection(teacher, null, mine))).toBe(404);
  });
});

describe("assessment policy", () => {
  const mine = { createdById: teacher.id, status: "DRAFT" };
  const theirs = { createdById: otherTeacher.id, status: "DRAFT" };

  it("lets admins create and manage every assessment", () => {
    for (const a of [admin, superAdmin]) {
      expect(out(canCreateAssessment(a, none))).toBe("ok");
      expect(out(canManageAssessment(a, none, theirs))).toBe("ok");
      expect(out(canViewAssessmentResults(a, none, theirs))).toBe("ok");
      expect(out(canCreateAssessment(a, scope({ archived: true })))).toBe("SUBJECT_ARCHIVED");
    }
  });

  it("lets an Authorized Teacher create assessments and manage only their own", () => {
    for (const s of [authorized, both]) {
      expect(out(canCreateAssessment(teacher, s))).toBe("ok");
      expect(out(canManageAssessment(teacher, s, mine))).toBe("ok");
      expect(out(canViewAssessmentResults(teacher, s, mine))).toBe("ok");
      expect(out(canManageAssessment(teacher, s, theirs))).toBe(404);
      expect(out(canViewAssessmentResults(teacher, s, theirs))).toBe(404);
    }
    expect(out(canCreateAssessment(teacher, scope({ runsAssessments: true, archived: true })))).toBe("ASSESSMENT_NOT_AUTHORIZED");
  });

  it("gives a Question Creator no assessment right", () => {
    expect(out(canCreateAssessment(teacher, creator))).toBe("ASSESSMENT_NOT_AUTHORIZED");
    expect(out(canManageAssessment(teacher, creator, mine))).toBe("ASSESSMENT_NOT_AUTHORIZED");
    expect(out(canViewAssessmentResults(teacher, creator, mine))).toBe("ASSESSMENT_NOT_AUTHORIZED");
  });

  it("gives students and agents no management right", () => {
    for (const a of [student, agent]) {
      expect(out(canCreateAssessment(a, both))).toBe("ASSESSMENT_NOT_AUTHORIZED");
      expect(out(canManageAssessment(a, both, { createdById: a.id }))).toBe("ASSESSMENT_NOT_AUTHORIZED");
    }
  });

  it("uses only a published assessment collection of the same subject", () => {
    const c = { subjectId: "s1", status: "PUBLISHED" as const, purposes: ["ASSESSMENT" as const] };
    expect(out(canUseCollection(teacher, authorized, "s1", c))).toBe("ok");
    expect(out(canUseCollection(admin, none, "s1", c))).toBe("ok");
    expect(out(canUseCollection(teacher, authorized, "s2", c))).toBe("COLLECTION_NOT_USABLE");
    expect(out(canUseCollection(teacher, authorized, "s1", { ...c, status: "DRAFT" }))).toBe("COLLECTION_NOT_USABLE");
    expect(out(canUseCollection(teacher, authorized, "s1", { ...c, purposes: ["PREPARATION"] }))).toBe("COLLECTION_NOT_USABLE");
    expect(out(canUseCollection(teacher, creator, "s1", c))).toBe("ASSESSMENT_NOT_AUTHORIZED");
  });

  it("lets anyone in scope take part in a published or running assessment", () => {
    for (const a of [student, teacher, agent]) {
      expect(out(canParticipate(a, none, { createdById: "x", status: "PUBLISHED" }))).toBe("ok");
      expect(out(canParticipate(a, none, { createdById: "x", status: "IN_PROGRESS" }, { inScope: true }))).toBe("ok");
    }
    for (const status of ["DRAFT", "COMPLETED", "CANCELLED", "ARCHIVED"]) {
      expect(out(canParticipate(student, none, { createdById: "x", status }))).toBe(404);
    }
    expect(out(canParticipate(student, none, { createdById: "x", status: "PUBLISHED" }, { inScope: false }))).toBe(404);
    expect(out(canParticipate(student, scope({ archived: true }), { createdById: "x", status: "PUBLISHED" }))).toBe("SUBJECT_ARCHIVED");
    expect(out(canParticipate(student, null, { createdById: "x", status: "PUBLISHED" }))).toBe(404);
  });

  it("shows a result to its participant, the owner and admins only", () => {
    const a = { createdById: teacher.id, status: "COMPLETED" };
    const result = { userId: student.id };
    expect(out(canViewResult(student, none, a, result))).toBe("ok");
    expect(out(canViewResult(teacher, authorized, a, result))).toBe("ok");
    expect(out(canViewResult(admin, none, a, result))).toBe("ok");
    expect(out(canViewResult({ id: "s2", role: "STUDENT" }, none, a, result))).toBe(404);
    expect(out(canViewResult(otherTeacher, authorized, a, result))).toBe(404);
    // A Question Creator does not see results of an assessment they did not run
    expect(out(canViewResult(teacher, creator, a, result))).toBe(404);
    // Students cannot list everyone's results
    expect(out(canViewAssessmentResults(student, none, a))).toBe(404);
  });
});
