-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminActionType" ADD VALUE 'ASSIGN_AGENT_SUBJECT';
ALTER TYPE "AdminActionType" ADD VALUE 'UNASSIGN_AGENT_SUBJECT';

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "created_by_id" UUID;

-- CreateTable
CREATE TABLE "agent_subjects" (
    "agent_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "assigned_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_subjects_pkey" PRIMARY KEY ("agent_id","subject_id")
);

-- CreateIndex
CREATE INDEX "agent_subjects_subject_id_idx" ON "agent_subjects"("subject_id");

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_subjects" ADD CONSTRAINT "agent_subjects_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_subjects" ADD CONSTRAINT "agent_subjects_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_subjects" ADD CONSTRAINT "agent_subjects_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
