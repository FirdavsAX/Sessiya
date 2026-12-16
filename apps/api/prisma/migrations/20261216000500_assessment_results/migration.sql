-- CreateEnum
CREATE TYPE "AssessmentResultVisibility" AS ENUM ('ON_FINISH', 'AFTER_END', 'HIDDEN');

-- CreateEnum
CREATE TYPE "AssessmentAnswerVisibility" AS ENUM ('HIDDEN', 'AFTER_END');

-- AlterTable
ALTER TABLE "assessments" ADD COLUMN     "answer_visibility" "AssessmentAnswerVisibility" NOT NULL DEFAULT 'HIDDEN',
ADD COLUMN     "result_visibility" "AssessmentResultVisibility" NOT NULL DEFAULT 'ON_FINISH';

-- CreateTable
CREATE TABLE "assessment_results" (
    "attempt_id" UUID NOT NULL,
    "assessment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "total_questions" INTEGER NOT NULL,
    "correct_count" INTEGER NOT NULL,
    "incorrect_count" INTEGER NOT NULL,
    "unanswered_count" INTEGER NOT NULL,
    "score" DECIMAL(6,2) NOT NULL,
    "max_score" DECIMAL(6,2) NOT NULL,
    "score_percent" DECIMAL(5,2) NOT NULL,
    "graded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_results_pkey" PRIMARY KEY ("attempt_id")
);

-- CreateTable
CREATE TABLE "assessment_result_questions" (
    "attempt_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "assessment_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "score" DECIMAL(4,2) NOT NULL,
    "is_correct" BOOLEAN NOT NULL,
    "answered" BOOLEAN NOT NULL,

    CONSTRAINT "assessment_result_questions_pkey" PRIMARY KEY ("attempt_id","position")
);

-- CreateIndex
CREATE INDEX "assessment_results_assessment_id_idx" ON "assessment_results"("assessment_id");

-- CreateIndex
CREATE INDEX "assessment_results_user_id_idx" ON "assessment_results"("user_id");

-- CreateIndex
CREATE INDEX "assessment_result_questions_assessment_id_question_id_idx" ON "assessment_result_questions"("assessment_id", "question_id");

-- CreateIndex
CREATE INDEX "assessment_result_questions_question_id_idx" ON "assessment_result_questions"("question_id");

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_result_questions" ADD CONSTRAINT "assessment_result_questions_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_results"("attempt_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_result_questions" ADD CONSTRAINT "assessment_result_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Consistent numbers (D135)
ALTER TABLE "assessment_results"
  ADD CONSTRAINT "assessment_results_counts_check" CHECK (
    "total_questions" >= 0 AND "correct_count" >= 0 AND "incorrect_count" >= 0 AND "unanswered_count" >= 0
    AND "correct_count" + "incorrect_count" + "unanswered_count" = "total_questions"),
  ADD CONSTRAINT "assessment_results_score_check" CHECK (
    "score" >= 0 AND "score" <= "max_score" AND "score_percent" >= 0 AND "score_percent" <= 100);

ALTER TABLE "assessment_result_questions"
  ADD CONSTRAINT "assessment_result_questions_score_check" CHECK (
    "score" >= 0 AND "score" <= 1 AND ("answered" OR ("score" = 0 AND NOT "is_correct")));

-- A result belongs to a finished attempt of the same assessment and user, and
-- is written once: no UPDATE ever (D135, CLAUDE.md "never edit a finished attempt").
CREATE FUNCTION assessment_results_check_insert() RETURNS trigger AS $$
DECLARE a RECORD;
BEGIN
  SELECT assessment_id, user_id, status INTO a FROM assessment_attempts WHERE id = NEW.attempt_id;
  IF NOT FOUND OR a.status NOT IN ('SUBMITTED', 'EXPIRED') THEN
    RAISE EXCEPTION 'assessment result needs a submitted or expired attempt' USING ERRCODE = 'check_violation';
  END IF;
  IF a.assessment_id <> NEW.assessment_id OR a.user_id <> NEW.user_id THEN
    RAISE EXCEPTION 'assessment result does not match its attempt' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_results_check_insert BEFORE INSERT ON "assessment_results"
  FOR EACH ROW EXECUTE FUNCTION assessment_results_check_insert();

CREATE FUNCTION assessment_results_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'assessment results are never changed' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_results_immutable BEFORE UPDATE ON "assessment_results"
  FOR EACH ROW EXECUTE FUNCTION assessment_results_immutable();
CREATE TRIGGER assessment_result_questions_immutable BEFORE UPDATE ON "assessment_result_questions"
  FOR EACH ROW EXECUTE FUNCTION assessment_results_immutable();
