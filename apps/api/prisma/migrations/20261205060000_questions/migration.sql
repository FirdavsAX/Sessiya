-- M4: questions and their options (docs/07). Imports publish at once (D69);
-- a published question never changes, a fix is a copy (D53, checked in the service).
-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('SINGLE_CHOICE', 'MULTIPLE_CHOICE');

-- CreateEnum
CREATE TYPE "QuestionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_id" UUID NOT NULL,
    "topic_id" UUID,
    "position" INTEGER NOT NULL,
    "type" "QuestionType" NOT NULL,
    "status" "QuestionStatus" NOT NULL DEFAULT 'DRAFT',
    "text" TEXT NOT NULL,
    "explanation" TEXT,
    "content_hash" TEXT NOT NULL,
    "is_sample" BOOLEAN NOT NULL DEFAULT false,
    "replaces_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_options" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "question_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "is_correct" BOOLEAN NOT NULL,

    CONSTRAINT "question_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "questions_replaces_id_key" ON "questions"("replaces_id");

-- CreateIndex
CREATE INDEX "questions_subject_id_status_idx" ON "questions"("subject_id", "status");

-- CreateIndex
CREATE INDEX "questions_subject_id_content_hash_idx" ON "questions"("subject_id", "content_hash");

-- CreateIndex
CREATE UNIQUE INDEX "question_options_question_id_position_key" ON "question_options"("question_id", "position");

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_replaces_id_fkey" FOREIGN KEY ("replaces_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_options" ADD CONSTRAINT "question_options_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "questions" ADD CONSTRAINT "questions_position_check" CHECK ("position" >= 1),
ADD CONSTRAINT "questions_text_check" CHECK (length(btrim("text")) > 0),
ADD CONSTRAINT "questions_replaces_self_check" CHECK ("replaces_id" IS NULL OR "replaces_id" <> "id");

ALTER TABLE "question_options" ADD CONSTRAINT "question_options_position_check" CHECK ("position" >= 1),
ADD CONSTRAINT "question_options_text_check" CHECK (length(btrim("text")) > 0);
