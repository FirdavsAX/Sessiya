-- Images sent with a teacher's file: name in the file → question_images.id (D143)
ALTER TABLE "question_submissions" ADD COLUMN     "images" JSONB NOT NULL DEFAULT '{}';
