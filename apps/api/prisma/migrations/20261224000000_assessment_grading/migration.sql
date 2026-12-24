-- The organiser's grading rule (D138): total points, pass mark and grade scale.
-- AlterTable
ALTER TABLE "assessments" ADD COLUMN     "grade_scale" JSONB,
ADD COLUMN     "pass_points" DECIMAL(6,2),
ADD COLUMN     "total_points" DECIMAL(6,2) NOT NULL DEFAULT 100;

-- AlterTable
ALTER TABLE "assessment_results" ADD COLUMN     "grade" TEXT,
ADD COLUMN     "passed" BOOLEAN;

-- AlterTable
ALTER TABLE "assessment_result_questions" ALTER COLUMN "score" SET DATA TYPE DECIMAL(6,2);

-- Existing assessments keep the rule they were made with: one point a question, no pass mark
UPDATE "assessments" SET "total_points" = "question_count";

ALTER TABLE "assessments"
  ADD CONSTRAINT "assessments_grading_check" CHECK (
    "total_points" > 0 AND "total_points" <= 1000
    AND ("pass_points" IS NULL OR ("pass_points" > 0 AND "pass_points" <= "total_points"))
    AND ("grade_scale" IS NULL OR jsonb_typeof("grade_scale") = 'array'));

-- A question is worth total points ÷ questions now, not always one point
ALTER TABLE "assessment_result_questions" DROP CONSTRAINT "assessment_result_questions_score_check";
ALTER TABLE "assessment_result_questions"
  ADD CONSTRAINT "assessment_result_questions_score_check" CHECK (
    "score" >= 0 AND ("answered" OR ("score" = 0 AND NOT "is_correct")));
