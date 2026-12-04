-- D63: no faculties. Programmes belong to the university; the admin adds each
-- programme's terms ("1-kurs 1-semestr", ...). The profile points at a term.
-- Production had no faculties, programmes or profiles when this was written,
-- so there is no backfill.
-- DropForeignKey
ALTER TABLE "faculties" DROP CONSTRAINT "faculties_university_id_fkey";

-- DropForeignKey
ALTER TABLE "programs" DROP CONSTRAINT "programs_faculty_id_fkey";

-- DropForeignKey
ALTER TABLE "student_profiles" DROP CONSTRAINT "student_profiles_program_id_fkey";

-- DropIndex
DROP INDEX "programs_faculty_id_name_key";

-- AlterTable
ALTER TABLE "programs" DROP COLUMN "faculty_id",
ADD COLUMN     "university_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "student_profiles" DROP COLUMN "course_year",
DROP COLUMN "program_id",
ADD COLUMN     "program_term_id" UUID NOT NULL;

-- DropTable
DROP TABLE "faculties";

-- CreateTable
CREATE TABLE "program_terms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "program_id" UUID NOT NULL,
    "course" INTEGER NOT NULL,
    "semester" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "program_terms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "program_terms_program_id_course_semester_key" ON "program_terms"("program_id", "course", "semester");

-- CreateIndex
CREATE UNIQUE INDEX "programs_university_id_name_key" ON "programs"("university_id", "name");

-- AddForeignKey
ALTER TABLE "programs" ADD CONSTRAINT "programs_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "universities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_terms" ADD CONSTRAINT "program_terms_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "programs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_program_term_id_fkey" FOREIGN KEY ("program_term_id") REFERENCES "program_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Course 1..7 (as before), semester 1..2 within the course
ALTER TABLE "program_terms" ADD CONSTRAINT "program_terms_course_check" CHECK ("course" BETWEEN 1 AND 7);
ALTER TABLE "program_terms" ADD CONSTRAINT "program_terms_semester_check" CHECK ("semester" BETWEEN 1 AND 2);
