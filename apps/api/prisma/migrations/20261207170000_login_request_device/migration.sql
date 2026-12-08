-- AlterTable: the browser and OS that started a Telegram login, shown in the bot's confirm message (D113)
ALTER TABLE "telegram_login_requests" ADD COLUMN     "requested_from" TEXT;
