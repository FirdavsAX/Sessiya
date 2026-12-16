-- Assessment attempts (D134): one per participant, a frozen question snapshot, answers saved as given

-- CreateEnum
CREATE TYPE "AssessmentAttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'EXPIRED');

-- CreateTable
CREATE TABLE "assessment_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "assessment_id" UUID NOT NULL,
    "participant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "AssessmentAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMP(3) NOT NULL,
    "question_count" INTEGER NOT NULL,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "assessment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_attempt_questions" (
    "attempt_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "question_id" UUID NOT NULL,
    "option_order" UUID[],
    "correct_option_ids" UUID[],
    "selected_option_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "answered_at" TIMESTAMP(3),

    CONSTRAINT "assessment_attempt_questions_pkey" PRIMARY KEY ("attempt_id","position")
);

-- CreateIndex
CREATE UNIQUE INDEX "assessment_attempts_participant_id_key" ON "assessment_attempts"("participant_id");

-- CreateIndex
CREATE INDEX "assessment_attempts_user_id_idx" ON "assessment_attempts"("user_id");

-- CreateIndex
CREATE INDEX "assessment_attempts_status_deadline_at_idx" ON "assessment_attempts"("status", "deadline_at");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_attempts_assessment_id_user_id_key" ON "assessment_attempts"("assessment_id", "user_id");

-- CreateIndex
CREATE INDEX "assessment_attempt_questions_question_id_idx" ON "assessment_attempt_questions"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_attempt_questions_attempt_id_question_id_key" ON "assessment_attempt_questions"("attempt_id", "question_id");

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "assessment_participants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempt_questions" ADD CONSTRAINT "assessment_attempt_questions_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempt_questions" ADD CONSTRAINT "assessment_attempt_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Constraints ──────────────────────────────────────────────────────────────

ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_check"
  CHECK ("question_count" BETWEEN 1 AND 500
         AND "deadline_at" > "started_at"
         AND ("status" = 'IN_PROGRESS') = ("finished_at" IS NULL)
         AND ("status" <> 'EXPIRED' OR "finished_at" = "deadline_at"));

ALTER TABLE "assessment_attempt_questions" ADD CONSTRAINT "assessment_attempt_questions_check"
  CHECK ("position" >= 1
         AND "option_order" IS NOT NULL AND cardinality("option_order") >= 1
         AND "correct_option_ids" IS NOT NULL AND cardinality("correct_option_ids") >= 1
         AND "correct_option_ids" <@ "option_order"
         AND "selected_option_ids" IS NOT NULL
         AND "selected_option_ids" <@ "option_order"
         AND cardinality("selected_option_ids") <= cardinality("correct_option_ids"));

-- ── Attempts: one per participant, on the participant's own time ─────────────

-- Starting is checked here too: the attempt belongs to the participant, the
-- assessment is open (not draft or cancelled), the deadline is exactly the
-- participant's (late joiners keep only what was left, D133), and it starts
-- inside the participant's time.
CREATE FUNCTION assessment_attempts_check_start() RETURNS trigger AS $$
DECLARE
  p assessment_participants%ROWTYPE;
  a assessments%ROWTYPE;
BEGIN
  SELECT * INTO p FROM assessment_participants WHERE id = NEW.participant_id FOR SHARE;
  SELECT * INTO a FROM assessments WHERE id = NEW.assessment_id FOR SHARE;
  IF p.assessment_id <> NEW.assessment_id OR p.user_id <> NEW.user_id THEN
    RAISE EXCEPTION 'attempt does not belong to participant %', NEW.participant_id USING ERRCODE = 'check_violation';
  END IF;
  IF a.status IN ('DRAFT', 'CANCELLED') THEN
    RAISE EXCEPTION 'assessment % is not open', NEW.assessment_id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> 'IN_PROGRESS' OR NEW.finished_at IS NOT NULL THEN
    RAISE EXCEPTION 'an attempt starts in progress' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.deadline_at <> p.deadline_at OR NEW.started_at < p.started_at OR NEW.started_at >= p.deadline_at
     OR NEW.started_at < a.starts_at OR NEW.started_at >= a.ends_at THEN
    RAISE EXCEPTION 'attempt time does not match participant %', NEW.participant_id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.question_count > a.question_count THEN
    RAISE EXCEPTION 'too many questions for assessment %', NEW.assessment_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_attempts_check_start
  BEFORE INSERT ON "assessment_attempts"
  FOR EACH ROW EXECUTE FUNCTION assessment_attempts_check_start();

