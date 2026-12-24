-- Ranking inside one assessment, chosen by its organiser (D139). Off for existing ones.
-- AlterTable
ALTER TABLE "assessments" ADD COLUMN     "ranking_enabled" BOOLEAN NOT NULL DEFAULT false;
