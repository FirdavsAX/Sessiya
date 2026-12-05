-- D85: total = questions × 1.2, so it can have a fraction (26 questions → 31.2)
ALTER TABLE "subjects" ALTER COLUMN "exam_total_points" TYPE DECIMAL(5,2);
ALTER TABLE "subjects" ALTER COLUMN "exam_total_points" SET DEFAULT 30;
UPDATE "subjects" SET "exam_total_points" = ROUND("exam_question_count" * 1.2, 2), "exam_pass_percent" = 70;
