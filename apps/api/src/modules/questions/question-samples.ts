import type { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/**
 * Keeps exactly `freeSampleCount` published questions marked as free samples
 * (D37, D69). Marked questions stay marked; only missing ones are drawn at
 * random, and extras (after the count is lowered) lose the mark, newest first.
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
