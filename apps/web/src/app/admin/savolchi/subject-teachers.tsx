"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { adminApi, type SavolchiTeacherRow, type SubjectTeacherRow } from "@/lib/admin";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

/**
 * The subject page's side of a Savolchi assignment (D128): teachers who write
 * questions for this subject, added or removed here as on the teacher's card.
 * Teachers of the subject's own university or school are offered first.
 */
export default function SubjectTeachers({
  subjectId,
  universityId,
}: {
  subjectId: string;
  universityId?: string;
}) {
  const [list, setList] = useState<SubjectTeacherRow[] | null>(null);
  const [teachers, setTeachers] = useState<SavolchiTeacherRow[]>([]);
  const [pick, setPick] = useState("");
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    void adminApi<SubjectTeacherRow[]>(`/subjects/${subjectId}/teachers`).then((r) => {
      if (!active) return;
      if (r.ok) setList(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [subjectId, reload]);

  useEffect(() => {
    let active = true;
    void adminApi<SavolchiTeacherRow[]>("/savolchi/teachers").then((r) => {
      if (active && r.ok) setTeachers(r.data);
    });
    return () => {
      active = false;
    };
  }, []);

  async function change(teacherId: string, method: "PUT" | "DELETE") {
    setBusy(true);
    const r = await adminApi(`/teachers/${teacherId}/subjects/${subjectId}`, method);
    setBusy(false);
    if (!r.ok) return setError(r.status === 422 ? "Foydalanuvchi o'qituvchi emas yoki fan arxivda" : r.error);
    setError(null);
    setPick("");
    setReload((n) => n + 1);
  }

  if (!list) return error ? <p className={styles.error}>{error}</p> : <Loading size={32} />;
  const free = teachers.filter(
    (t) =>
      t.status === "ACTIVE" &&
      !list.some((r) => r.teacher.id === t.id) &&
      (all || !universityId || t.university?.id === universityId),
  );

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>Savolchi: savol yozadigan o&apos;qituvchilar</h2>
      <p className={styles.muted}>
        Ular bu fan uchun Asosan Savolchi ilovasida savol yozadi. Fanni sotib olganlar bu ro&apos;yxatga tushmaydi.
      </p>
      {list.length === 0 ? (
        <p className={styles.muted}>O&apos;qituvchi biriktirilmagan.</p>
      ) : (
        <div className={styles.listRows}>
          {list.map((r) => (
            <div key={r.teacher.id} className={`${styles.listRow} ${styles.codeRow}`}>
              <Link href={`/admin/users/${r.teacher.id}`} className={styles.listText}>
                <span className={styles.listTitle}>{r.teacher.displayName}</span>
                {r.teacher.telegramUsername && (
                  <span className={styles.listMeta}>@{r.teacher.telegramUsername}</span>
                )}
              </Link>
              <button
                type="button"
                className={styles.ghost}
                disabled={busy}
                onClick={() => void change(r.teacher.id, "DELETE")}
              >
                Olib tashlash
              </button>
            </div>
          ))}
        </div>
      )}
      <div className={styles.searchRow}>
        <select className={styles.input} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">O&apos;qituvchi tanlang</option>
          {free.map((t) => (
            <option key={t.id} value={t.id}>
              {t.displayName}
              {t.university ? ` — ${t.university.name}` : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles.button}
          disabled={busy || !pick}
          onClick={() => void change(pick, "PUT")}
        >
          Biriktirish
        </button>
        {universityId && (
          <label className={styles.muted}>
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Barcha o&apos;qituvchilar
          </label>
        )}
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </section>
  );
}
