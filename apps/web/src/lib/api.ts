// Server-side calls to the API. Used only from Server Components.
import { cookies } from 'next/headers';

const SESSION_COOKIE = '__Host-sid';
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';

export type Me = {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  avatarUrl: string | null;
  role: 'STUDENT' | 'AGENT' | 'TEACHER' | 'ADMIN' | 'SUPER_ADMIN';
  profileCompleted: boolean;
};

export type Option = { id: string; name: string };

/** University or school (D119). */
export type InstitutionKind = 'UNIVERSITY' | 'SCHOOL';
export type Institution = Option & { city: string; kind: InstitutionKind };

/** GET an API path with the user's session. Null when there is no valid session. */
async function apiGet<T>(path: string): Promise<T | null> {
  const sid = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sid) return null;

  const res = await fetch(`${API_ORIGIN}/api${path}`, {
    headers: { cookie: `${SESSION_COOKIE}=${sid}` },
    cache: 'no-store',
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /api${path} failed: ${res.status}`);
  return (await res.json()) as T;
}

/** The signed-in user, or null when there is no valid session. */
export function getMe(): Promise<Me | null> {
  return apiGet<Me>('/me');
}

export type ProfileView = {
  /** The pupil's school when `kind` is SCHOOL (D121): then `program` is the grade and the term is hidden */
  university: Institution;
  /** Null for a teacher (D128): only the university or school */
  program: Option | null;
  term: { id: string; course: number; semester: number } | null;
};

/** The student's university, programme and term. */
export function getProfile(): Promise<ProfileView | null> {
  return apiGet<ProfileView>('/me/profile');
}

export type PointsView = {
  total: number;
  subjects: { subjectId: string; name: string; code: string | null; points: number; passedExams: number }[];
};

/** Competitive points: total and per subject (D89). */
export async function getPoints(): Promise<PointsView> {
  return (await apiGet<PointsView>('/me/points')) ?? { total: 0, subjects: [] };
}

export type RankingRow = { position: number; name: string; photo: string | null; points: number };
export type RankingView = { items: RankingRow[]; total: number; page: number; limit: number; me: RankingRow | null };

/** University ranking page and the student's own row (D91). */
export async function getRanking(page = 1, limit = 50): Promise<RankingView> {
  return (await apiGet<RankingView>(`/ranking?page=${page}&limit=${limit}`)) ?? { items: [], total: 0, page, limit, me: null };
}

/** One signed-in device of the account, for "Qurilmalarim" (docs/04 §2). */
export type DeviceView = { id: string; device: string; createdAt: string; lastUsedAt: string; current: boolean };

/** The account's active sessions, this device first. */
export async function getDevices(): Promise<DeviceView[]> {
  return (await apiGet<DeviceView[]>('/me/sessions')) ?? [];
}

/** Active universities for the onboarding form. */
export async function getUniversities(): Promise<Institution[]> {
  return (await apiGet<Institution[]>('/universities')) ?? [];
}

import type { SubjectCard, SubjectView } from './subjects';
export type { SubjectCard, SubjectView } from './subjects';

/** Published subjects of the student's university. */
export async function getCatalog(): Promise<SubjectCard[]> {
  return (await apiGet<SubjectCard[]>('/subjects')) ?? [];
}

/** Subjects the student can use now. */
export async function getMySubjects(): Promise<SubjectCard[]> {
  return (await apiGet<SubjectCard[]>('/me/subjects')) ?? [];
}

/** The subject page, or null when the subject is hidden or missing. */
export async function getSubject(id: string): Promise<SubjectView | null> {
  try {
    return await apiGet<SubjectView>(`/subjects/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof Error && /: (400|404)$/.test(e.message)) return null;
    throw e;
  }
}

import type { AttemptResult, AttemptView, PracticeSummary, ShadowOverview } from './attempts';

/** An attempt of the signed-in student, or null when missing. */
export async function getAttempt(id: string): Promise<AttemptView | null> {
  try {
    return await apiGet<AttemptView>(`/attempts/${encodeURIComponent(id)}`);
  } catch (e) {
    // 403: access to the subject closed while the attempt was unfinished
    if (e instanceof Error && /: (400|403|404)$/.test(e.message)) return null;
    throw e;
  }
}

/** Result of a finished attempt, or null when missing or not finished. */
export async function getAttemptResult(id: string): Promise<AttemptResult | null> {
  try {
    return await apiGet<AttemptResult>(`/attempts/${encodeURIComponent(id)}/result`);
  } catch (e) {
    if (e instanceof Error && /: (400|404|409)$/.test(e.message)) return null;
    throw e;
  }
}

const NO_PRACTICE: PracticeSummary = { attempts: 0, totalScore: 0, last: null };

/** Practice of a subject: attempts, total score and the latest result (D100). */
export async function getPracticeSummary(subjectId: string): Promise<PracticeSummary> {
  try {
    return (await apiGet<PracticeSummary>(`/subjects/${encodeURIComponent(subjectId)}/practice`)) ?? NO_PRACTICE;
  } catch {
    return NO_PRACTICE;
  }
}

/** GET /api/subjects/:id/shadow: what "Qayta ishlash" repeats (D84, D100). */
export async function getShadowOverview(subjectId: string): Promise<ShadowOverview> {
  try {
    return (await apiGet<ShadowOverview>(`/subjects/${encodeURIComponent(subjectId)}/shadow`)) ?? { source: null, inProgressId: null };
  } catch {
    return { source: null, inProgressId: null };
  }
}

/** GET /api/subjects/:id/exam: is there an unfinished exam to continue (D86). */
export async function getExamActive(subjectId: string): Promise<boolean> {
  try {
    const r = await apiGet<{ active: { id: string } | null }>(`/subjects/${encodeURIComponent(subjectId)}/exam`);
    return !!r?.active;
  } catch {
    return false;
  }
}

import type { DuelHistoryItem, DuelInvitation, DuelView } from './duel';

/** Null on 400/404: not found, or not one of its players. */
async function apiGetOrNull<T>(path: string): Promise<T | null> {
  try {
    return await apiGet<T>(path);
  } catch (e) {
    if (e instanceof Error && /: (400|404)$/.test(e.message)) return null;
    throw e;
  }
}

/** A Duel the student plays (also the state after a reconnect). */
export function getDuel(id: string): Promise<DuelView | null> {
  return apiGetOrNull<DuelView>(`/duels/${encodeURIComponent(id)}`);
}

/** What an invitation link shows before joining. */
export function getDuelInvitation(code: string): Promise<DuelInvitation | null> {
  return apiGetOrNull<DuelInvitation>(`/duels/invite/${encodeURIComponent(code)}`);
}

/** Subjects the student may open a Duel on: owned and of their university (API decides). */
export async function getDuelSubjects(): Promise<{ id: string; name: string }[]> {
  return (await apiGet<{ id: string; name: string }[]>('/duels/subjects')) ?? [];
}

/** Finished and cancelled Duels, newest first. */
export async function getDuelHistory(): Promise<DuelHistoryItem[]> {
  return (await apiGet<DuelHistoryItem[]>('/duels')) ?? [];
}

/**
 * Where the browser opens the Duel socket: straight to the API, not through
 * the /api rewrite (D52). The same address the rewrite proxies to.
 */
export function duelSocketOrigin(): string {
  return API_ORIGIN;
}
