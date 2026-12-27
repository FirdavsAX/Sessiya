import { countRight, isPlacement } from './placement';
import { hits, type Area, type ImageView, type Point, type QuestionType } from './hotspot';

export type AttemptMode = 'PRACTICE' | 'SHADOW' | 'ENDLESS' | 'EXAM_SIMULATION';

export type AttemptQuestion = {
  position: number;
  questionId: string;
  number: number;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  /** How many options the student picks */
  correctCount: number;
  /** Matching only: the left sides, one for each place (D142) */
  prompts?: string[];
  options: { id: string; text: string }[];
  selectedOptionIds: string[];
  /** HOTSPOT: where the marker was put (D141) */
  selectedPoint: Point | null;
  /** Shadow only: what was chosen in the attempt it repeats; a reminder, never preselected (D100) */
  original?: { selectedOptionIds: string[]; selectedPoint: Point | null };
  /** Practice with instant feedback only: the answer key, checked in the browser (D96, D98). Never in a Shadow (D100) */
  correctOptionIds?: string[];
  /** HOTSPOT: the areas, sent when correctOptionIds is (D141) */
  correctAreas?: Area[] | null;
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
    selectedPoint: Point | null;
    correctAreas: Area[] | null;
    score: number | null;
    isFullyCorrect: boolean | null;
    explanation: string | null;
  }[];
};

/** GET /api/subjects/:id/practice: a summary, not a history (D100) */
export type PracticeSummary = {
  /** Finished Practice and Shadow attempts */
  attempts: number;
  /** Their scores added up */
  totalScore: number;
  /** The latest finished Practice or Shadow */
  last: {
    id: string;
    mode: 'PRACTICE' | 'SHADOW';
    finishedAt: string | null;
    totalQuestions: number;
    score: number;
    maxScore: number;
    scorePercent: number;
    isSample: boolean;
    fullyCorrect: number;
    partial: number;
    wrong: number;
  } | null;
};

/** GET /api/subjects/:id/shadow: what "Qayta ishlash" repeats (D84, D100) */
export type ShadowOverview = {
  /** Latest finished Practice or Shadow: the only attempt that can be repeated */
  source: { id: string; startedAt: string; totalQuestions: number; score: number; maxScore: number; scorePercent: number; isSample: boolean } | null;
  inProgressId: string | null;
};

export const MODE_LABEL: Record<AttemptMode, string> = {
  EXAM_SIMULATION: 'Imtihon',
  PRACTICE: 'Mashq',
  SHADOW: 'Qayta ishlash',
  ENDLESS: 'Uzluksiz mashq',
};

/** Choices of one question, kept in the browser until finish (D95). Older drafts may still carry an `at` field; it is ignored. */
export type Answer = {
  selected: string[];
  /** HOTSPOT: where the marker is (D141) */
  point?: Point | null;
  /** HOTSPOT, matching and ordering in a Practice: "Tekshirish" was pressed; such an answer cannot tell by itself that it is final */
  checked?: boolean;
};
export type Answers = Record<string, Answer>;

export const isAnswered = (a: Answer | undefined): boolean => !!a && (a.selected.length > 0 || !!a.point);

/** One answer as the API takes it. */
export const answerBody = (questionId: string, a: Answer) => ({ questionId, selectedOptionIds: a.selected, ...(a.point ? { point: a.point } : {}) });

/** Questions the student hands in with "Tekshirish"; a choice question is checked at its last option. */
export const needsCheck = (type: QuestionType): boolean => type === 'HOTSPOT' || isPlacement(type);

/** Is the answer fully right, by the key that came with the question (D96)? The server checks it again. */
export function isRight(q: AttemptQuestion, a: Answer): boolean {
  if (q.type === 'HOTSPOT') return !!a.point && hits(a.point, q.correctAreas ?? []);
  return countRight(q.type, a.selected, q.correctOptionIds ?? []) === q.correctCount;
}

/** Shadow only: the answer given in the attempt it repeats (D100). */
export type OriginalAnswer = { selectedOptionIds: string[]; selectedPoint: Point | null };

export const mmss = (totalSeconds: number): string => {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Browser key of the unfinished Practice of a subject: its attempt id (D98). */
export const practiceKey = (subjectId: string) => `sessiya:practice:${subjectId}`;
/** Browser key of an attempt's saved answers. */
export const answersKey = (attemptId: string) => `sessiya:attempt:${attemptId}`;
