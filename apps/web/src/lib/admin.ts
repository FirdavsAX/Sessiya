// Client-side calls to the admin API (/api/admin/*), same origin via the rewrite.

import type { Area, ImageView, QuestionType } from "./hotspot";

export type University = {
  id: string;
  slug: string;
  name: string;
  city: string;
  /** D119: chosen when created, never changed */
  kind: "UNIVERSITY" | "SCHOOL";
  isActive: boolean;
};
export type Term = {
  id: string;
  course: number;
  semester: number;
  isActive: boolean;
  subjectCount: number;
};
export type Program = {
  id: string;
  name: string;
  isActive: boolean;
  terms: Term[];
};

/** Editable by the admin. Total points and pass percent are derived by the backend (D85). */
export type SubjectSettings = {
  examQuestionCount: number;
  examTimeLimitMinutes: number;
  examMaxMultipleChoice: number;
  freeSampleCount: number;
};
export type Subject = SubjectSettings & {
  examTotalPoints: number;
  examPassPercent: number;
  id: string;
  programTermId: string;
  name: string;
  code: string | null;
  description: string | null;
  /** Whole so'm */
  priceAmount: number;
  isPublished: boolean;
  /** Archived: closed for students and read-only until restored */
  archivedAt: string | null;
  /** Published questions; publishing needs at least examQuestionCount (D69) */
  questionCount: number;
};
/** A row of the subjects archive. */
export type ArchivedSubject = {
  id: string;
  name: string;
  code: string | null;
  priceAmount: number;
  place: string;
  archivedAt: string;
  questionCount: number;
};
/** A permanent delete: removed, or hidden for good because history needs it. */
export type Deleted = { id: string; removed: boolean };
export type SubjectDetail = Subject & {
  term: {
    id: string;
    course: number;
    semester: number;
    program: { id: string; name: string };
  };
  university: { id: string; name: string; kind: "UNIVERSITY" | "SCHOOL" };
};

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number };

const MESSAGES: Record<number, string> = {
  400: "Ma'lumot noto'g'ri to'ldirilgan",
  403: "Bu bo'lim faqat adminlar uchun",
  404: "Topilmadi. Sahifani yangilang",
  409: "Bunday yozuv allaqachon bor",
};

/** Calls the admin API and turns failures into a short Uzbek message for the form. */
export function adminApi<T>(path: string, method = "GET", body?: unknown): Promise<Result<T>> {
  return callApi<T>(`/api/admin${path}`, method, body);
}

/** The agent panel's API (D104); same error handling as adminApi. */
export function agentApi<T>(path: string, method = "GET", body?: unknown): Promise<Result<T>> {
  return callApi<T>(`/api/agent${path}`, method, body);
}

async function callApi<T>(url: string, method: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers:
        body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return { ok: true, data: await readBody<T>(res) };
    return {
      ok: false,
      status: res.status,
      error: MESSAGES[res.status] ?? "Xatolik yuz berdi. Qayta urinib ko'ring",
    };
  } catch {
    return { ok: false, error: "Tarmoq xatosi. Qayta urinib ko'ring" };
  }
}

/**
 * The body of a success. A 204 (revoking access) has none: reading it as JSON
 * threw, and the form showed a network error although the change was saved.
 */
