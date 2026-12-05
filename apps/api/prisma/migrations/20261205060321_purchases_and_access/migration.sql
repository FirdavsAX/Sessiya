-- M5: purchases, subject access, activation codes and the admin journal (docs/03 §3.4, docs/06).
-- CreateEnum
CREATE TYPE "PurchaseSource" AS ENUM ('MANUAL', 'ACTIVATION_CODE');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('PAID', 'REFUNDED');

-- CreateEnum
CREATE TYPE "AccessSource" AS ENUM ('PURCHASE', 'ADMIN_GRANT', 'ACTIVATION_CODE');

-- CreateEnum
CREATE TYPE "AdminActionType" AS ENUM ('GRANT_ACCESS', 'REVOKE_ACCESS', 'REFUND', 'CREATE_CODES', 'CHANGE_ROLE', 'BLOCK_USER', 'UNBLOCK_USER', 'DELETE_USER');

-- CreateTable
CREATE TABLE "purchases" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "source" "PurchaseSource" NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'PAID',
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "note" TEXT,
    "refunded_at" TIMESTAMP(3),
    "refunded_by_id" UUID,
    "refund_reason" TEXT,

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subject_access" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "source" "AccessSource" NOT NULL,
    "purchase_id" UUID,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "subject_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activation_codes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "redeemed_by_id" UUID,
    "redeemed_at" TIMESTAMP(3),
    "purchase_id" UUID,

    CONSTRAINT "activation_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "admin_id" UUID NOT NULL,
    "action" "AdminActionType" NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID NOT NULL,
    "target_user_id" UUID,
    "note" TEXT,
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchases_user_id_paid_at_idx" ON "purchases"("user_id", "paid_at");

-- CreateIndex
CREATE INDEX "purchases_subject_id_idx" ON "purchases"("subject_id");

-- CreateIndex
CREATE INDEX "subject_access_subject_id_idx" ON "subject_access"("subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "subject_access_user_id_subject_id_key" ON "subject_access"("user_id", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "activation_codes_code_key" ON "activation_codes"("code");

-- CreateIndex
CREATE UNIQUE INDEX "activation_codes_purchase_id_key" ON "activation_codes"("purchase_id");

-- CreateIndex
CREATE INDEX "activation_codes_subject_id_created_at_idx" ON "activation_codes"("subject_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_actions_target_user_id_created_at_idx" ON "admin_actions"("target_user_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_actions_admin_id_created_at_idx" ON "admin_actions"("admin_id", "created_at");

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_refunded_by_id_fkey" FOREIGN KEY ("refunded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_access" ADD CONSTRAINT "subject_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_access" ADD CONSTRAINT "subject_access_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_access" ADD CONSTRAINT "subject_access_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_redeemed_by_id_fkey" FOREIGN KEY ("redeemed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks the schema cannot express (docs/03 §4)
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_refund_check" CHECK (
  ("status" = 'REFUNDED') = ("refunded_at" IS NOT NULL AND "refunded_by_id" IS NOT NULL)
);
ALTER TABLE "activation_codes" ADD CONSTRAINT "activation_codes_redeemed_check" CHECK (
  ("redeemed_at" IS NULL) = ("redeemed_by_id" IS NULL)
  AND ("redeemed_at" IS NULL) = ("purchase_id" IS NULL)
);
