-- Assessments: examination events on ASSESSMENT collections (D131)
-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_id" UUID NOT NULL,
    "collection_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "question_count" INTEGER NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "created_by_id" UUID NOT NULL,
    "status" "AssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "access_code" TEXT NOT NULL,
    "access_token" TEXT NOT NULL,
    "identity_code_hash" TEXT NOT NULL,
    "identity_code_hint" TEXT NOT NULL,
    "published_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_questions" (
    "assessment_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "assessment_questions_pkey" PRIMARY KEY ("assessment_id","question_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assessments_access_code_key" ON "assessments"("access_code");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_access_token_key" ON "assessments"("access_token");

-- CreateIndex
CREATE INDEX "assessments_subject_id_status_idx" ON "assessments"("subject_id", "status");

-- CreateIndex
CREATE INDEX "assessments_created_by_id_idx" ON "assessments"("created_by_id");

-- CreateIndex
CREATE INDEX "assessments_collection_id_idx" ON "assessments"("collection_id");

-- CreateIndex
CREATE INDEX "assessments_status_starts_at_idx" ON "assessments"("status", "starts_at");

-- CreateIndex
CREATE INDEX "assessment_questions_question_id_idx" ON "assessment_questions"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_questions_assessment_id_position_key" ON "assessment_questions"("assessment_id", "position");

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "assessments" ADD CONSTRAINT "assessments_title_check"
  CHECK (char_length(btrim("title")) BETWEEN 1 AND 200);

ALTER TABLE "assessments" ADD CONSTRAINT "assessments_question_count_check"
  CHECK ("question_count" BETWEEN 1 AND 500);

-- The window must fit at least one full attempt
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_schedule_check"
  CHECK ("duration_minutes" BETWEEN 1 AND 1440
         AND "ends_at" >= "starts_at" + make_interval(mins => "duration_minutes"));

ALTER TABLE "assessments" ADD CONSTRAINT "assessments_published_check"
  CHECK ("status" = 'DRAFT' OR "published_at" IS NOT NULL OR "status" = 'CANCELLED');

ALTER TABLE "assessments" ADD CONSTRAINT "assessments_cancelled_check"
  CHECK (("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL));

ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_position_check"
  CHECK ("position" >= 1);
