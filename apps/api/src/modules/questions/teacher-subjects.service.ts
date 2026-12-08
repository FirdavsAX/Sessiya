import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction } from "../access/admin-journal.js";
import { withCode } from "./coded-error.js";
import { subjectLabel, subjectLabelSelect } from "./subject-label.js";

/** Same shape as AgentSubjectRow, plus the live bank size and the archive mark (D118). */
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

/**
 * Subjects a teacher may write questions for (D118), like an agent's (D108).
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
   * admin assigned this live (not archived) subject to the teacher.
   */
  async assertAssigned(
    teacherId: string,
    subjectId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const subject = await db.subject.findUnique({
      where: { id: subjectId },
      select: {
        archivedAt: true,
        deletedAt: true,
        teacherSubjects: { where: { teacherId }, select: { teacherId: true } },
      },
    });
    if (!subject || subject.deletedAt) throw new NotFoundException();
    if (subject.archivedAt || subject.teacherSubjects.length === 0)
      throw withCode(
        ForbiddenException,
        "This subject is not assigned to you",
        "SUBJECT_NOT_ASSIGNED",
      );
  }
}
