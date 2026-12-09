import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Prisma, UserRole } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction } from "../access/admin-journal.js";
import { withCode } from "./coded-error.js";
import { subjectLabel, subjectLabelSelect } from "./subject-label.js";

/** A subject row plus the live bank size and the archive mark (D126). */
export interface TeacherSubjectRow {
  subject: { id: string; name: string };
  label: string;
  isSchool: boolean;
  /** Archived subjects show only in the admin's list; the teacher cannot use them */
  archived: boolean;
  assignedAt: Date;
  /** Published, non-archived questions of the subject now */
  liveQuestionCount: number;
}

/** A row of the admin "Savolchi" section (D128): a teacher, their subjects and desktop state. */
export interface SavolchiTeacherRow {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  status: string;
  university: { id: string; name: string; kind: string } | null;
  subjectCount: number;
  /** Activated computers now */
  activeComputers: number;
  /** A setup code was issued and is neither used, revoked nor expired */
  liveCode: boolean;
}

/** A teacher who writes questions for one subject (D128, the subject page block). */
export interface SubjectTeacherRow {
  teacher: { id: string; displayName: string; telegramUsername: string | null };
  assignedAt: Date;
}

/**
 * Subjects a teacher may write questions for (D126), like an agent's (D108).
 * Assigning and removing are admin actions, written to the journal; removing
 * takes the right away at once.
 */
@Injectable()
export class TeacherSubjectsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `openOnly`: the teacher's own view, without archived subjects. */
  async list(teacherId: string, openOnly = false): Promise<TeacherSubjectRow[]> {
    const rows = await this.prisma.teacherSubject.findMany({
      where: {
        teacherId,
        subject: { deletedAt: null, ...(openOnly && { archivedAt: null }) },
      },
      select: {
        createdAt: true,
        subject: {
          select: {
            ...subjectLabelSelect,
            archivedAt: true,
            _count: {
              select: {
                questions: { where: { status: "PUBLISHED", deletedAt: null } },
              },
            },
          },
        },
      },
      orderBy: { subject: { name: "asc" } },
    });
    return rows.map(
      ({ createdAt, subject: { programTerm, archivedAt, _count, ...s } }) => ({
        subject: s,
        ...subjectLabel({ programTerm }),
        archived: archivedAt !== null,
        assignedAt: createdAt,
        liveQuestionCount: _count.questions,
      }),
    );
  }

  /**
   * The Savolchi app's own list. The super admin has no assignments: they get
   * every live (not archived, not deleted) subject (D127).
   */
  async listOwn(user: { id: string; role: UserRole }): Promise<TeacherSubjectRow[]> {
    if (user.role !== "SUPER_ADMIN") return this.list(user.id, true);
    const subjects = await this.prisma.subject.findMany({
      where: { deletedAt: null, archivedAt: null },
      select: {
        ...subjectLabelSelect,
        createdAt: true,
        _count: {
          select: {
            questions: { where: { status: "PUBLISHED", deletedAt: null } },
          },
        },
      },
      orderBy: { name: "asc" },
    });
    return subjects.map(({ programTerm, createdAt, _count, ...s }) => ({
      subject: s,
      ...subjectLabel({ programTerm }),
      archived: false,
      assignedAt: createdAt,
      liveQuestionCount: _count.questions,
    }));
  }

  /** Every teacher who is not deleted, newest first (D128). */
  async teachers(now = new Date()): Promise<SavolchiTeacherRow[]> {
    const rows = await this.prisma.user.findMany({
      where: { role: "TEACHER", status: { not: "DELETED" } },
      select: {
        id: true,
        displayName: true,
        telegramUsername: true,
        status: true,
        profile: { select: { university: { select: { id: true, name: true, kind: true } } } },
        _count: {
          select: {
            teacherSubjects: { where: { subject: { deletedAt: null, archivedAt: null } } },
            desktopActivations: { where: { revokedAt: null } },
            desktopCodes: { where: { usedAt: null, revokedAt: null, expiresAt: { gt: now } } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(({ profile, _count, ...u }) => ({
      ...u,
      university: profile?.university ?? null,
      subjectCount: _count.teacherSubjects,
      activeComputers: _count.desktopActivations,
      liveCode: _count.desktopCodes > 0,
    }));
  }

  /** Teachers assigned to one subject, by name (D128). */
  async ofSubject(subjectId: string): Promise<SubjectTeacherRow[]> {
    const rows = await this.prisma.teacherSubject.findMany({
      where: { subjectId, teacher: { status: { not: "DELETED" } } },
      select: {
        createdAt: true,
        teacher: { select: { id: true, displayName: true, telegramUsername: true } },
      },
      orderBy: { teacher: { displayName: "asc" } },
    });
    return rows.map(({ createdAt, teacher }) => ({ teacher, assignedAt: createdAt }));
  }

  async assign(
    adminId: string,
    teacherId: string,
    subjectId: string,
  ): Promise<TeacherSubjectRow[]> {
    await this.prisma.$transaction(async (tx) => {
      const [teacher, subject] = await Promise.all([
        tx.user.findUnique({ where: { id: teacherId }, select: { role: true } }),
        tx.subject.findUnique({
          where: { id: subjectId },
          select: { archivedAt: true, deletedAt: true },
        }),
      ]);
      if (!teacher || !subject || subject.deletedAt)
        throw new NotFoundException();
      if (teacher.role !== "TEACHER")
        throw withCode(
          UnprocessableEntityException,
          "The user is not a teacher",
          "NOT_A_TEACHER",
        );
      if (subject.archivedAt)
        throw withCode(
          UnprocessableEntityException,
          "The subject is archived",
          "SUBJECT_NOT_LIVE",
        );
      const { count } = await tx.teacherSubject.createMany({
        data: [{ teacherId, subjectId, assignedById: adminId }],
        skipDuplicates: true,
      });
      if (count)
        await logAdminAction(tx, {
          adminId,
          action: "ASSIGN_TEACHER_SUBJECT",
          targetType: "users",
          targetId: teacherId,
          targetUserId: teacherId,
          details: { subjectId },
        });
    });
    return this.list(teacherId);
  }

  async unassign(
    adminId: string,
    teacherId: string,
    subjectId: string,
  ): Promise<TeacherSubjectRow[]> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.teacherSubject.deleteMany({
        where: { teacherId, subjectId },
      });
      if (count)
        await logAdminAction(tx, {
          adminId,
          action: "UNASSIGN_TEACHER_SUBJECT",
          targetType: "users",
          targetId: teacherId,
          targetUserId: teacherId,
          details: { subjectId },
        });
    });
    return this.list(teacherId);
  }

  /**
   * 404 for an unknown or deleted subject; 403 `SUBJECT_NOT_ASSIGNED` unless an
   * admin assigned this live (not archived) subject to the teacher. The super
   * admin may use every live subject (D127).
   */
  async assertAssigned(
    teacherId: string,
    subjectId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const [subject, user] = await Promise.all([
      db.subject.findUnique({
        where: { id: subjectId },
        select: {
          archivedAt: true,
          deletedAt: true,
          teacherSubjects: { where: { teacherId }, select: { teacherId: true } },
        },
      }),
      db.user.findUnique({ where: { id: teacherId }, select: { role: true } }),
    ]);
    if (!subject || subject.deletedAt) throw new NotFoundException();
    const superAdmin = user?.role === "SUPER_ADMIN";
    if (subject.archivedAt || (!superAdmin && subject.teacherSubjects.length === 0))
      throw withCode(
        ForbiddenException,
        "This subject is not assigned to you",
        "SUBJECT_NOT_ASSIGNED",
      );
  }
}
