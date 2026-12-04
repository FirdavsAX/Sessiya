// Client-side calls to the admin API (/api/admin/*), same origin via the rewrite.

export type University = { id: string; slug: string; name: string; city: string; isActive: boolean };
export type Term = { id: string; course: number; semester: number; isActive: boolean };
export type Program = { id: string; name: string; isActive: boolean; terms: Term[] };

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const MESSAGES: Record<number, string> = {
  400: "Ma'lumot noto'g'ri to'ldirilgan",
  403: "Bu bo'lim faqat adminlar uchun",
  404: 'Topilmadi. Sahifani yangilang',
  409: 'Bunday yozuv allaqachon bor',
};

/** Calls the admin API and turns failures into a short Uzbek message for the form. */
export async function adminApi<T>(path: string, method = 'GET', body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/admin${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return { ok: true, data: (await res.json()) as T };
    return { ok: false, error: MESSAGES[res.status] ?? "Xatolik yuz berdi. Qayta urinib ko'ring" };
  } catch {
    return { ok: false, error: "Tarmoq xatosi. Qayta urinib ko'ring" };
  }
}

/** URL-friendly slug from a name: "Toshkent davlat …" → "toshkent-davlat-…" (apostrophes dropped). */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/['ʻʼ‘’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

export const termLabel = (t: Pick<Term, 'course' | 'semester'>) => `${t.course}-kurs ${t.semester}-semestr`;
