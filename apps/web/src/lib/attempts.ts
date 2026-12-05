export type AttemptMode = 'ALL_QUESTIONS' | 'PRACTICE' | 'SHADOW' | 'ENDLESS' | 'EXAM_SIMULATION';

export type AttemptQuestion = {
  position: number;
  questionId: string;
  number: number;
  topic: string | null;
  type: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE';
  text: string;
  /** How many options the student picks */
  correctCount: number;
  options: { id: string; text: string }[];
  selectedOptionIds: string[];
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
  totalQuestions: number;
  questions: AttemptQuestion[];
};

export const MODE_LABEL: Record<AttemptMode, string> = {
  EXAM_SIMULATION: 'Imtihon',
  PRACTICE: 'Practice',
  SHADOW: 'Qayta ishlash',
  ALL_QUESTIONS: 'Barcha savollar',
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
