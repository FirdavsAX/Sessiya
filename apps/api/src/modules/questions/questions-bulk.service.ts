import { ConflictException, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { notFound } from "../../prisma/prisma-errors.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { logAdminActions } from "../access/admin-journal.js";
import { removeFromCollections } from "../collections/collection-positions.js";
import { syncSamples } from "./question-samples.js";

/** Most questions in one call; the panel sends a larger selection in parts. */
export const MAX_BULK = 500;

export const bulkSchema = z.object({
  action: z.enum(["ARCHIVE", "RESTORE", "DELETE"]),
  ids: z.array(z.uuid()).min(1).max(MAX_BULK),
});
export type BulkInput = z.infer<typeof bulkSchema>;

export interface BulkResult {
  done: number;
  /** Selected, but the action does not apply to them (any more) */
  skipped: number;
}

type Tx = Prisma.TransactionClient;
type Row = { id: string; position: number };

/**
 * The admin's actions on many selected questions of one subject. The rules are
 * those of the single actions (D53, D70, D109), but a question an action does
 * not apply to is skipped instead of failing the rest. One transaction, one
 * journal row per question.
 */
@Injectable()
export class QuestionsBulkService {
  constructor(private readonly prisma: PrismaService) {}

  run(subjectId: string, input: BulkInput, adminId: string): Promise<BulkResult> {
    const ids = [...new Set(input.ids)];
    return this.prisma.$transaction(
      async (tx) => {
        // Same lock as the import and restore, so none of them slips in between
        await tx.$queryRaw`SELECT id FROM subjects WHERE id = ${subjectId}::uuid FOR UPDATE`;
        const subject = await tx.subject
          .findUniqueOrThrow({
            where: { id: subjectId, deletedAt: null },
            select: { archivedAt: true },
          })
          .catch(notFound);
        // An archived subject is read-only (D109)
        if (subject.archivedAt)
          throw new ConflictException("The subject is archived");
        const done =
          input.action === "ARCHIVE"
            ? await this.archive(tx, subjectId, ids, adminId)
            : input.action === "RESTORE"
              ? await this.restore(tx, subjectId, ids, adminId)
              : await this.remove(tx, subjectId, ids, adminId);
        return { done, skipped: ids.length - done };
      },
      { timeout: 30_000 },
    );
  }

  private async archive(tx: Tx, subjectId: string, ids: string[], adminId: string): Promise<number> {
    const rows = await tx.question.updateManyAndReturn({
      where: { id: { in: ids }, subjectId, status: { not: "ARCHIVED" }, deletedAt: null },
      data: { status: "ARCHIVED", isSample: false },
      select: { id: true, position: true },
    });
    await syncSamples(tx, subjectId);
    await this.log(tx, "ARCHIVE_QUESTION", subjectId, rows, adminId);
    return rows.length;
  }

  private async restore(tx: Tx, subjectId: string, ids: string[], adminId: string): Promise<number> {
    const candidates = await tx.question.findMany({
      where: { id: { in: ids }, subjectId, status: "ARCHIVED", deletedAt: null, replacedBy: { is: null } },
      select: { id: true, position: true },
      orderBy: { createdAt: "desc" },
    });
    const live = await tx.question.findMany({
      where: { subjectId, status: { not: "ARCHIVED" }, position: { in: candidates.map((q) => q.position) } },
      select: { position: true },
    });
    // One live question per number (D70); of two selected with one number, the newest
    const taken = new Set(live.map((q) => q.position));
    const free = candidates.filter((q) => !taken.has(q.position) && taken.add(q.position));
    const rows = await tx.question.updateManyAndReturn({
      where: { id: { in: free.map((q) => q.id) }, status: "ARCHIVED", deletedAt: null },
      data: { status: "PUBLISHED" },
      select: { id: true, position: true },
    });
    await syncSamples(tx, subjectId);
    await this.log(tx, "RESTORE_QUESTION", subjectId, rows, adminId);
    return rows.length;
  }

  /** Hybrid, as for one question: history keeps the row hidden, an unused one is removed. */
  private async remove(tx: Tx, subjectId: string, ids: string[], adminId: string): Promise<number> {
    const rows = await tx.question.findMany({
      where: { id: { in: ids }, subjectId, status: "ARCHIVED", deletedAt: null },
      select: {
        id: true,
        position: true,
        replacedBy: { select: { id: true } },
        _count: { select: { attemptQuestions: true, duelQuestions: true, assessments: true } },
      },
    });
    await removeFromCollections(tx, rows.map((q) => q.id));
    const isUsed = (q: (typeof rows)[number]) =>
      !!q.replacedBy || Object.values(q._count).some((n) => n > 0);
    const used = rows.filter(isUsed);
    const unused = rows.filter((q) => !isUsed(q));
    const hidden = await tx.question.updateMany({
      where: { id: { in: used.map((q) => q.id) }, status: "ARCHIVED", deletedAt: null },
      data: { deletedAt: new Date() },
    });
    const unusedIds = unused.map((q) => q.id);
    await tx.questionOption.deleteMany({ where: { questionId: { in: unusedIds } } });
    // Fails (FK) if an attempt or a fix started using one meanwhile: nothing is lost
    const removed = await tx.question.deleteMany({ where: { id: { in: unusedIds }, status: "ARCHIVED" } });
    if (hidden.count !== used.length || removed.count !== unused.length)
      throw new ConflictException("The questions were changed meanwhile");
    await this.log(tx, "DELETE_QUESTION", subjectId, used, adminId, { removed: false });
    await this.log(tx, "DELETE_QUESTION", subjectId, unused, adminId, { removed: true });
    return rows.length;
  }

  private log(
    tx: Tx,
    action: "ARCHIVE_QUESTION" | "RESTORE_QUESTION" | "DELETE_QUESTION",
    subjectId: string,
    rows: Row[],
    adminId: string,
    details: Prisma.InputJsonObject = {},
  ) {
    return logAdminActions(
      tx,
      rows.map((q) => ({
        adminId,
        action,
        targetType: "questions",
        targetId: q.id,
        details: { subjectId, number: q.position, bulk: true, ...details },
      })),
    );
  }
}
