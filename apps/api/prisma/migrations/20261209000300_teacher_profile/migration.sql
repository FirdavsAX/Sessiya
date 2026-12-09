-- D128: a teacher's profile names only the university or school
ALTER TABLE "student_profiles" ALTER COLUMN "program_term_id" DROP NOT NULL;
