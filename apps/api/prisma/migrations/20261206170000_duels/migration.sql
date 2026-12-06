-- Duel (#63, docs/10): invitation, fixed 25-question sequence, answers.

-- CreateEnum
CREATE TYPE "DuelStatus" AS ENUM ('WAITING_FOR_OPPONENT', 'READY', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DuelResult" AS ENUM ('PLAYER_ONE_WON', 'PLAYER_TWO_WON', 'DRAW', 'TECHNICAL_DEFEAT');

-- CreateEnum
CREATE TYPE "DuelCancelReason" AS ENUM ('INVITE_EXPIRED', 'READY_TIMEOUT', 'NOT_ENOUGH_QUESTIONS', 'CREATOR_CANCELLED');

-- CreateTable
CREATE TABLE "duels" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_id" UUID NOT NULL,
    "creator_id" UUID NOT NULL,
    "opponent_id" UUID,
    "invite_code" TEXT NOT NULL,
    "invite_expires_at" TIMESTAMP(3) NOT NULL,
    "status" "DuelStatus" NOT NULL DEFAULT 'WAITING_FOR_OPPONENT',
    "joined_at" TIMESTAMP(3),
    "ready_deadline_at" TIMESTAMP(3),
    "creator_ready_at" TIMESTAMP(3),
    "opponent_ready_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "current_position" INTEGER,
    "result" "DuelResult",
    "winner_id" UUID,
    "exited_by_id" UUID,
    "cancel_reason" "DuelCancelReason",
    "creator_correct" INTEGER,
    "opponent_correct" INTEGER,
    "creator_correct_ms" INTEGER,
    "opponent_correct_ms" INTEGER,
    "winner_points" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "duels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duel_questions" (
    "duel_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "question_id" UUID NOT NULL,
    "option_order" UUID[],
    "started_at" TIMESTAMP(3),
    "deadline_at" TIMESTAMP(3),
    "revealed_at" TIMESTAMP(3),

    CONSTRAINT "duel_questions_pkey" PRIMARY KEY ("duel_id","position")
);

-- CreateTable
CREATE TABLE "duel_answers" (
    "duel_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "user_id" UUID NOT NULL,
    "selected_option_ids" UUID[],
    "is_correct" BOOLEAN NOT NULL,
    "response_ms" INTEGER NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "duel_answers_pkey" PRIMARY KEY ("duel_id","position","user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "duels_invite_code_key" ON "duels"("invite_code");

-- CreateIndex
CREATE INDEX "duels_creator_id_created_at_idx" ON "duels"("creator_id", "created_at");

-- CreateIndex
CREATE INDEX "duels_opponent_id_created_at_idx" ON "duels"("opponent_id", "created_at");

-- CreateIndex
CREATE INDEX "duels_status_idx" ON "duels"("status");

-- CreateIndex
CREATE INDEX "duels_winner_id_idx" ON "duels"("winner_id");

-- CreateIndex
CREATE INDEX "duel_questions_question_id_idx" ON "duel_questions"("question_id");

-- CreateIndex
CREATE INDEX "duel_answers_user_id_idx" ON "duel_answers"("user_id");

-- AddForeignKey
ALTER TABLE "duels" ADD CONSTRAINT "duels_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duels" ADD CONSTRAINT "duels_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duels" ADD CONSTRAINT "duels_opponent_id_fkey" FOREIGN KEY ("opponent_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duel_questions" ADD CONSTRAINT "duel_questions_duel_id_fkey" FOREIGN KEY ("duel_id") REFERENCES "duels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duel_questions" ADD CONSTRAINT "duel_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duel_answers" ADD CONSTRAINT "duel_answers_duel_id_fkey" FOREIGN KEY ("duel_id") REFERENCES "duels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duel_answers" ADD CONSTRAINT "duel_answers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A student cannot be their own opponent.
ALTER TABLE "duels" ADD CONSTRAINT "duels_opponent_not_creator" CHECK ("opponent_id" IS NULL OR "opponent_id" <> "creator_id");
