-- Practice keeps a summary, not a history (D100): attempts finished, their scores
-- added up and the latest one. Older attempts are deleted when the next one
-- finishes; nothing is deleted here.
-- CreateTable
CREATE TABLE "practice_summaries" (
    "user_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "attempts_count" INTEGER NOT NULL,
    "total_score" DECIMAL(12,2) NOT NULL,
    "last_attempt_id" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "practice_summaries_pkey" PRIMARY KEY ("user_id","subject_id")
);
-- CreateIndex
CREATE UNIQUE INDEX "practice_summaries_last_attempt_id_key" ON "practice_summaries"("last_attempt_id");
-- AddForeignKey
ALTER TABLE "practice_summaries" ADD CONSTRAINT "practice_summaries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "practice_summaries" ADD CONSTRAINT "practice_summaries_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "practice_summaries" ADD CONSTRAINT "practice_summaries_last_attempt_id_fkey" FOREIGN KEY ("last_attempt_id") REFERENCES "test_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing students start from what is stored: finished Practice and Shadow
-- attempts, the latest one last.
INSERT INTO "practice_summaries" ("user_id", "subject_id", "attempts_count", "total_score", "last_attempt_id", "updated_at")
SELECT t.user_id, t.subject_id, t.n, t.total, t.last_id, NOW()
FROM (
  SELECT
    user_id,
    subject_id,
    COUNT(*) OVER w AS n,
    COALESCE(SUM(score) OVER w, 0) AS total,
    id AS last_id,
    ROW_NUMBER() OVER (PARTITION BY user_id, subject_id ORDER BY finished_at DESC NULLS LAST, started_at DESC) AS rn
  FROM "test_attempts"
  WHERE mode IN ('PRACTICE', 'SHADOW') AND status = 'COMPLETED'
  WINDOW w AS (PARTITION BY user_id, subject_id)
) t
WHERE t.rn = 1;

-- A Shadow may repeat a Shadow now (D100), and the attempt it repeats is
-- deleted when it finishes: only the link goes.
ALTER TABLE "test_attempts" DROP CONSTRAINT "test_attempts_source_attempt_id_fkey";
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_source_attempt_id_fkey" FOREIGN KEY ("source_attempt_id") REFERENCES "test_attempts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
