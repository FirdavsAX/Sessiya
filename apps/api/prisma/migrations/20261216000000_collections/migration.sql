-- Collections: reusable, ordered question groups of one subject
-- CreateEnum
CREATE TYPE "CollectionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CollectionPurpose" AS ENUM ('PREPARATION', 'ASSESSMENT');

-- CreateTable
CREATE TABLE "collections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "created_by_id" UUID NOT NULL,
    "status" "CollectionStatus" NOT NULL DEFAULT 'DRAFT',
    "purposes" "CollectionPurpose"[],
    "published_at" TIMESTAMP(3),
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_questions" (
    "collection_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "added_by_id" UUID NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_questions_pkey" PRIMARY KEY ("collection_id","question_id")
);

-- CreateIndex
CREATE INDEX "collections_subject_id_status_idx" ON "collections"("subject_id", "status");

-- CreateIndex
CREATE INDEX "collections_created_by_id_idx" ON "collections"("created_by_id");

-- CreateIndex
CREATE INDEX "collection_questions_question_id_idx" ON "collection_questions"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "collection_questions_collection_id_position_key" ON "collection_questions"("collection_id", "position");

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_questions" ADD CONSTRAINT "collection_questions_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_questions" ADD CONSTRAINT "collection_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_questions" ADD CONSTRAINT "collection_questions_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One or both purposes, no repeats
ALTER TABLE "collections" ADD CONSTRAINT "collections_purposes_check"
  CHECK ("purposes" IS NOT NULL AND cardinality("purposes") BETWEEN 1 AND 2
         AND ("purposes"[2] IS NULL OR "purposes"[1] <> "purposes"[2]));

ALTER TABLE "collections" ADD CONSTRAINT "collections_title_check"
  CHECK (char_length(btrim("title")) BETWEEN 1 AND 200);

ALTER TABLE "collection_questions" ADD CONSTRAINT "collection_questions_position_check"
  CHECK ("position" >= 1);
