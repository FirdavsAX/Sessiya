-- Cleanup after the testing redesign (D101).

-- 1. Practice keeps a summary, not a history (D100): finished Practice and
-- Shadow attempts other than the summary's latest one are no longer shown and
-- are deleted. Their count and scores are already in practice_summaries
-- (20261206120000_practice_summary), so the summary does not change. Only
-- attempts of a student and subject that has a summary are touched; the
-- latest one (last_attempt_id) stays. NOT EXISTS, not NOT IN, so a NULL can
-- never widen the delete. Their attempt_questions go by ON DELETE CASCADE;
-- a Shadow that repeated a deleted attempt keeps its own result and loses
-- only the link (ON DELETE SET NULL).
DELETE FROM "test_attempts" a
WHERE a."mode" IN ('PRACTICE', 'SHADOW')
  AND a."status" = 'COMPLETED'
  AND EXISTS (
    SELECT 1 FROM "practice_summaries" s
    WHERE s."user_id" = a."user_id" AND s."subject_id" = a."subject_id"
  )
  AND NOT EXISTS (
    SELECT 1 FROM "practice_summaries" s
    WHERE s."last_attempt_id" = a."id"
  );

-- 2. All Questions was removed (D97): its last-place table goes. The
-- ALL_QUESTIONS value of "AttemptMode" stays, so the enum is not recreated.
ALTER TABLE "all_questions_progress" DROP CONSTRAINT "all_questions_progress_subject_id_fkey";
ALTER TABLE "all_questions_progress" DROP CONSTRAINT "all_questions_progress_user_id_fkey";
DROP TABLE "all_questions_progress";

-- 3. The time of each answer was only ever written, never read (D100: no
-- times are shown). Its values go with the column, in every mode.
ALTER TABLE "attempt_questions" DROP COLUMN "answered_at_seconds";
