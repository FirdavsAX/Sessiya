import { BadRequestException, ConflictException } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client.js";
import { notFound } from "../../prisma/prisma-errors.js";

type Tx = Prisma.TransactionClient;

/**
 * Keeps exactly `freeSampleCount` published questions marked as free samples
 * (D37, D69). Marked questions stay marked, whether an admin chose them (D144)
 * or the system did; only missing ones are drawn at random, and extras (after the count is lowered) lose the mark, newest first.
 */
export async function syncSamples(tx: Tx, subjectId: string): Promise<void> {
  const subject = await tx.subject.findUniqueOrThrow({
    where: { id: subjectId },
    select: { freeSampleCount: true },
  });
  const current = await tx.question.findMany({
    where: { subjectId, status: "PUBLISHED", isSample: true },
    select: { id: true },
    orderBy: { position: "desc" },
  });
  const missing = subject.freeSampleCount - current.length;
  if (missing < 0) {
    await tx.question.updateMany({
      where: { id: { in: current.slice(0, -missing).map((q) => q.id) } },
      data: { isSample: false },
    });
    return;
  }
  if (missing === 0) return;
  const picked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM questions
    WHERE subject_id = ${subjectId}::uuid AND status = 'PUBLISHED' AND NOT is_sample
    ORDER BY random() LIMIT ${missing}`;
  if (picked.length) {
    await tx.question.updateMany({
      where: { id: { in: picked.map((q) => q.id) } },
      data: { isSample: true },
    });
  }
}

/**
 * The admin's own choice of samples (D144): exactly these questions get the
 * mark, every other one loses it. It must be the full number, so that no
 * question the admin left out is drawn in their place.
 */
export async function chooseSamples(tx: Tx, subjectId: string, questionIds: string[]): Promise<void> {
  // Same lock as the import and the bulk actions, so none of them slips in between
  await tx.$queryRaw`SELECT id FROM subjects WHERE id = ${subjectId}::uuid FOR UPDATE`;
  const subject = await tx.subject
    .findUniqueOrThrow({
      where: { id: subjectId, deletedAt: null },
      select: { freeSampleCount: true, archivedAt: true },
    })
    .catch(notFound);
  // An archived subject is read-only (D109)
  if (subject.archivedAt) throw new ConflictException("The subject is archived");
  const ids = [...new Set(questionIds)];
  const published = { subjectId, status: "PUBLISHED" as const };
  const needed = Math.min(subject.freeSampleCount, await tx.question.count({ where: published }));
  if (ids.length !== needed)
    throw new BadRequestException(`Choose exactly ${needed} sample questions (got ${ids.length})`);
  await tx.question.updateMany({
    where: { subjectId, isSample: true, id: { notIn: ids } },
    data: { isSample: false },
  });
  const { count } = await tx.question.updateMany({
    where: { ...published, id: { in: ids } },
    data: { isSample: true },
  });
  if (count !== ids.length)
    throw new ConflictException("Some of the questions are no longer published in this subject");
}
