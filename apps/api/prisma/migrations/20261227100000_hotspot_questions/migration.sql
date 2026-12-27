-- HOTSPOT questions (D141): the answer is a point on the picture, right inside
-- one of the question's areas. Existing rows do not change.

-- AlterEnum
ALTER TYPE "QuestionType" ADD VALUE 'HOTSPOT';

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "hotspot_areas" JSONB;

-- AlterTable
ALTER TABLE "attempt_questions" ADD COLUMN     "selected_point" JSONB;

-- AlterTable
ALTER TABLE "assessment_attempt_questions" ADD COLUMN     "correct_areas" JSONB,
ADD COLUMN     "selected_point" JSONB;

-- ── Constraints ──────────────────────────────────────────────────────────────

-- The new enum value cannot be used in the transaction that adds it, so the type is compared as text
ALTER TABLE "questions" ADD CONSTRAINT "questions_hotspot_check"
  CHECK (("type"::text = 'HOTSPOT') = ("hotspot_areas" IS NOT NULL)
         AND ("hotspot_areas" IS NULL
              OR ("image_id" IS NOT NULL AND jsonb_typeof("hotspot_areas") = 'array' AND "hotspot_areas" <> '[]'::jsonb)));

-- As before for questions with options; a hotspot has areas and a point in place of options
ALTER TABLE "assessment_attempt_questions" DROP CONSTRAINT "assessment_attempt_questions_check";
ALTER TABLE "assessment_attempt_questions" ADD CONSTRAINT "assessment_attempt_questions_check"
  CHECK ("position" >= 1
         AND "option_order" IS NOT NULL AND "correct_option_ids" IS NOT NULL AND "selected_option_ids" IS NOT NULL
         AND CASE WHEN "correct_areas" IS NULL
             THEN cardinality("option_order") >= 1
                  AND cardinality("correct_option_ids") >= 1
                  AND "correct_option_ids" <@ "option_order"
                  AND array_remove("selected_option_ids", '00000000-0000-0000-0000-000000000000'::uuid) <@ "option_order"
                  AND cardinality("selected_option_ids") <= cardinality("correct_option_ids")
                  AND "selected_point" IS NULL
             ELSE cardinality("option_order") = 0
                  AND cardinality("correct_option_ids") = 0
                  AND cardinality("selected_option_ids") = 0
             END);

-- ── Assessment snapshot: the areas are frozen with the key ───────────────────

CREATE OR REPLACE FUNCTION assessment_attempt_questions_check_snapshot() RETURNS trigger AS $$
DECLARE
  t assessment_attempts%ROWTYPE;
BEGIN
  SELECT * INTO t FROM assessment_attempts WHERE id = NEW.attempt_id FOR SHARE;
  IF t.status <> 'IN_PROGRESS' OR NEW.position > t.question_count THEN
    RAISE EXCEPTION 'attempt % takes no more questions', NEW.attempt_id USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = t.assessment_id AND question_id = NEW.question_id) THEN
    RAISE EXCEPTION 'question % is not in the assessment', NEW.question_id USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT array_agg(x ORDER BY x) FROM unnest(NEW.option_order) x)
       IS DISTINCT FROM (SELECT array_agg(id ORDER BY id) FROM question_options WHERE question_id = NEW.question_id)
     OR (SELECT array_agg(x ORDER BY x) FROM unnest(NEW.correct_option_ids) x)
       IS DISTINCT FROM (SELECT array_agg(id ORDER BY id) FROM question_options WHERE question_id = NEW.question_id AND is_correct)
     OR NEW.correct_areas IS DISTINCT FROM (SELECT hotspot_areas FROM questions WHERE id = NEW.question_id) THEN
    RAISE EXCEPTION 'snapshot of question % does not match it', NEW.question_id USING ERRCODE = 'check_violation';
  END IF;
  IF cardinality(NEW.selected_option_ids) > 0 OR NEW.selected_point IS NOT NULL OR NEW.answered_at IS NOT NULL THEN
    RAISE EXCEPTION 'a snapshot starts unanswered' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION assessment_attempt_questions_answer() RETURNS trigger AS $$
DECLARE
  t assessment_attempts%ROWTYPE;
BEGIN
  IF NEW.attempt_id <> OLD.attempt_id OR NEW.position <> OLD.position OR NEW.question_id <> OLD.question_id
     OR NEW.option_order <> OLD.option_order OR NEW.correct_option_ids <> OLD.correct_option_ids
     OR NEW.correct_areas IS DISTINCT FROM OLD.correct_areas THEN
    RAISE EXCEPTION 'the attempt snapshot cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO t FROM assessment_attempts WHERE id = NEW.attempt_id FOR SHARE;
  IF t.status <> 'IN_PROGRESS' OR now() > t.deadline_at + interval '15 seconds' THEN
    RAISE EXCEPTION 'attempt % is closed for answers', NEW.attempt_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
