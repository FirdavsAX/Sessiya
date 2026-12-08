-- AlterTable: Endless serves its questions in batches (D116); the time a question was served paces the next batch
ALTER TABLE "attempt_questions" ADD COLUMN     "served_at" TIMESTAMP(3);
