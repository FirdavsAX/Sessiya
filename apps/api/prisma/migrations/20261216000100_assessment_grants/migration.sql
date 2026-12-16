-- Assessment grants (D131): which teacher may run Assessments in which subject
-- AlterEnum


ALTER TYPE "AdminActionType" ADD VALUE 'ASSIGN_ASSESSMENT_SUBJECT';
ALTER TYPE "AdminActionType" ADD VALUE 'UNASSIGN_ASSESSMENT_SUBJECT';

-- CreateTable
CREATE TABLE "assessment_grants" (
    "teacher_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "assigned_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_grants_pkey" PRIMARY KEY ("teacher_id","subject_id")
);

-- CreateIndex
CREATE INDEX "assessment_grants_subject_id_idx" ON "assessment_grants"("subject_id");

-- AddForeignKey
ALTER TABLE "assessment_grants" ADD CONSTRAINT "assessment_grants_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_grants" ADD CONSTRAINT "assessment_grants_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_grants" ADD CONSTRAINT "assessment_grants_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

