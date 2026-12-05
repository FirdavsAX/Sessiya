-- M11 / D39: last viewed question per student and topic
CREATE TABLE "all_questions_progress" (
    "user_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "topic_id" UUID NOT NULL,
    "last_position" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "all_questions_progress_pkey" PRIMARY KEY ("user_id","subject_id","topic_id")
);

ALTER TABLE "all_questions_progress" ADD CONSTRAINT "all_questions_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "all_questions_progress" ADD CONSTRAINT "all_questions_progress_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
