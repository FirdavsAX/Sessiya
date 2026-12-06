export type AttemptMode = 'PRACTICE' | 'SHADOW' | 'ENDLESS' | 'EXAM_SIMULATION';

export type AttemptQuestion = {
  position: number;
  questionId: string;
  number: number;
  type: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE';
  text: string;
  /** How many options the student picks */
  correctCount: number;
  options: { id: string; text: string }[];
  selectedOptionIds: string[];
  /** Shadow only: what was chosen in the source Practice and when (seconds from its start) */
  original?: { selectedOptionIds: string[]; answeredAtSeconds: number | null };
  /** Practice with instant feedback only: the answer key, checked in the browser (D96, D98) */
  correctOptionIds?: string[];
  explanation?: string | null;
};

/** GET /api/attempts/:id: never contains correct answers. */
export type AttemptView = {
  id: string;
  subjectId: string;
  subjectName: string;
  mode: AttemptMode;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'EXPIRED' | 'ABANDONED';
  startedAt: string;
  deadlineAt: string | null;
  /** Server clock when the attempt was read */
  serverTime: string;
  totalQuestions: number;
  /** Practice: right/wrong and the explanation after each answer (D79) */
  instantFeedback: boolean;
  questions: AttemptQuestion[];
};

/** Right/wrong of one answer, worked out in the browser from the key (D96) */
export type Checked = { correctOptionIds: string[]; isFullyCorrect: boolean; explanation: string | null };

/** GET /api/attempts/:id/result */
export type AttemptResult = {
  id: string;
  mode: AttemptMode;
  status: 'COMPLETED' | 'EXPIRED';
  score: number | null;
  maxScore: number;
  scorePercent: number | null;
  passed: boolean | null;
  pointsAwarded: number;
  /** Exam only: the pass mark the attempt started with */
  passPercent: number | null;
  /** Endless only: answered questions, fully correct ones and the best streak */
  endless: { answered: number; correct: number; bestStreak: number } | null;
  /** Shadow only: the Practice result it repeats, to compare with */
  source: { id: string; startedAt: string; score: number; maxScore: number; scorePercent: number } | null;
  questions: {
    position: number;
    questionId: string;
    number: number;
    selectedOptionIds: string[];
    correctOptionIds: string[];
    score: number | null;
    isFullyCorrect: boolean | null;
    explanation: string | null;
  }[];
};

/** GET /api/subjects/:id/practice */
export type PracticeHistoryItem = {
  id: string;
  startedAt: string;
  totalQuestions: number;
  score: number;
  maxScore: number;
  scorePercent: number;
  isSample: boolean;
};

/** GET /api/subjects/:id/shadow: the one Shadow of a subject (D84) */
export type ShadowOverview = {
  /** Latest finished Practice: the only attempt that can be repeated */
  source: { id: string; startedAt: string; totalQuestions: number; score: number; maxScore: number; scorePercent: number; isSample: boolean } | null;
  inProgressId: string | null;
  result: { id: string; finishedAt: string | null; score: number; maxScore: number; scorePercent: number } | null;
};

export const MODE_LABEL: Record<AttemptMode, string> = {
  EXAM_SIMULATION: 'Imtihon',
  PRACTICE: 'Practice',
  SHADOW: 'Qayta ishlash',
  ENDLESS: 'Endless',
};

/** One saved answer in the browser: what was picked and when (seconds from the start). */
export type Answer = { selected: string[]; at: number };
export type Answers = Record<string, Answer>;

/** Shadow only: the answer given in the original attempt. */
export type OriginalAnswer = { selected: string[]; at: number };

export const mmss = (totalSeconds: number): string => {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Browser key of the unfinished Practice of a subject: its attempt id (D98). */
export const practiceKey = (subjectId: string) => `sessiya:practice:${subjectId}`;
/** Browser key of an attempt's saved answers. */
export const answersKey = (attemptId: string) => `sessiya:attempt:${attemptId}`;
