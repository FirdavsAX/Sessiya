import { Injectable, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction } from "../access/admin-journal.js";
import { withCode } from "../questions/coded-error.js";
import { subjectLabel, subjectLabelSelect } from "../questions/subject-label.js";

/** A subject in which a teacher may run Assessments (D131). */
export interface AssessmentGrantRow {
  subject: { id: string; name: string };
  label: string;
  isSchool: boolean;
  /** Archived subjects stay listed for the admin; the teacher cannot use them */
  archived: boolean;
  assignedAt: Date;
}

/**
 * Authorized Teacher grants (D131): which subjects a teacher may run
 * Assessments in. Apart from teacher_subjects (Question Creator, D126), so an
 * admin gives either, both or neither. Every change is an admin action in
 * the journal; removing takes the right away at once.
 */
@Injectable()
export class AssessmentGrantsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(teacherId: string): Promise<AssessmentGrantRow[]> {
    const rows = await this.prisma.assessmentGrant.findMany({
      where: { teacherId, subject: { deletedAt: null } },
      select: { createdAt: true, subject: { select: { ...subjectLabelSelect, archivedAt: true } } },
      orderBy: { subject: { name: "asc" } },
    });
    return rows.map(({ createdAt, subject: { programTerm, archivedAt, ...s } }) => ({
      subject: s,
      ...subjectLabel({ programTerm }),
      archived: archivedAt !== null,
      assignedAt: createdAt,
    }));
  }

  async assign(adminId: string, teacherId: string, subjectId: string): Promise<AssessmentGrantRow[]> {
    await this.prisma.$transaction(async (tx) => {
      const [teacher, subject] = await Promise.all([
        tx.user.findUnique({ where: { id: teacherId }, select: { role: true } }),
        tx.subject.findUnique({ where: { id: subjectId }, select: { archivedAt: true, deletedAt: true } }),
      ]);
      if (!teacher || !subject || subject.deletedAt) throw new NotFoundException();
      if (teacher.role !== "TEACHER") {
        throw withCode(UnprocessableEntityException, "The user is not a teacher", "NOT_A_TEACHER");
      }
      if (subject.archivedAt) {
        throw withCode(UnprocessableEntityException, "The subject is archived", "SUBJECT_NOT_LIVE");
      }
      const { count } = await tx.assessmentGrant.createMany({
        data: [{ teacherId, subjectId, assignedById: adminId }],
        skipDuplicates: true,
      });
      if (count) {
        await logAdminAction(tx, {
          adminId,
          action: "ASSIGN_ASSESSMENT_SUBJECT",
          targetType: "users",
          targetId: teacherId,
          targetUserId: teacherId,
          details: { subjectId },
        });
      }
    });
    return this.list(teacherId);
  }

  async unassign(adminId: string, teacherId: string, subjectId: string): Promise<AssessmentGrantRow[]> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.assessmentGrant.deleteMany({ where: { teacherId, subjectId } });
      if (count) {
        await logAdminAction(tx, {
          adminId,
          action: "UNASSIGN_ASSESSMENT_SUBJECT",
          targetType: "users",
          targetId: teacherId,
          targetUserId: teacherId,
          details: { subjectId },
        });
      }
    });
    return this.list(teacherId);
  }
}
