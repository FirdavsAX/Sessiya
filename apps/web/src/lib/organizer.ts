// Client-side calls for Collections (D130) and Assessments (D132, D135) on the
// website: admins and teachers. Same origin through the /api rewrite.

import type { Result } from './admin';
import type { Area, ImageView, Point, QuestionType } from './hotspot';

export type CollectionStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type CollectionPurpose = 'PREPARATION' | 'ASSESSMENT';

export type Collection = {
  id: string;
  title: string;
  description: string | null;
  status: CollectionStatus;
  purposes: CollectionPurpose[];
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  subject: { id: string; name: string; code: string | null };
  createdBy: { id: string; displayName: string; role: string };
  questionCount: number;
};

export type CollectionQuestion = {
  position: number;
  addedAt: string;
  question: { id: string; number: number; type: QuestionType; status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; text: string };
};

export type CollectionDetail = Collection & { questions: CollectionQuestion[] };
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

/** A subject the caller may make collections in. */
export type CollectionSubject = { id: string; name: string; code: string | null; place: string };

/** A published question that can join a collection. */
export type AddableQuestion = { id: string; number: number; type: QuestionType; text: string; image: ImageView | null; prompts?: string[]; options: { id: string; text: string }[] };

export type AssessmentStatus = 'DRAFT' | 'PUBLISHED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

/** One grade: it starts at this share of the total points. */
export type GradeLevel = { label: string; minPercent: number };

/** The organiser's grading rule (D138); locked once the assessment starts. */
export type Grading = {
  totalPoints: number;
  /** Null: no pass mark */
  passPoints: number | null;
  /** Highest first; null: no grades */
  gradeScale: GradeLevel[] | null;
};

export type Assessment = Grading & {
  /** Participants are ranked among themselves after the end (D139) */
  rankingEnabled: boolean;
  id: string;
  title: string;
  description: string | null;
  status: AssessmentStatus;
  questionCount: number;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  accessCode: string;
  /** Last 4 characters of the participant identity code; the code itself is shown once */
  identityCodeHint: string;
  accessLink: string;
  poolSize: number | null;
  publishedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  subject: { id: string; name: string; code: string | null };
  collection: { id: string; title: string; status: CollectionStatus };
  createdBy: { id: string; displayName: string; role: string };
};

/** Create and identity-code renewal: the only answers that carry the code itself. */
export type AssessmentWithIdentityCode = Assessment & { identityCode: string };

/** A published ASSESSMENT collection a new assessment can use. */
export type UsableCollection = {
  id: string;
  title: string;
  subject: { id: string; name: string; code: string | null };
  createdBy: { id: string; displayName: string };
  liveQuestionCount: number;
};

export type ResultVisibility = 'ON_FINISH' | 'AFTER_END' | 'HIDDEN';
export type AnswerVisibility = 'HIDDEN' | 'AFTER_END';
export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED';

export type ResultSummary = {
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  score: number;
  maxScore: number;
  scorePercent: number;
  /** Null: no pass mark (D138) */
  passed: boolean | null;
  /** Null: no grades (D138) */
  grade: string | null;
  gradedAt: string;
};

export type ResultQuestion = {
  position: number;
  questionId: string;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  explanation: string | null;
  /** Matching only: the left sides, one for each place (D142) */
  prompts?: string[];
  options: { id: string; text: string; isCorrect: boolean }[];
  selectedOptionIds: string[];
  correctOptionIds: string[];
  /** HOTSPOT only (D141) */
  selectedPoint: Point | null;
  correctAreas: Area[] | null;
  score: number;
  isCorrect: boolean;
  answered: boolean;
};

export type AttemptInfo = { status: AttemptStatus; startedAt: string; deadlineAt: string; finishedAt: string | null };

export type ReportParticipant = {
  user: { id: string; displayName: string };
  joinedAt: string;
  status: AttemptStatus | 'NOT_STARTED';
  startedAt: string | null;
  finishedAt: string | null;
  result: ResultSummary | null;
  /** Place in the assessment's ranking; null without a result or when it is off */
  position: number | null;
};

export type QuestionPerformance = {
  questionId: string;
  poolPosition: number | null;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  served: number;
  answered: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  averageScore: number;
  correctPercent: number;
  /** Matching and ordering: `picked` counts how often it was put in its right place (D142) */
  options: { id: string; text: string; prompt: string | null; isCorrect: boolean; picked: number }[];
  /** HOTSPOT only: the areas and every marker put (D141) */
  correctAreas: Area[] | null;
  points: Point[];
};

export type AssessmentReport = {
  assessment: {
    id: string;
    title: string;
    subject: { id: string; name: string };
    status: AssessmentStatus;
    startsAt: string;
    endsAt: string;
    questionCount: number;
    durationMinutes: number;
    resultVisibility: ResultVisibility;
    answerVisibility: AnswerVisibility;
    rankingEnabled: boolean;
  };
  counts: {
    participants: number;
    started: number;
    inProgress: number;
    submitted: number;
    expired: number;
    notStarted: number;
    graded: number;
    passed: number | null;
  };
  averageScore: number | null;
  averagePercent: number | null;
  highestPercent: number | null;
  lowestPercent: number | null;
  participants: ReportParticipant[];
  questions: QuestionPerformance[];
};

export type ParticipantResult = {
  assessment: {
    id: string;
    title: string;
    subject: { id: string; name: string };
    status: AssessmentStatus;
    startsAt: string;
    endsAt: string;
  };
  user: { id: string; displayName: string };
  attempt: AttemptInfo | null;
  result: ResultSummary | null;
  questions: ResultQuestion[];
};

