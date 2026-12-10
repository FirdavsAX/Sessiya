-- D35/D102: sessions opened by the same Telegram login count as one device
ALTER TABLE "sessions" ADD COLUMN "login_id" UUID;
