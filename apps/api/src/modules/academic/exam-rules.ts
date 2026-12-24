// The platform's own grading rule (D26, D83, D85, D138): the only place 1.2 and
// 70% are written. Assessments have their organiser's rule instead
// (assessment-results/grading-policy.ts). One university for now, so these are
// constants, not settings; the backend only checks that the subject's values
// agree with them. A later per-university setting would replace these two.

/** What one question is worth, in points. */
export const QUESTION_VALUE = 1.2;
/** Share of the total needed to pass, in percent. */
export const PASS_PERCENT = 70;

/** Total points of an exam (or Practice, Endless) of `questionCount` questions: count × 1.2, 2 decimals. */
export const examTotalFor = (questionCount: number): number => Math.round(questionCount * QUESTION_VALUE * 100) / 100;
