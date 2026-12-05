-- M7: test attempts and their questions (docs/03 §3.5).
-- CreateEnum
CREATE TYPE "AttemptMode" AS ENUM ('ALL_QUESTIONS', 'PRACTICE', 'SHADOW', 'ENDLESS', 'EXAM_SIMULATION');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'EXPIRED', 'ABANDONED');

-- CreateTable
CREATE TABLE "test_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "mode" "AttemptMode" NOT NULL,
    "source_attempt_id" UUID,
    "status" "AttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "config_snapshot" JSONB NOT NULL,
    "total_questions" INTEGER NOT NULL,
    "score" DECIMAL(6,2),
    "max_score" DECIMAL(6,2) NOT NULL,
    "score_percent" DECIMAL(5,2),
    "passed" BOOLEAN,
    "points_awarded" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "best_streak" INTEGER,
    "is_sample" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "test_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attempt_questions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "attempt_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "question_id" UUID NOT NULL,
    "option_order" UUID[],
    "selected_option_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "answered_at_seconds" INTEGER,
    "score" DECIMAL(6,2),
    "is_fully_correct" BOOLEAN,

    CONSTRAINT "attempt_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "test_attempts_user_id_subject_id_mode_status_idx" ON "test_attempts"("user_id", "subject_id", "mode", "status");

-- CreateIndex
CREATE INDEX "test_attempts_source_attempt_id_idx" ON "test_attempts"("source_attempt_id");

-- CreateIndex
CREATE INDEX "attempt_questions_question_id_idx" ON "attempt_questions"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "attempt_questions_attempt_id_position_key" ON "attempt_questions"("attempt_id", "position");

-- AddForeignKey
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_source_attempt_id_fkey" FOREIGN KEY ("source_attempt_id") REFERENCES "test_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_questions" ADD CONSTRAINT "attempt_questions_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "test_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_questions" ADD CONSTRAINT "attempt_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guards the service also checks (docs/03 §4)
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_points_check" CHECK ("points_awarded" >= 0);
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_total_check" CHECK ("total_questions" >= 0);
ALTER TABLE "attempt_questions" ADD CONSTRAINT "attempt_questions_position_check" CHECK ("position" >= 1);
