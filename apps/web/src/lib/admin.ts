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
