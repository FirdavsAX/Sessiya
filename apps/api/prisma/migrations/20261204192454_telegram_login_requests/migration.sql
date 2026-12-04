-- CreateTable
CREATE TABLE "telegram_login_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "secret_hash" TEXT NOT NULL,
    "start_code" TEXT NOT NULL,
    "user_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "consumed_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_login_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_login_requests_secret_hash_key" ON "telegram_login_requests"("secret_hash");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_login_requests_start_code_key" ON "telegram_login_requests"("start_code");

-- CreateIndex
CREATE INDEX "telegram_login_requests_expires_at_idx" ON "telegram_login_requests"("expires_at");

-- AddForeignKey
ALTER TABLE "telegram_login_requests" ADD CONSTRAINT "telegram_login_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
