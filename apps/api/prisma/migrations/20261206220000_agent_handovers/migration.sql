-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminActionType" ADD VALUE 'RECORD_HANDOVER';
ALTER TYPE "AdminActionType" ADD VALUE 'REVERSE_HANDOVER';

-- CreateTable
CREATE TABLE "agent_handovers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "agent_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "received_by_id" UUID NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "reverses_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_handovers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_handovers_reverses_id_key" ON "agent_handovers"("reverses_id");

-- CreateIndex
CREATE INDEX "agent_handovers_agent_id_received_at_idx" ON "agent_handovers"("agent_id", "received_at");

-- AddForeignKey
ALTER TABLE "agent_handovers" ADD CONSTRAINT "agent_handovers_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_handovers" ADD CONSTRAINT "agent_handovers_received_by_id_fkey" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_handovers" ADD CONSTRAINT "agent_handovers_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "agent_handovers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A handover is positive; a reversing row is negative and points at its original (D107).
ALTER TABLE "agent_handovers" ADD CONSTRAINT "agent_handovers_amount_check"
  CHECK (("reverses_id" IS NULL AND "amount" > 0) OR ("reverses_id" IS NOT NULL AND "amount" < 0));