-- Written once, except the one way out: IN_PROGRESS → SUBMITTED or EXPIRED.
-- A submission must come before the deadline (plus 15 seconds for the network);
-- later the attempt can only expire. Other columns (added by grading) are free.
CREATE FUNCTION assessment_attempts_freeze() RETURNS trigger AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.assessment_id <> OLD.assessment_id OR NEW.participant_id <> OLD.participant_id
     OR NEW.user_id <> OLD.user_id OR NEW.started_at <> OLD.started_at OR NEW.deadline_at <> OLD.deadline_at
     OR NEW.question_count <> OLD.question_count THEN
    RAISE EXCEPTION 'assessment attempts cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.finished_at IS DISTINCT FROM OLD.finished_at THEN
    IF OLD.status <> 'IN_PROGRESS' THEN
      RAISE EXCEPTION 'attempt % is already finished', OLD.id USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'SUBMITTED' AND NEW.finished_at > OLD.deadline_at + interval '15 seconds' THEN
      RAISE EXCEPTION 'attempt % ran out of time', OLD.id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_attempts_freeze
  BEFORE UPDATE ON "assessment_attempts"
  FOR EACH ROW EXECUTE FUNCTION assessment_attempts_freeze();

-- ── Snapshot: frozen at start; only the answer changes, while time is left ───

-- Each snapshot row: a question of the assessment's pool, its options exactly
-- (in some order), its key exactly, nothing chosen yet, at most the attempt's
-- number of questions.
CREATE FUNCTION assessment_attempt_questions_check_snapshot() RETURNS trigger AS $$
DECLARE
  t assessment_attempts%ROWTYPE;
BEGIN
  SELECT * INTO t FROM assessment_attempts WHERE id = NEW.attempt_id FOR SHARE;
  IF t.status <> 'IN_PROGRESS' OR NEW.position > t.question_count THEN
    RAISE EXCEPTION 'attempt % takes no more questions', NEW.attempt_id USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = t.assessment_id AND question_id = NEW.question_id) THEN
    RAISE EXCEPTION 'question % is not in the assessment', NEW.question_id USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT array_agg(x ORDER BY x) FROM unnest(NEW.option_order) x)
       IS DISTINCT FROM (SELECT array_agg(id ORDER BY id) FROM question_options WHERE question_id = NEW.question_id)
     OR (SELECT array_agg(x ORDER BY x) FROM unnest(NEW.correct_option_ids) x)
       IS DISTINCT FROM (SELECT array_agg(id ORDER BY id) FROM question_options WHERE question_id = NEW.question_id AND is_correct) THEN
    RAISE EXCEPTION 'snapshot of question % does not match it', NEW.question_id USING ERRCODE = 'check_violation';
  END IF;
  IF cardinality(NEW.selected_option_ids) > 0 OR NEW.answered_at IS NOT NULL THEN
    RAISE EXCEPTION 'a snapshot starts unanswered' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_attempt_questions_check_snapshot
  BEFORE INSERT ON "assessment_attempt_questions"
  FOR EACH ROW EXECUTE FUNCTION assessment_attempt_questions_check_snapshot();

-- The snapshot never changes. The answer changes only while the attempt is in
-- progress and before its deadline (plus 15 seconds for the network); the row
-- lock waits for a submission in flight and then sees it.
CREATE FUNCTION assessment_attempt_questions_answer() RETURNS trigger AS $$
DECLARE
  t assessment_attempts%ROWTYPE;
BEGIN
  IF NEW.attempt_id <> OLD.attempt_id OR NEW.position <> OLD.position OR NEW.question_id <> OLD.question_id
     OR NEW.option_order <> OLD.option_order OR NEW.correct_option_ids <> OLD.correct_option_ids THEN
    RAISE EXCEPTION 'the attempt snapshot cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO t FROM assessment_attempts WHERE id = NEW.attempt_id FOR SHARE;
  IF t.status <> 'IN_PROGRESS' OR now() > t.deadline_at + interval '15 seconds' THEN
    RAISE EXCEPTION 'attempt % is closed for answers', NEW.attempt_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_attempt_questions_answer
  BEFORE UPDATE ON "assessment_attempt_questions"
  FOR EACH ROW EXECUTE FUNCTION assessment_attempt_questions_answer();
