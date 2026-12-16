import type {
  AssessmentAnswerVisibility,
  AssessmentAttemptStatus,
  AssessmentResultVisibility,
  AssessmentStatus,
} from '../../generated/prisma/client.js';
import { effectiveAssessmentStatus } from '../assessments/assessment-codes.js';

/**
 * What a participant may see of their own finished attempt (D135). Two
 * separate switches: the result (score, counts) and the answer key.
 *
 * - Result: ON_FINISH once their attempt is submitted or expired, AFTER_END
 *   once the assessment has ended (or was cancelled), HIDDEN never (until the
 *   organiser changes it).
 * - Answer key (and which questions were right): only with the result, only
 *   when the organiser chose AFTER_END, and only after the assessment's end
 *   plus a margin, so nobody still answering (late joiners, the answer grace
 *   after a deadline) can receive it. A cancelled assessment never shows it.
 *
 * Organisers (owner teacher, admins) are not limited by this.
 */

/** Answers may still be saved a little after a deadline; the key waits longer than that. */
export const ANSWER_KEY_DELAY_MS = 60_000;

export interface VisibilityAssessment {
  status: AssessmentStatus;
  startsAt: Date;
  endsAt: Date;
  resultVisibility: AssessmentResultVisibility;
  answerVisibility: AssessmentAnswerVisibility;
}

export interface Disclosure {
  result: boolean;
  answers: boolean;
  /** When the hidden part will open by itself, if it will */
  resultAvailableAt: Date | null;
  answersAvailableAt: Date | null;
}

const answerKeyFrom = (a: VisibilityAssessment): Date => new Date(a.endsAt.getTime() + ANSWER_KEY_DELAY_MS);

export function participantDisclosure(
  a: VisibilityAssessment,
  attemptStatus: AssessmentAttemptStatus | null,
  graded: boolean,
  now = new Date(),
): Disclosure {
  const status = effectiveAssessmentStatus(a, now);
  const finished = attemptStatus !== null && attemptStatus !== 'IN_PROGRESS';
  const ended = status === 'COMPLETED' || status === 'CANCELLED';

  let result = false;
  let resultAvailableAt: Date | null = null;
  if (finished && graded) {
    if (a.resultVisibility === 'ON_FINISH') result = true;
    else if (a.resultVisibility === 'AFTER_END') {
      result = ended;
      if (!ended) resultAvailableAt = a.endsAt;
    }
  }

  let answers = false;
  let answersAvailableAt: Date | null = null;
  if (a.answerVisibility === 'AFTER_END' && a.status !== 'CANCELLED' && a.resultVisibility !== 'HIDDEN' && finished) {
    const from = answerKeyFrom(a);
    if (result && now >= from) answers = true;
    else if (now < from) answersAvailableAt = from;
  }
  return { result, answers, resultAvailableAt, answersAvailableAt };
}
