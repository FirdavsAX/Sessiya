-- D102: the bot's "Saytga qaytish" button signs in the browser it opens, and
-- every browser returns to the page the student first opened.

-- AlterTable
ALTER TABLE "telegram_login_requests" ADD COLUMN "return_to" TEXT,
ADD COLUMN "handoff_hash" TEXT,
ADD COLUMN "handoff_used_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_login_requests_handoff_hash_key" ON "telegram_login_requests"("handoff_hash");
