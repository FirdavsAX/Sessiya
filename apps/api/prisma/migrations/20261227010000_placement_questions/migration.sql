-- Matching and ordering questions (D142). Both keep every option as correct:
-- its position is the right place. An answer is option ids by place.

-- AlterEnum
ALTER TYPE "QuestionType" ADD VALUE 'MATCHING';
ALTER TYPE "QuestionType" ADD VALUE 'ORDERING';

-- AlterTable
ALTER TABLE "question_options" ADD COLUMN "prompt" TEXT;

-- A place left empty is stored as the nil UUID, which is no option
ALTER TABLE "assessment_attempt_questions" DROP CONSTRAINT "assessment_attempt_questions_check";
ALTER TABLE "assessment_attempt_questions" ADD CONSTRAINT "assessment_attempt_questions_check"
  CHECK ("position" >= 1
         AND "option_order" IS NOT NULL AND cardinality("option_order") >= 1
         AND "correct_option_ids" IS NOT NULL AND cardinality("correct_option_ids") >= 1
         AND "correct_option_ids" <@ "option_order"
         AND "selected_option_ids" IS NOT NULL
         AND array_remove("selected_option_ids", '00000000-0000-0000-0000-000000000000'::uuid) <@ "option_order"
         AND cardinality("selected_option_ids") <= cardinality("correct_option_ids"));
