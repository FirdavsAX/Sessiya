-- Activation codes assigned to agents, and their sales (D104).

-- CreateEnum
CREATE TYPE "SaleSource" AS ENUM ('AGENT', 'REDEMPTION');

-- AlterEnum


ALTER TYPE "AdminActionType" ADD VALUE 'ASSIGN_CODES';
ALTER TYPE "AdminActionType" ADD VALUE 'UNASSIGN_CODES';
ALTER TYPE "AdminActionType" ADD VALUE 'CANCEL_SALE';

-- AlterTable
ALTER TABLE "activation_codes" ADD COLUMN     "agent_id" UUID,
ADD COLUMN     "assigned_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "agent_sales" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "source" "SaleSource" NOT NULL,
    "sold_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "cash_confirmed_at" TIMESTAMP(3),
    "customer_id" UUID,
    "redeemed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" UUID,
    "cancel_reason" TEXT,

    CONSTRAINT "agent_sales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_sales_agent_id_sold_at_idx" ON "agent_sales"("agent_id", "sold_at");

-- CreateIndex
CREATE INDEX "activation_codes_agent_id_assigned_at_idx" ON "activation_codes"("agent_id", "assigned_at");

-- AddForeignKey
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sales" ADD CONSTRAINT "agent_sales_code_id_fkey" FOREIGN KEY ("code_id") REFERENCES "activation_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sales" ADD CONSTRAINT "agent_sales_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sales" ADD CONSTRAINT "agent_sales_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sales" ADD CONSTRAINT "agent_sales_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_sales" ADD CONSTRAINT "agent_sales_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks and the index the schema cannot express
-- One live sale per code; a cancelled sale leaves room for a new one.
CREATE UNIQUE INDEX "agent_sales_code_id_live_key" ON "agent_sales"("code_id") WHERE "cancelled_at" IS NULL;
ALTER TABLE "agent_sales" ADD CONSTRAINT "agent_sales_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "agent_sales" ADD CONSTRAINT "agent_sales_state_check" CHECK (
  ("source" <> 'AGENT' OR "cash_confirmed_at" IS NOT NULL)
  AND ("customer_id" IS NULL) = ("redeemed_at" IS NULL)
  AND ("cancelled_at" IS NULL) = ("cancelled_by_id" IS NULL)
  AND ("cancelled_at" IS NULL OR "customer_id" IS NULL)
);
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_agent_check" CHECK (
  ("agent_id" IS NULL) = ("assigned_at" IS NULL)
);
