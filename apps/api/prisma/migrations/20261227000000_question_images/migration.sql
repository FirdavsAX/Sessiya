-- Question images in R2 and the id a question had in its source file (D140).
-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "image_id" UUID,
ADD COLUMN     "source_id" TEXT;

-- CreateTable
CREATE TABLE "question_images" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sha256" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "question_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "question_images_sha256_key" ON "question_images"("sha256");

-- CreateIndex
CREATE INDEX "questions_image_id_idx" ON "questions"("image_id");

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "question_images"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

