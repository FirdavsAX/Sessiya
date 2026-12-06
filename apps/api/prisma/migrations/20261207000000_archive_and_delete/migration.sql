
ALTER TYPE "AdminActionType" ADD VALUE 'ARCHIVE_SUBJECT';
ALTER TYPE "AdminActionType" ADD VALUE 'RESTORE_SUBJECT';
ALTER TYPE "AdminActionType" ADD VALUE 'DELETE_SUBJECT';
ALTER TYPE "AdminActionType" ADD VALUE 'ARCHIVE_QUESTION';
ALTER TYPE "AdminActionType" ADD VALUE 'RESTORE_QUESTION';
ALTER TYPE "AdminActionType" ADD VALUE 'DELETE_QUESTION';

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "deleted_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "subjects" ADD COLUMN     "archived_at" TIMESTAMP(3),
ADD COLUMN     "deleted_at" TIMESTAMP(3);

-- Only an archived row can be permanently deleted
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_deleted_after_archive_check" CHECK ("deleted_at" IS NULL OR "archived_at" IS NOT NULL);
ALTER TABLE "questions" ADD CONSTRAINT "questions_deleted_after_archive_check" CHECK ("deleted_at" IS NULL OR "status" = 'ARCHIVED');
