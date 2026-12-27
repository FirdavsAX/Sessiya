import type { Prisma } from "../../generated/prisma/client.js";

type Db = Prisma.TransactionClient;

/** Most questions in one collection. */
export const MAX_COLLECTION_QUESTIONS = 500;

/**
 * Positions are moved out of the way first, so the unique (collection, position)
 * index never sees two rows on one number while they are renumbered. Above any
 * real position (MAX_COLLECTION_QUESTIONS) and within the CHECK (position >= 1).
 */
const PARKED = 1_000_000;

/** Locks the collection row; every change to a collection or its questions takes this lock first. */
export async function lockCollection(db: Db, collectionId: string): Promise<void> {
  await db.$queryRaw`SELECT id FROM collections WHERE id = ${collectionId}::uuid FOR UPDATE`;
}

/** Moves every row of the collection to a parked position (above any real one). */
export async function parkPositions(db: Db, collectionId: string): Promise<void> {
  await db.$executeRaw`
    UPDATE collection_questions SET position = position + ${PARKED}
    WHERE collection_id = ${collectionId}::uuid AND position < ${PARKED}`;
}

/** Temporary position for a row inserted while the others are parked. */
export const parkedSlot = (i: number): number => PARKED * 2 + i;

/**
 * Numbers the collection's questions 1..n: in the order of `orderedIds` when
 * given (it must list every question of the collection), otherwise keeping
 * their current order and closing gaps. Takes the collection lock first.
 */
export async function renumber(db: Db, collectionId: string, orderedIds?: string[]): Promise<void> {
  await parkPositions(db, collectionId);
  if (orderedIds) {
    await db.$executeRaw`
      UPDATE collection_questions cq SET position = o.n
      FROM unnest(${orderedIds}::uuid[]) WITH ORDINALITY AS o(question_id, n)
      WHERE cq.collection_id = ${collectionId}::uuid AND cq.question_id = o.question_id`;
  } else {
    await db.$executeRaw`
      UPDATE collection_questions cq SET position = r.n
      FROM (
        SELECT question_id, row_number() OVER (ORDER BY position) AS n
        FROM collection_questions WHERE collection_id = ${collectionId}::uuid
      ) r
      WHERE cq.collection_id = ${collectionId}::uuid AND cq.question_id = r.question_id`;
  }
}

/**
 * Questions are permanently deleted (D109): they leave every collection, and
 * those collections close the gaps. Membership is not history: results never
 * point at it.
 */
export async function removeFromCollections(db: Db, questionIds: string[]): Promise<void> {
  const rows = await db.collectionQuestion.findMany({
    where: { questionId: { in: questionIds } },
    select: { collectionId: true },
    distinct: ["collectionId"],
    // One order for everyone, so two deletes cannot wait for each other
    orderBy: { collectionId: "asc" },
  });
  for (const { collectionId } of rows) {
    await lockCollection(db, collectionId);
    await db.collectionQuestion.deleteMany({ where: { collectionId, questionId: { in: questionIds } } });
    await renumber(db, collectionId);
  }
}

/** A fix (D53) replaces a question: its collections now hold the new version, in the same place. */
export async function moveToFixedVersion(db: Db, oldId: string, newId: string): Promise<void> {
  await db.collectionQuestion.updateMany({ where: { questionId: oldId }, data: { questionId: newId } });
}
