// Client-side calls to the admin API (/api/admin/*), same origin via the rewrite.

export type University = {
  id: string;
  slug: string;
  name: string;
  city: string;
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

export type Topic = { id: string; name: string; position: number };
export type SubjectSettings = {
  examQuestionCount: number;
  examTotalPoints: number;
  examPassPercent: number;
  examTimeLimitMinutes: number;
  examMaxMultipleChoice: number;
  freeSampleCount: number;
};
export type Subject = SubjectSettings & {
  id: string;
  programTermId: string;
  name: string;
  code: string | null;
  description: string | null;
  /** Whole so'm */
  priceAmount: number;
  isPublished: boolean;
  topicCount: number;
  /** Published questions; publishing needs at least examQuestionCount (D69) */
  questionCount: number;
};
export type SubjectDetail = Subject & {
  term: {
    id: string;
    course: number;
    semester: number;
    program: { id: string; name: string };
  };
  university: { id: string; name: string };
  topics: Topic[];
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
export async function adminApi<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/admin${path}`, {
      method,
      headers:
        body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return { ok: true, data: (await res.json()) as T };
    return {
      ok: false,
      status: res.status,
      error: MESSAGES[res.status] ?? "Xatolik yuz berdi. Qayta urinib ko'ring",
    };
  } catch {
    return { ok: false, error: "Tarmoq xatosi. Qayta urinib ko'ring" };
  }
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

export type Role = "STUDENT" | "ADMIN" | "SUPER_ADMIN";
export type AdminUser = {
  id: string;
  displayName: string;
  telegramUsername: string | null;
  role: Role;
  createdAt: string;
  lastLoginAt: string | null;
};
export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "Talaba",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super admin",
};

export type QuestionStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type QuestionType = "SINGLE_CHOICE" | "MULTIPLE_CHOICE";
export type AdminQuestion = {
  id: string;
  /** Permanent number in the subject (D70) */
  position: number;
  type: QuestionType;
  status: QuestionStatus;
  text: string;
  explanation: string | null;
  isSample: boolean;
  replacesId: string | null;
  topic: { id: string; name: string } | null;
  options: { id: string; position: number; text: string; isCorrect: boolean }[];
};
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
  newTopics: string[];
  questions: {
    at: number;
    topic: string | null;
    type: QuestionType;
    text: string;
    options: number;
    duplicate: boolean;
  }[];
};
export type ImportResult = {
  created: number;
  skippedErrors: number;
  skippedDuplicates: number;
  firstNumber: number | null;
  lastNumber: number | null;
};