async function readBody<T>(res: Response): Promise<T> {
  const text = res.status === 204 ? "" : await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Sends a file (multipart) to the admin API; same error handling as adminApi. */
export async function adminUpload<T>(
  path: string,
  form: FormData,
): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/admin${path}`, {
      method: "POST",
      body: form,
    });
    if (res.ok) return { ok: true, data: (await res.json()) as T };
    const error =
      res.status === 413
        ? "Fayl juda katta: ko'pi bilan 10 MB"
        : res.status === 400
          ? "Faylni o'qib bo'lmadi: UTF-8 matn (.txt) yoki .json bo'lishi kerak"
          : (MESSAGES[res.status] ?? "Xatolik yuz berdi. Qayta urinib ko'ring");
    return { ok: false, status: res.status, error };
  } catch {
    return { ok: false, error: "Tarmoq xatosi. Qayta urinib ko'ring" };
  }
}

/** URL-friendly slug from a name: "Toshkent davlat …" → "toshkent-davlat-…" (apostrophes dropped). */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/['ʻʼ‘’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

export const termLabel = (t: Pick<Term, "course" | "semester">) =>
  `${t.course}-kurs ${t.semester}-semestr`;

/** 50000 → "50 000 so'm" */
export const formatPrice = (amount: number) =>
  `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0")} so'm`;

/** Admin link to the subjects of one term, with the filter filled in. */
export const subjectsHref = (q: {
  university: string;
  program: string;
  term: string;
}) => `/admin/subjects?${new URLSearchParams(q).toString()}`;

/** D124: a subject is free (0) or paid with at least 2 000 so'm; the API checks it too. */
export const MIN_PAID_PRICE = 2000;
/** Parses the price input: "" or anything not a whole number is null. */
export const parsePrice = (text: string): number | null =>
  /^\d+$/.test(text) ? Number(text) : null;

export type Role = "STUDENT" | "AGENT" | "TEACHER" | "ADMIN" | "SUPER_ADMIN";
export type AdminUser = {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  role: Role;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
};
export type UserStatus = "ACTIVE" | "BLOCKED" | "DELETED";
export type AdminUserRow = AdminUser & {
  profile: { university: { name: string } } | null;
  _count: { subjectAccess: number };
};

type Person = { id: string; displayName: string } | null;
/** Archived or deleted after the user got it; the user card says so. */
type SubjectRef = { id: string; name: string; archivedAt: string | null; deletedAt: string | null };
export type PurchaseSource = "MANUAL" | "ACTIVATION_CODE";
export type CardPurchase = {
  id: string;
  subject: SubjectRef;
  amount: number;
  source: PurchaseSource;
  status: "PAID" | "REFUNDED";
  paidAt: string;
  note: string | null;
  createdBy: Person;
  refundedAt: string | null;
  refundReason: string | null;
  refundedBy: Person;
};
export type CardAccess = {
  id: string;
  subject: SubjectRef;
  source: "PURCHASE" | "ADMIN_GRANT" | "ACTIVATION_CODE";
  purchaseId: string | null;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
};
export type AdminActionType =
  | "GRANT_ACCESS"
  | "REVOKE_ACCESS"
  | "REFUND"
  | "CREATE_CODES"
  | "REVOKE_CODES"
  | "EXTEND_CODE"
  | "ASSIGN_CODES"
  | "UNASSIGN_CODES"
  | "CANCEL_SALE"
  | "RECORD_HANDOVER"
  | "REVERSE_HANDOVER"
  | "ASSIGN_AGENT_SUBJECT"
  | "UNASSIGN_AGENT_SUBJECT"
  | "ASSIGN_TEACHER_SUBJECT"
  | "UNASSIGN_TEACHER_SUBJECT"
  | "PUBLISH_SUBMISSION"
  | "REJECT_SUBMISSION"
  | "ISSUE_DESKTOP_CODE"
  | "REVOKE_DESKTOP_CODE"
  | "REVOKE_DESKTOP_ACTIVATION"
  | "CHANGE_ROLE"
  | "BLOCK_USER"
  | "UNBLOCK_USER"
  | "DELETE_USER";
export type JournalRow = {
  id: string;
  action: AdminActionType;
  admin: Person;
  note: string | null;
  details: { subjectId?: string; from?: Role; to?: Role } | null;
  createdAt: string;
};
export type UserCard = AdminUser & {
  telegramId: string | null;
  avatarUrl: string | null;
  profile: {
    university: { id: string; name: string; kind: "UNIVERSITY" | "SCHOOL" };
    /** Null for a teacher (D128) */
    programTerm: { course: number; semester: number; program: { id: string; name: string } } | null;
  } | null;
  purchases: CardPurchase[];
  subjectAccess: CardAccess[];
  journal: JournalRow[];
};
export type SubjectOption = {
  id: string;
  name: string;
  code: string | null;
  priceAmount: number;
  place: string;
  /** The subject's university or school (D128 teacher picker) */
  universityId: string;
  /** Free subject (price 0, D124): left out of code and grant pickers */
  isFree: boolean;
};
export type AdminCode = {
  id: string;
  code: string;
  createdAt: string;
  expiresAt: string | null;
  /** The subject's price when the code was made (D103) */
  priceAmount: number;
  redeemedAt: string | null;
  redeemedBy: { id: string; displayName: string; telegramUsername: string | null } | null;
  revokedAt: string | null;
  revokeReason: string | null;
  /** The agent who holds the code now (D104) */
  agent: { id: string; displayName: string } | null;
  /** The live sale, at most one */
  sales: { id: string; source: SaleSource; soldAt: string; note: string | null; cashConfirmedAt: string | null }[];
};
export type SaleSource = "AGENT" | "REDEMPTION";
/** Money of one agent (D107): live sales only. */
export type AgentTotals = {
  soldAmount: number;
  soldCount: number;
  manualCount: number;
  autoCount: number;
  unconfirmedAmount: number;
  unconfirmedCount: number;
  redeemedCount: number;
  handedOver: number;
};
/** GET /admin/agents: agents now, and former agents with sales on record. */
export type AgentRow = AgentTotals & {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  /** Can get codes: an AGENT now, not blocked */
  active: boolean;
  /** Sold minus handed over, all time */
  balance: number;
  unsold: number;
};
export type AgentSummary = AgentTotals & {
  balance: number;
  unsold: number;
  expiredUnsold: number;
  bySubject: { subject: { id: string; name: string }; count: number; amount: number }[];
  byDay: { day: string; count: number; amount: number }[];
};
export type AgentSaleRow = {
  id: string;
  amount: number;
  source: SaleSource;
  soldAt: string;
  note: string | null;
  cashConfirmedAt: string | null;
  redeemedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Masked */
  code: { id: string; code: string };
  subject: { id: string; name: string };
  customer: { displayName: string; telegramUsername: string | null } | null;
};
export type AgentCustomer = {
  id: string;
  redeemedAt: string;
  source: SaleSource;
  subject: { id: string; name: string };
  customer: { id: string; displayName: string; telegramUsername: string | null; university: string | null };
};
export type AgentHandover = {
  id: string;
  /** Negative on a reversing row */
  amount: number;
  receivedAt: string;
  note: string | null;
  reversesId: string | null;
  receivedBy: { id: string; displayName: string };
  reversedBy: { id: string } | null;
};
export type CodeState = "CREATED" | "ASSIGNED" | "SOLD" | "REDEEMED" | "EXPIRED" | "REVOKED";
export type AgentCode = {
  id: string;
  code: string;
  state: CodeState;
  subject: { id: string; name: string };
  priceAmount: number;
  expiresAt: string | null;
  assignedAt: string | null;
  redeemedAt: string | null;
  sale: {
    id: string;
    source: SaleSource;
    amount: number;
    soldAt: string;
    note: string | null;
    cashConfirmedAt: string | null;
    redeemedAt: string | null;
  } | null;
  customer: { displayName: string; telegramUsername: string | null } | null;
};

const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
/** "2026-12-02T14:20" → "2-dekabr" (Tashkent time), with the time when asked: "2-dekabr, 14:20". */
export function formatDate(iso: string, withTime = false): string {
  const d = new Date(new Date(iso).getTime() + 5 * 3600_000);
  const day = `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}`;
  if (!withTime) return day;
  const hm = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return `${day}, ${hm}`;
}
export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "Talaba",
  AGENT: "Agent",
  TEACHER: "O'qituvchi",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super admin",
};

