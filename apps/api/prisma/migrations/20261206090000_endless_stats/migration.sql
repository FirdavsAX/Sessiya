-- Endless keeps only its final statistics (D99): all answers, correct ones.
-- best_streak already exists. Older Endless attempts keep NULL here and are
-- still counted from attempt_questions.
ALTER TABLE "test_attempts" ADD COLUMN "endless_answered" INTEGER,
ADD COLUMN "endless_correct" INTEGER;
