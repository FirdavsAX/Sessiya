-- Assessment participants: one row per user and assessment, written once at join
-- CreateTable
CREATE TABLE "assessment_participants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "assessment_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3) NOT NULL,
    "deadline_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessment_participants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assessment_participants_user_id_idx" ON "assessment_participants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_participants_assessment_id_user_id_key" ON "assessment_participants"("assessment_id", "user_id");

-- AddForeignKey
ALTER TABLE "assessment_participants" ADD CONSTRAINT "assessment_participants_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_participants" ADD CONSTRAINT "assessment_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A participant's own time: starts no earlier than joining, ends after it starts
ALTER TABLE "assessment_participants" ADD CONSTRAINT "assessment_participants_time_check"
  CHECK ("started_at" >= "joined_at" AND "deadline_at" > "started_at");

-- The database enforces the join rules too: only a published (not draft or
-- cancelled) assessment, only before its end, and the participant's time is
-- exactly what the schedule allows (late joiners get only what is left).
CREATE FUNCTION assessment_participants_check_join() RETURNS trigger AS $$
DECLARE
  a assessments%ROWTYPE;
BEGIN
  SELECT * INTO a FROM assessments WHERE id = NEW.assessment_id FOR SHARE;
  IF a.status IN ('DRAFT', 'CANCELLED') THEN
    RAISE EXCEPTION 'assessment % is not open for joining', NEW.assessment_id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.joined_at >= a.ends_at THEN
    RAISE EXCEPTION 'assessment % has ended', NEW.assessment_id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.started_at <> GREATEST(NEW.joined_at, a.starts_at)
     OR NEW.deadline_at <> LEAST(GREATEST(NEW.joined_at, a.starts_at) + make_interval(mins => a.duration_minutes), a.ends_at) THEN
    RAISE EXCEPTION 'participant time does not match the schedule of assessment %', NEW.assessment_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_participants_check_join
  BEFORE INSERT ON "assessment_participants"
  FOR EACH ROW EXECUTE FUNCTION assessment_participants_check_join();

-- Written once: who joined, when, and how much time they have never change
CREATE FUNCTION assessment_participants_freeze() RETURNS trigger AS $$
BEGIN
  IF NEW.assessment_id <> OLD.assessment_id OR NEW.user_id <> OLD.user_id OR NEW.joined_at <> OLD.joined_at
     OR NEW.started_at <> OLD.started_at OR NEW.deadline_at <> OLD.deadline_at THEN
    RAISE EXCEPTION 'assessment participants cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assessment_participants_freeze
  BEFORE UPDATE ON "assessment_participants"
  FOR EACH ROW EXECUTE FUNCTION assessment_participants_freeze();
