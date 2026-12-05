// Exam result of one session, with partial credit (docs/05, docs/08).
// This is NOT competitive points: points are counted separately and only
// from passed exams. Money-like values are kept in hundredths (integers) so
// sums never drift; the public numbers have 2 decimals.

export interface ScoredQuestion {
  /** Number of correct options of the question (>= 1). */
  correctCount: number;
  /** How many of the student's selected options are correct. */
  foundCorrect: number;
}

export interface ScoreConfig {
  /** Total points of a full exam, e.g. 30. */
  totalPoints: number;
  /** Number of questions in the session, e.g. 25. */
  questionCount: number;
  /** Pass threshold in percent, e.g. 70. Only used for exams. */
  passPercent?: number;
}

export interface QuestionResult {
  score: number;
  isFullyCorrect: boolean;
}

export interface SessionResult {
  score: number;
  maxScore: number;
  scorePercent: number;
  /** Only set when `passPercent` is given. */
  passed?: boolean;
  questions: QuestionResult[];
}

const toHundredths = (n: number): number => Math.round(n * 100);
const fromHundredths = (n: number): number => n / 100;

/** What one question is worth: total points / number of questions, 2 decimals. */
export function questionValue(totalPoints: number, questionCount: number): number {
  if (questionCount <= 0) return 0;
  return fromHundredths(toHundredths(totalPoints / questionCount));
}

/**
 * Value × (found correct ÷ all correct). Wrong choices subtract nothing and an
 * unanswered question gives 0. Extra correct picks above the total are ignored.
 */
export function scoreQuestion(q: ScoredQuestion, value: number): QuestionResult {
  if (q.correctCount <= 0 || q.foundCorrect <= 0) return { score: 0, isFullyCorrect: false };
  const found = Math.min(q.foundCorrect, q.correctCount);
  const score = fromHundredths(Math.round((toHundredths(value) * found) / q.correctCount));
  return { score, isFullyCorrect: found === q.correctCount };
}

export function scoreSession(questions: ScoredQuestion[], config: ScoreConfig): SessionResult {
  const value = questionValue(config.totalPoints, config.questionCount);
  const results = questions.map((q) => scoreQuestion(q, value));
  const sum = results.reduce((acc, r) => acc + toHundredths(r.score), 0);
  const maxScore = fromHundredths(toHundredths(value) * config.questionCount);
  const score = fromHundredths(sum);
  const scorePercent = maxScore > 0 ? fromHundredths(Math.round((sum / toHundredths(maxScore)) * 10000)) : 0;
  const result: SessionResult = { score, maxScore, scorePercent, questions: results };
  if (config.passPercent !== undefined) result.passed = scorePercent >= config.passPercent;
  return result;
}

/**
 * Longest run of fully correct answers, in the order the questions were shown.
 * An unanswered question breaks the run.
 */
export function bestStreak(fullyCorrect: (boolean | null)[]): number {
  let best = 0;
  let run = 0;
  for (const ok of fullyCorrect) {
    run = ok ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}
