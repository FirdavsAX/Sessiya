import type { AdminActionType, Prisma } from '../../generated/prisma/client.js';

export interface JournalEntry {
  adminId: string;
  action: AdminActionType;
  /** Table of the row acted on */
  targetType: 'users' | 'purchases' | 'subject_access' | 'activation_codes' | 'subjects' | 'questions' | 'agent_sales' | 'agent_handovers' | 'question_submissions';
  targetId: string;
  targetUserId?: string;
  note?: string | null;
  details?: Prisma.InputJsonObject;
}

/**
 * Writes one row of the admin journal (D38). Call it inside the transaction
 * that makes the change, so a change is never left out of the journal.
 * Journal rows are never updated or deleted.
 */
export function logAdminAction(tx: Prisma.TransactionClient, entry: JournalEntry) {
  return tx.adminAction.create({ data: { ...entry, note: entry.note ?? null } });
}
