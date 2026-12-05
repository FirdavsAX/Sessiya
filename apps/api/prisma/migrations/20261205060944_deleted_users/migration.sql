-- M5: an admin deletes an account by anonymising it (D36); the Telegram id is cleared.
-- AlterEnum
ALTER TYPE "SessionRevokeReason" ADD VALUE 'USER_DELETED';

-- AlterEnum
ALTER TYPE "UserStatus" ADD VALUE 'DELETED';

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "telegram_id" DROP NOT NULL;
