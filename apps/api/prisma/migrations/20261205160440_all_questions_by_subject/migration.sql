-- D90: no topics in the MVP. All Questions covers the whole subject, so the
-- saved place is one row per student and subject (was: per topic).

-- Keep only the most recently saved place of each student and subject.
DELETE FROM "all_questions_progress" p
USING "all_questions_progress" newer
WHERE p."user_id" = newer."user_id"
  AND p."subject_id" = newer."subject_id"
  AND (p."updated_at", p."topic_id") < (newer."updated_at", newer."topic_id");

-- DropForeignKey
ALTER TABLE "all_questions_progress" DROP CONSTRAINT "all_questions_progress_topic_id_fkey";

-- AlterTable
ALTER TABLE "all_questions_progress" DROP CONSTRAINT "all_questions_progress_pkey",
DROP COLUMN "topic_id",
ADD CONSTRAINT "all_questions_progress_pkey" PRIMARY KEY ("user_id", "subject_id");

-- AddForeignKey
ALTER TABLE "all_questions_progress" ADD CONSTRAINT "all_questions_progress_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