export type QuestionStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
/** An uploaded question picture (D140) */
export type UploadedImage = ImageView & { id: string };
export type AdminQuestion = {
  id: string;
  /** Permanent number in the subject (D70) */
  position: number;
  type: QuestionType;
  status: QuestionStatus;
  text: string;
  image: UploadedImage | null;
  /** HOTSPOT only (D141) */
  areas: Area[] | null;
  explanation: string | null;
  isSample: boolean;
  replacesId: string | null;
  /** The fix that replaced it (D53): such an archived question cannot be restored */
  replacedBy: { id: string } | null;
  createdAt: string;
  /** Who made this version (D108); null on older rows */
  createdBy: { id: string; displayName: string; role: Role } | null;
  /** `prompt`: the left side of a pair, in matching questions (D142) */
  options: { id: string; position: number; text: string; prompt: string | null; isCorrect: boolean }[];
};
/** A subject a teacher writes questions for in Savolchi (D126). */
export type TeacherSubjectRow = {
  subject: { id: string; name: string };
  label: string;
  isSchool: boolean;
  assignedAt: string;
  archived: boolean;
  liveQuestionCount: number;
};
/** A row of the admin "Savolchi" section (D128). */
export type SavolchiTeacherRow = {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  status: string;
  university: { id: string; name: string; kind: "UNIVERSITY" | "SCHOOL" } | null;
  subjectCount: number;
  activeComputers: number;
  liveCode: boolean;
};
/** A teacher who writes questions for one subject (D128). */
export type SubjectTeacherRow = {
  teacher: { id: string; displayName: string; telegramUsername: string | null };
  assignedAt: string;
};
/** One line of "select all": every question the filter matches */
export type QuestionRef = Pick<AdminQuestion, "id" | "status">;
export type QuestionPage = {
  items: AdminQuestion[];
  total: number;
  page: number;
  pageSize: number;
};

