// The participant's side of Assessments (D133–D135): joining, the attempt and the
// result. Types follow the API; the backend decides time, answers and grading.

import type { ImageView, Point, QuestionType } from './hotspot';
import type { AttemptStatus, Grading, ResultQuestion, ResultSummary, AssessmentStatus } from './organizer';

/** What a participant may see of an assessment: never its codes. */
export type AssessmentPreview = {
  id: string;
  title: string;
  description: string | null;
  subject: { id: string; name: string };
  questionCount: number;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  status: AssessmentStatus;
};

export type Participation = {
  id: string;
  joinedAt: string;
  startedAt: string;
  deadlineAt: string;
  /** WAITING before the start, ACTIVE while the participant's time runs, TIME_UP after */
  state: 'WAITING' | 'ACTIVE' | 'TIME_UP';
  allottedSeconds: number;
  remainingSeconds: number;
  assessment: AssessmentPreview;
};

export type LookupResult = { assessment: AssessmentPreview; participation: Participation | null };

export type AttemptQuestion = {
  position: number;
  questionId: string;
  number: number;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  /** How many options to pick: not which (D27) */
  correctCount: number;
  /** Matching only: the left sides, one for each place (D142) */
  prompts?: string[];
  options: { id: string; text: string }[];
  selectedOptionIds: string[];
  /** HOTSPOT: where the marker was put (D141) */
  selectedPoint: Point | null;
  answeredAt: string | null;
};

export type AssessmentAttempt = {
  id: string;
  assessment: { id: string; title: string; subjectName: string };
  status: AttemptStatus;
  startedAt: string;
  deadlineAt: string;
  finishedAt: string | null;
  serverTime: string;
  remainingSeconds: number;
  questionCount: number;
  answeredCount: number;
  questions: AttemptQuestion[];
};

export type SavedAnswer = {
  questionId: string;
  selectedOptionIds: string[];
  selectedPoint: Point | null;
  answeredAt: string;
  serverTime: string;
  remainingSeconds: number;
};

export type Disclosure = { result: boolean; answers: boolean; resultAvailableAt: string | null; answersAvailableAt: string | null };

export type MyResult = {
  assessment: Grading & {
    id: string;
    title: string;
    subject: { id: string; name: string };
    status: AssessmentStatus;
    startsAt: string;
    endsAt: string;
  };
  attempt: { status: AttemptStatus; startedAt: string; deadlineAt: string; finishedAt: string | null } | null;
  disclosure: Disclosure;
  /** Null: no ranking here (D139) */
  ranking: { open: boolean; availableAt: string | null } | null;
  result: ResultSummary | null;
  questions: ResultQuestion[] | null;
};

export type RankingRow = { position: number; name: string; photo: string | null; score: number; scorePercent: number };
/** The places inside one assessment, and the caller's own row. */
export type RankingView = { items: RankingRow[]; total: number; page: number; limit: number; me: RankingRow | null };

/** Error of a participant call: the HTTP status and the API's code, when there was an answer. */
export type CallError = { status: number | null; code: string | null; retryAfterSeconds?: number };

export type Call<T> = { ok: true; status: number; data: T } | ({ ok: false } & CallError);

/** Same-origin API call that keeps the status and code, so each screen picks its own words. */
export async function call<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<Call<T>> {
  try {
    const res = await fetch(`/api${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const data = text ? (JSON.parse(text) as unknown) : undefined;
    if (res.ok) return { ok: true, status: res.status, data: data as T };
    const d = (data ?? {}) as { code?: string; retryAfterSeconds?: number };
    return { ok: false, status: res.status, code: d.code ?? null, retryAfterSeconds: d.retryAfterSeconds };
  } catch {
    return { ok: false, status: null, code: null };
  }
}

/** Uzbek message for a failed participant call. */
export function participantError(e: CallError): string {
  if (e.status === null) return "Internet aloqasi yo'q. Tekshirib, qayta urinib ko'ring.";
  switch (e.code) {
    case 'ASSESSMENT_NOT_FOUND':
      return 'Nazorat topilmadi. Havola yoki kirish kodini tekshiring.';
    case 'IDENTITY_CODE_INVALID':
      return "Identity code noto'g'ri. O'qituvchi bergan kodni tekshirib kiriting.";
    case 'TOO_MANY_TRIES': {
      const minutes = Math.max(1, Math.ceil((e.retryAfterSeconds ?? 60) / 60));
      return `Juda ko'p xato urinish. ${minutes} daqiqadan keyin qayta urinib ko'ring.`;
    }
    case 'ASSESSMENT_ENDED':
      return "Nazorat tugagan: endi qo'shilib bo'lmaydi.";
    case 'ASSESSMENT_CANCELLED':
      return 'Nazorat bekor qilingan.';
    case 'ASSESSMENT_UNAVAILABLE':
      return 'Bu nazorat endi mavjud emas.';
    case 'ASSESSMENT_NOT_STARTED':
      return 'Nazorat hali boshlanmagan.';
    case 'TIME_UP':
    case 'ATTEMPT_EXPIRED':
      return 'Vaqtingiz tugagan.';
    case 'ATTEMPT_SUBMITTED':
      return 'Javoblar allaqachon topshirilgan.';
    case 'NOT_A_PARTICIPANT':
      return "Siz bu nazoratga qo'shilmagansiz.";
    case 'NO_QUESTIONS':
      return "Nazoratda savollar yo'q. O'qituvchiga murojaat qiling.";
  }
  if (e.status === 401) return 'Sessiya tugagan. Qayta kiring.';
  if (e.status === 429) return "Juda ko'p so'rov. Birozdan keyin urinib ko'ring.";
  if (e.status === 404) return 'Topilmadi.';
  return "Xatolik yuz berdi. Qayta urinib ko'ring.";
}

/** 5400 → "1 soat 30 daqiqa"; under a minute → "1 daqiqadan kam". */
export function durationText(seconds: number): string {
  const m = Math.ceil(seconds / 60);
  if (seconds < 60) return '1 daqiqadan kam';
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return [h > 0 && `${h} soat`, rest > 0 && `${rest} daqiqa`].filter(Boolean).join(' ');
}

/** Countdown "1:05:09" or "05:09". */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Browser key of answers not yet confirmed by the server, per attempt. */
export const pendingKey = (attemptId: string) => `sessiya:assessment-pending:${attemptId}`;
