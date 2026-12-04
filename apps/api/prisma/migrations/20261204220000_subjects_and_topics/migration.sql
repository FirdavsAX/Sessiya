-- M3: subjects (one term each, D64) and their topics. Exam settings are columns
-- with the defaults from docs/05; the ranges below match the admin API.
-- CreateTable
CREATE TABLE "subjects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "program_term_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "price_amount" INTEGER NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "exam_question_count" INTEGER NOT NULL DEFAULT 25,
    "exam_total_points" INTEGER NOT NULL DEFAULT 30,
    "exam_pass_percent" INTEGER NOT NULL DEFAULT 70,
    "exam_time_limit_minutes" INTEGER NOT NULL DEFAULT 25,
    "exam_max_multiple_choice" INTEGER NOT NULL DEFAULT 12,
    "free_sample_count" INTEGER NOT NULL DEFAULT 10,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "topics" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "topics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subjects_program_term_id_name_key" ON "subjects"("program_term_id", "name");

-- CreateIndex
CREATE INDEX "topics_subject_id_position_idx" ON "topics"("subject_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "topics_subject_id_name_key" ON "topics"("subject_id", "name");

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_program_term_id_fkey" FOREIGN KEY ("program_term_id") REFERENCES "program_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "topics" ADD CONSTRAINT "topics_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Ranges (also validated by the API)
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_price_amount_check" CHECK ("price_amount" > 0),
ADD CONSTRAINT "subjects_exam_question_count_check" CHECK ("exam_question_count" BETWEEN 5 AND 100),
ADD CONSTRAINT "subjects_exam_total_points_check" CHECK ("exam_total_points" BETWEEN 1 AND 200),
ADD CONSTRAINT "subjects_exam_pass_percent_check" CHECK ("exam_pass_percent" BETWEEN 1 AND 100),
ADD CONSTRAINT "subjects_exam_time_limit_minutes_check" CHECK ("exam_time_limit_minutes" BETWEEN 5 AND 180),
ADD CONSTRAINT "subjects_free_sample_count_check" CHECK ("free_sample_count" BETWEEN 0 AND 50),
-- D26: multiple-choice questions never outnumber single-choice ones
ADD CONSTRAINT "subjects_exam_max_multiple_choice_check" CHECK ("exam_max_multiple_choice" >= 0 AND "exam_max_multiple_choice" * 2 <= "exam_question_count");

ALTER TABLE "topics" ADD CONSTRAINT "topics_position_check" CHECK ("position" >= 1);