export type ImportIssue = { at: number; message: string };
export type ImportPreview = {
  format: "text" | "json";
  valid: number;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  duplicates: { at: number; firstAt: number | null }[];
  questions: {
    at: number;
    type: QuestionType;
    text: string;
    options: number;
    image: ImageView | null;
    duplicate: boolean;
  }[];
};
/** Savolchi setup code and activated PCs of a user (D127). */
export type DesktopAccess = {
  liveCode: {
    hint: string;
    createdAt: string;
    expiresAt: string;
    expired: boolean;
    createdBy: { id: string; displayName: string };
  } | null;
  activations: {
    id: string;
    deviceName: string | null;
    appVersion: string | null;
    createdAt: string;
    lastSeenAt: string | null;
    revokedAt: string | null;
  }[];
};
/** The plain code: only in the answer that issued it. */
export type DesktopCodeIssued = { code: string; hint: string; expiresAt: string; downloadUrl: string | null };
export type DesktopEventPage = {
  items: { type: string; ip: string | null; userAgent: string | null; reason: string | null; createdAt: string }[];
  total: number;
};

/** Teachers' files waiting for review (D126). */
export type SubmissionStatus = "PENDING" | "PUBLISHED" | "PARTIALLY_PUBLISHED" | "REJECTED" | "WITHDRAWN";
export type ReviewDecision = "PUBLISHED" | "SKIPPED_BY_ADMIN" | "SKIPPED_DUPLICATE" | "SKIPPED_ERROR";
export type SubmissionRow = {
  id: string;
  subject: { id: string; name: string; label: string; isSchool: boolean };
  teacher: { id: string; displayName: string; telegramUsername: string | null };
  status: SubmissionStatus;
  title: string | null;
  questionCount: number;
  createdAt: string;
  reviewedAt: string | null;
  withdrawnAt: string | null;
  createdCount: number | null;
  firstNumber: number | null;
  lastNumber: number | null;
};
export type SubmissionDetail = SubmissionRow & {
  note: string | null;
  adminComment: string | null;
  reviewedBy: { id: string; displayName: string | null } | null;
  reviewNotes: { at: number; decision: ReviewDecision; number?: number; comment?: string }[] | null;
  /** The file read again now against the bank; null if the subject was deleted */
  review: {
    valid: number;
    errors: ImportIssue[];
    warnings: ImportIssue[];
    duplicates: { at: number; firstAt: number | null }[];
    questions: {
      at: number;
      type: QuestionType;
      text: string;
      explanation: string | null;
      options: { text: string; prompt?: string; correct: boolean }[];
      image: ImageView | null;
      areas: Area[] | null;
      duplicate: boolean;
      firstAt: number | null;
    }[];
  } | null;
};
export type SubmissionPage = { items: SubmissionRow[]; total: number; page: number; pageSize: number };
export const SUBMISSION_STATUS_LABEL: Record<SubmissionStatus, string> = {
  PENDING: "Kutilmoqda",
  PUBLISHED: "Nashr qilingan",
  PARTIALLY_PUBLISHED: "Qisman nashr",
  REJECTED: "Rad etilgan",
  WITHDRAWN: "Qaytarib olingan",
};

export type ImportResult = {
  created: number;
  skippedErrors: number;
  skippedDuplicates: number;
  firstNumber: number | null;
  lastNumber: number | null;
};
