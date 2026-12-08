-- Teachers' subjects and the review queue (D118).

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('PENDING', 'PUBLISHED', 'PARTIALLY_PUBLISHED', 'REJECTED', 'WITHDRAWN');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AdminActionType" ADD VALUE 'ASSIGN_TEACHER_SUBJECT';
ALTER TYPE "AdminActionType" ADD VALUE 'UNASSIGN_TEACHER_SUBJECT';
ALTER TYPE "AdminActionType" ADD VALUE 'PUBLISH_SUBMISSION';
ALTER TYPE "AdminActionType" ADD VALUE 'REJECT_SUBMISSION';

-- CreateTable
CREATE TABLE "teacher_subjects" (
    "teacher_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "assigned_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_subjects_pkey" PRIMARY KEY ("teacher_id","subject_id")
);

-- CreateTable
CREATE TABLE "question_submissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "client_request_id" UUID NOT NULL,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'PENDING',
    "file_name" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "content_sha256" TEXT NOT NULL,
    "question_count" INTEGER NOT NULL,
    "title" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMP(3),
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "admin_comment" TEXT,
    "review_notes" JSONB,
    "created_count" INTEGER,
    "first_number" INTEGER,
    "last_number" INTEGER,

    CONSTRAINT "question_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "teacher_subjects_subject_id_idx" ON "teacher_subjects"("subject_id");

-- CreateIndex
CREATE INDEX "question_submissions_status_created_at_idx" ON "question_submissions"("status", "created_at");

-- CreateIndex
CREATE INDEX "question_submissions_subject_id_status_idx" ON "question_submissions"("subject_id", "status");

-- CreateIndex
CREATE INDEX "question_submissions_teacher_id_created_at_idx" ON "question_submissions"("teacher_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "question_submissions_teacher_id_client_request_id_key" ON "question_submissions"("teacher_id", "client_request_id");

-- AddForeignKey
ALTER TABLE "teacher_subjects" ADD CONSTRAINT "teacher_subjects_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_subjects" ADD CONSTRAINT "teacher_subjects_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_subjects" ADD CONSTRAINT "teacher_subjects_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Limits (D69, D118)
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_content_size" CHECK (octet_length("content") <= 10485760);
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_question_count" CHECK ("question_count" BETWEEN 1 AND 5000);
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_title_length" CHECK (char_length("title") <= 200);
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_note_length" CHECK (char_length("note") <= 2000);
ALTER TABLE "question_submissions" ADD CONSTRAINT "question_submissions_admin_comment_length" CHECK (char_length("admin_comment") <= 2000);