/** Messages for the API's stable error codes (D126 style `code` field). */
const CODE_MESSAGES: Record<string, string> = {
  SUBJECT_NOT_ASSIGNED: 'Bu fan sizga biriktirilmagan',
  SUBJECT_ARCHIVED: "Fan arxivlangan: o'zgartirib bo'lmaydi",
  ROLE_NOT_ALLOWED: "Bu bo'lim faqat o'qituvchi va adminlar uchun",
  NOT_A_TEACHER: "Bu bo'lim faqat o'qituvchi va adminlar uchun",
  ASSESSMENT_NOT_AUTHORIZED: "Bu fanda nazorat o'tkazish huquqingiz yo'q. Admin bilan bog'laning",
  COLLECTION_EMPTY: "Nashrdan oldin kamida bitta savol qo'shing",
  COLLECTION_HAS_UNPUBLISHED: "To'plamda nashrdan olingan savollar bor: avval ularni olib tashlang",
  COLLECTION_STATUS: "To'plam holati bu amalga mos emas. Sahifani yangilang",
  QUESTION_ALREADY_IN_COLLECTION: "Bu savol to'plamda allaqachon bor",
  QUESTION_NOT_ADDABLE: "Faqat shu fanning nashr qilingan savollarini qo'shish mumkin",
  ORDER_MISMATCH: "Savollar ro'yxati o'zgargan. Sahifani yangilang",
  COLLECTION_NOT_USABLE: "Faqat nashr qilingan, nazorat uchun mo'ljallangan to'plamdan foydalanish mumkin",
  QUESTION_COUNT_TOO_HIGH: "Savollar soni to'plamdagi savollardan ko'p",
  SCHEDULE_INVALID: "Tugash vaqti boshlanishdan kamida davomiylik qadar keyin bo'lishi kerak",
  GRADING_INVALID: "O'tish bali jami balldan oshmasligi va baholardan biri boshlanadigan joyda bo'lishi kerak",
  SCHEDULE_PASSED: "Tugash vaqti o'tib bo'lgan",
  ASSESSMENT_STATUS: 'Nazorat holati bu amalga mos emas. Sahifani yangilang',
  ASSESSMENT_LOCKED: "Nazorat boshlangan: bu maydonlarni o'zgartirib bo'lmaydi",
};

const STATUS_MESSAGES: Record<number, string> = {
  400: "Ma'lumot noto'g'ri to'ldirilgan",
  401: 'Sessiya tugagan. Qayta kiring',
  403: "Bu amalga ruxsat yo'q",
  404: 'Topilmadi. Sahifani yangilang',
  409: "Holat o'zgargan. Sahifani yangilang",
  429: "Juda ko'p so'rov. Birozdan keyin urinib ko'ring",
  503: "Xizmat sozlanmagan. Admin bilan bog'laning",
};

/** Calls the API and turns a failure into a short Uzbek message, preferring the error code. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<Result<T> & { code?: string }> {
  try {
    const res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = res.status === 204 ? '' : await res.text();
    const data = text ? (JSON.parse(text) as unknown) : undefined;
    if (res.ok) return { ok: true, data: data as T };
    const code = (data as { code?: string } | undefined)?.code;
    return {
      ok: false,
      status: res.status,
      code,
      error: (code && CODE_MESSAGES[code]) ?? STATUS_MESSAGES[res.status] ?? "Xatolik yuz berdi. Qayta urinib ko'ring",
    };
  } catch {
    return { ok: false, error: "Tarmoq xatosi. Internetni tekshirib, qayta urinib ko'ring" };
  }
}

export const COLLECTION_STATUS_LABEL: Record<CollectionStatus, string> = {
  DRAFT: 'Qoralama',
  PUBLISHED: 'Nashr qilingan',
  ARCHIVED: 'Arxivda',
};

export const PURPOSE_LABEL: Record<CollectionPurpose, string> = {
  PREPARATION: 'Tayyorgarlik',
  ASSESSMENT: 'Nazorat',
};

export const ASSESSMENT_STATUS_LABEL: Record<AssessmentStatus, string> = {
  DRAFT: 'Qoralama',
  PUBLISHED: 'Rejalashtirilgan',
  IN_PROGRESS: 'Ketmoqda',
  COMPLETED: 'Tugagan',
  CANCELLED: 'Bekor qilingan',
};

export const ATTEMPT_STATUS_LABEL: Record<AttemptStatus | 'NOT_STARTED', string> = {
  NOT_STARTED: 'Boshlamagan',
  IN_PROGRESS: 'Ishlamoqda',
  SUBMITTED: 'Topshirgan',
  EXPIRED: 'Vaqti tugagan',
};

export const RESULT_VISIBILITY_LABEL: Record<ResultVisibility, string> = {
  ON_FINISH: 'Topshirgandan keyin darhol',
  AFTER_END: 'Nazorat tugagandan keyin',
  HIDDEN: "Ko'rsatilmaydi",
};

export const ANSWER_VISIBILITY_LABEL: Record<AnswerVisibility, string> = {
  HIDDEN: "Ko'rsatilmaydi",
  AFTER_END: 'Nazorat tugagandan keyin',
};

/** "2026-12-20T09:00" (the browser's local time) for a datetime-local input. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local value (browser's local time) as an ISO instant, or null when empty or invalid. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Percent with at most one decimal: 66.67 → "66,7%". */
export const percent = (n: number) => `${(Math.round(n * 10) / 10).toString().replace('.', ',')}%`;

/** "O'tdi · baho 5", or '' when the assessment has neither (D138). */
export const verdict = (r: ResultSummary) =>
  [r.passed !== null && (r.passed ? "O'tdi" : "O'tmadi"), r.grade !== null && `baho ${r.grade}`].filter(Boolean).join(' · ');

/** Score with at most two decimals, Uzbek decimal comma. */
export const score = (n: number) => (Math.round(n * 100) / 100).toString().replace('.', ',');
