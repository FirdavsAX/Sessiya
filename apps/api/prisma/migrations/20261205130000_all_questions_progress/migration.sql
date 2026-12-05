-- M11 / D39, D90: last viewed question per student and subject
CREATE TABLE "all_questions_progress" (
    "user_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "last_position" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "all_questions_progress_pkey" PRIMARY KEY ("user_id","subject_id")
);

ALTER TABLE "all_questions_progress" ADD CONSTRAINT "all_questions_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "all_questions_progress" ADD CONSTRAINT "all_questions_progress_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
