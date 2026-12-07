import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminAction } from "../access/admin-journal.js";

const subjectSelect = {
  id: true,
  name: true,
  programTerm: {
    select: {
      course: true,
      semester: true,
      program: {
        select: { name: true, university: { select: { name: true, kind: true } } },
      },
    },
  },
} as const;

export interface AgentSubjectRow {
  subject: { id: string; name: string };
  /** "Uni · Program · 1-kurs 2-semestr", or "Maktab · 110-maktab · 8-sinf" for a school subject (D115) */
  label: string;
  /** School subject (D111): free, fixed by agents like any other (D115) */
  isFree: boolean;
  assignedAt: Date;
}

/**
 * Subjects whose questions an agent may fix (D108). Assigning and removing
 * are admin actions, written to the journal; removing takes the right away
 * at once. Not tied to codes or sales.
 */
@Injectable()
export class AgentSubjectsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `openOnly`: the agent's own view, without archived subjects (they cannot be edited). */
  async list(agentId: string, openOnly = false): Promise<AgentSubjectRow[]> {
    const rows = await this.prisma.agentSubject.findMany({
      where: {
        agentId,
        subject: { deletedAt: null, ...(openOnly && { archivedAt: null }) },
      },
      select: { createdAt: true, subject: { select: subjectSelect } },
      orderBy: { subject: { name: "asc" } },
    });
    return rows.map(({ createdAt, subject: { programTerm: t, ...s } }) => ({
      subject: s,
      label:
        t.program.university.kind === "SCHOOL"
          ? `Maktab · ${t.program.university.name} · ${t.program.name}`
          : `${t.program.university.name} · ${t.program.name} · ${t.course}-kurs ${t.semester}-semestr`,
      isFree: t.program.university.kind === "SCHOOL",
      assignedAt: createdAt,
    }));
  }

  async assign(
    adminId: string,
    agentId: string,
    subjectId: string,
  ): Promise<AgentSubjectRow[]> {
    await this.prisma.$transaction(async (tx) => {
      const [agent, subject] = await Promise.all([
        tx.user.findUnique({ where: { id: agentId }, select: { role: true } }),
        tx.subject.findUnique({
          where: { id: subjectId },
          select: { id: true, archivedAt: true, deletedAt: true },
        }),
      ]);
      if (!agent || !subject || subject.deletedAt) throw new NotFoundException();
      if (subject.archivedAt)
        throw new ConflictException("The subject is archived");
      if (agent.role !== "AGENT")
        throw new ConflictException("The user is not an agent");
      const { count } = await tx.agentSubject.createMany({
        data: [{ agentId, subjectId, assignedById: adminId }],
        skipDuplicates: true,
      });
      if (count)
        await logAdminAction(tx, {
          adminId,
          action: "ASSIGN_AGENT_SUBJECT",
          targetType: "users",
          targetId: agentId,
          targetUserId: agentId,
          details: { subjectId },
        });
    });
    return this.list(agentId);
  }

  async unassign(
    adminId: string,
    agentId: string,
    subjectId: string,
  ): Promise<AgentSubjectRow[]> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.agentSubject.deleteMany({
        where: { agentId, subjectId },
      });
      if (count)
        await logAdminAction(tx, {
          adminId,
          action: "UNASSIGN_AGENT_SUBJECT",
          targetType: "users",
          targetId: agentId,
          targetUserId: agentId,
          details: { subjectId },
        });
    });
    return this.list(agentId);
  }
}
