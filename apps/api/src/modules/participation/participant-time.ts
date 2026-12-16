/**
 * A participant's own time on an assessment (D133). Everyone gets the
 * assessment's duration from the moment their time starts, but never past the
 * assessment's end: a late joiner gets only what is left. Joining before the
 * start registers the participant; their time starts with the assessment.
 */
export interface Schedule {
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
}

export interface ParticipantTime {
  startedAt: Date;
  deadlineAt: Date;
}

/** The time of someone joining at `joinedAt`, or null when the assessment has ended. */
export function participantTime(schedule: Schedule, joinedAt: Date): ParticipantTime | null {
  if (joinedAt >= schedule.endsAt) return null;
  const startedAt = new Date(Math.max(joinedAt.getTime(), schedule.startsAt.getTime()));
  const full = startedAt.getTime() + schedule.durationMinutes * 60_000;
  return { startedAt, deadlineAt: new Date(Math.min(full, schedule.endsAt.getTime())) };
}

export type ParticipantState = "WAITING" | "ACTIVE" | "TIME_UP";

/** Where the participant is now, and the whole seconds they have left (all of it while waiting). */
export function participantClock(
  time: ParticipantTime,
  now = new Date(),
): { state: ParticipantState; allottedSeconds: number; remainingSeconds: number } {
  const allottedSeconds = Math.floor((time.deadlineAt.getTime() - time.startedAt.getTime()) / 1000);
  if (now < time.startedAt) return { state: "WAITING", allottedSeconds, remainingSeconds: allottedSeconds };
  if (now >= time.deadlineAt) return { state: "TIME_UP", allottedSeconds, remainingSeconds: 0 };
  return { state: "ACTIVE", allottedSeconds, remainingSeconds: Math.floor((time.deadlineAt.getTime() - now.getTime()) / 1000) };
}
