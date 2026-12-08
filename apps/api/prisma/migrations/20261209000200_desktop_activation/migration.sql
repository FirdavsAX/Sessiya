-- Savolchi desktop: one-time setup codes, activated PCs and their security journal (D127).

-- CreateEnum
CREATE TYPE "DesktopAuthEventType" AS ENUM ('ACTIVATE_OK', 'ACTIVATE_FAIL', 'ACTIVATION_DENIED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminActionType" ADD VALUE 'ISSUE_DESKTOP_CODE';
ALTER TYPE "AdminActionType" ADD VALUE 'REVOKE_DESKTOP_CODE';
ALTER TYPE "AdminActionType" ADD VALUE 'REVOKE_DESKTOP_ACTIVATION';

-- CreateTable
CREATE TABLE "desktop_setup_codes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "hint" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "desktop_setup_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desktop_activations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "code_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "device_id" UUID NOT NULL,
    "device_name" TEXT,
    "app_version" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_by_id" UUID,

    CONSTRAINT "desktop_activations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desktop_auth_events" (
    "id" BIGSERIAL NOT NULL,
    "type" "DesktopAuthEventType" NOT NULL,
    "user_id" UUID,
    "subject" TEXT,
    "ip" TEXT,
    "user_agent" TEXT,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "desktop_auth_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "desktop_setup_codes_code_hash_key" ON "desktop_setup_codes"("code_hash");

-- CreateIndex
CREATE INDEX "desktop_setup_codes_user_id_created_at_idx" ON "desktop_setup_codes"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "desktop_activations_code_id_key" ON "desktop_activations"("code_id");

-- CreateIndex
CREATE UNIQUE INDEX "desktop_activations_token_hash_key" ON "desktop_activations"("token_hash");

-- CreateIndex
CREATE INDEX "desktop_activations_user_id_created_at_idx" ON "desktop_activations"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "desktop_auth_events_ip_created_at_idx" ON "desktop_auth_events"("ip", "created_at");

-- CreateIndex
CREATE INDEX "desktop_auth_events_user_id_created_at_idx" ON "desktop_auth_events"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "desktop_auth_events_type_created_at_idx" ON "desktop_auth_events"("type", "created_at");

-- AddForeignKey
ALTER TABLE "desktop_setup_codes" ADD CONSTRAINT "desktop_setup_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desktop_setup_codes" ADD CONSTRAINT "desktop_setup_codes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desktop_setup_codes" ADD CONSTRAINT "desktop_setup_codes_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desktop_activations" ADD CONSTRAINT "desktop_activations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desktop_activations" ADD CONSTRAINT "desktop_activations_code_id_fkey" FOREIGN KEY ("code_id") REFERENCES "desktop_setup_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desktop_activations" ADD CONSTRAINT "desktop_activations_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desktop_auth_events" ADD CONSTRAINT "desktop_auth_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- At most one live (unused, not revoked) setup code per user; issuing a new one revokes the old one first.
CREATE UNIQUE INDEX "desktop_setup_codes_one_live" ON "desktop_setup_codes" ("user_id") WHERE "used_at" IS NULL AND "revoked_at" IS NULL;
ALTER TABLE "desktop_activations" ADD CONSTRAINT "desktop_activations_device_name_length" CHECK (char_length("device_name") <= 100);
ALTER TABLE "desktop_activations" ADD CONSTRAINT "desktop_activations_app_version_length" CHECK (char_length("app_version") <= 50);
