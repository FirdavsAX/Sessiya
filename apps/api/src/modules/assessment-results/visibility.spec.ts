import { describe, expect, it } from 'vitest';
import { ANSWER_KEY_DELAY_MS, participantDisclosure, type VisibilityAssessment } from './visibility.js';

const startsAt = new Date('2026-12-20T09:00:00Z');
const endsAt = new Date('2026-12-20T11:00:00Z');
const during = new Date('2026-12-20T10:00:00Z');
const justAfterEnd = new Date(endsAt.getTime() + 1000);
const later = new Date(endsAt.getTime() + ANSWER_KEY_DELAY_MS);

const a = (over: Partial<VisibilityAssessment> = {}): VisibilityAssessment => ({
  status: 'IN_PROGRESS',
  startsAt,
  endsAt,
  resultVisibility: 'ON_FINISH',
  answerVisibility: 'AFTER_END',
  ...over,
});

describe('participantDisclosure', () => {
  it('shows nothing while the attempt runs or before grading', () => {
    expect(participantDisclosure(a(), 'IN_PROGRESS', false, during)).toMatchObject({ result: false, answers: false });
    expect(participantDisclosure(a(), null, false, later)).toMatchObject({ result: false, answers: false });
    expect(participantDisclosure(a(), 'SUBMITTED', false, during)).toMatchObject({ result: false });
  });

  it('ON_FINISH shows the score at once but never the key during the assessment', () => {
    const d = participantDisclosure(a(), 'SUBMITTED', true, during);
    expect(d).toMatchObject({ result: true, answers: false, answersAvailableAt: later });
  });

  it('keeps the key closed right at the end, opens it after the margin', () => {
    expect(participantDisclosure(a(), 'EXPIRED', true, justAfterEnd).answers).toBe(false);
    expect(participantDisclosure(a(), 'EXPIRED', true, later).answers).toBe(true);
  });

  it('AFTER_END waits for the end for the score', () => {
    const d = participantDisclosure(a({ resultVisibility: 'AFTER_END' }), 'SUBMITTED', true, during);
    expect(d).toMatchObject({ result: false, resultAvailableAt: endsAt });
    expect(participantDisclosure(a({ resultVisibility: 'AFTER_END' }), 'SUBMITTED', true, justAfterEnd).result).toBe(true);
  });

  it('HIDDEN shows neither score nor key', () => {
    const d = participantDisclosure(a({ resultVisibility: 'HIDDEN' }), 'SUBMITTED', true, later);
    expect(d).toEqual({ result: false, answers: false, resultAvailableAt: null, answersAvailableAt: null });
  });

  it('answer HIDDEN never shows the key', () => {
    expect(participantDisclosure(a({ answerVisibility: 'HIDDEN' }), 'SUBMITTED', true, later)).toMatchObject({
      result: true,
      answers: false,
      answersAvailableAt: null,
    });
  });

  it('a cancelled assessment never shows the key', () => {
    const d = participantDisclosure(a({ status: 'CANCELLED' }), 'SUBMITTED', true, later);
    expect(d).toMatchObject({ result: true, answers: false });
  });
});
