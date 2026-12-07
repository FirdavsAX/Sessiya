-- AlterTable: terms of use and platform rules accepted at registration (D111)
ALTER TABLE "users" ADD COLUMN     "terms_accepted_at" TIMESTAMP(3),
ADD COLUMN     "terms_version" TEXT;
