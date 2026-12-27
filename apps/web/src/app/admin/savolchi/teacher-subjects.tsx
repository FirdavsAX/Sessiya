"use client";


import { useEffect, useState } from "react";
import { adminApi, type SubjectOption, type TeacherSubjectRow } from "@/lib/admin";
import { Select } from "../select";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

const GONE = "Foydalanuvchi endi o'qituvchi emas yoki fan arxivda";

/**
 * Subjects a teacher writes questions for in Asosan Savolchi (D126). This is
 * the Savolchi right only: buying or being given a subject to take tests is
 * separate (D128). The picker shows the teacher's own university or school
 * first; "Barcha fanlar" lifts that filter. Changes work at once and are
 * written to the journal by the API.
 */
export default function TeacherSubjects({
  userId,
  universityId,
  canAdd,
}: {
  userId: string;
  /** The teacher's university or school, from their profile */
  universityId?: string | null;
  canAdd: boolean;
}) {
  const [list, setList] = useState<TeacherSubjectRow[] | null>(null);
  const [options, setOptions] = useState<SubjectOption[]>([]);
  const [pick, setPick] = useState("");
  const [all, setAll] = useState(!universityId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      adminApi<TeacherSubjectRow[]>(`/teachers/${userId}/subjects`),
      adminApi<SubjectOption[]>("/subjects"),
    ]).then(([l, s]) => {
      if (!active) return;
      if (l.ok) setList(l.data);
      else setError(l.error);
      if (s.ok) setOptions(s.data);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  async function change(subjectId: string, method: "PUT" | "DELETE") {
    setBusy(true);
    const r = await adminApi<TeacherSubjectRow[]>(`/teachers/${userId}/subjects/${subjectId}`, method);
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 || r.status === 422 ? GONE : r.error);
    setError(null);
    setPick("");
    setList(r.data);
  }

  if (!list) return error ? <p className={styles.error}>{error}</p> : <Loading size={32} />;
  const free = options.filter(
    (o) => !list.some((r) => r.subject.id === o.id) && (all || o.universityId === universityId),
  );

  return (
    <>
      <p className={styles.muted}>
        O&apos;qituvchi shu fanlar uchun Asosan Savolchi ilovasida savol yozadi va tekshiruvga yuboradi. Savollar
        admin nashr qilgandagina bazaga qo&apos;shiladi. Bu test ishlash huquqi emas.
      </p>
      {list.length === 0 ? (
        <p className={styles.muted}>Fan berilmagan.</p>
      ) : (
        <div className={styles.listRows}>
          {list.map((r) => (
            <div key={r.subject.id} className={`${styles.listRow} ${styles.codeRow}`}>
              <span className={styles.listText}>
                <span className={styles.listTitle}>{r.subject.name}</span>
                <span className={styles.listMeta}>
                  {[
                    r.label,
                    `${r.liveQuestionCount} savol`,
                    r.archived && "arxivda",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <button
                type="button"
                className={styles.ghost}
                disabled={busy}
                onClick={() => void change(r.subject.id, "DELETE")}
              >
                Olib tashlash
              </button>
            </div>
          ))}
        </div>
      )}
      {canAdd && (
        <div className={styles.addRow}>
          <div className={styles.searchRow}>
            <Select
              value={pick}
              onChange={setPick}
              placeholder="Fan tanlang"
              aria-label="Fan tanlang"
              options={free.map((o) => ({ value: o.id, label: o.name, hint: o.place }))}
            />
            <button
              type="button"
              className={styles.button}
              disabled={busy || !pick}
              onClick={() => void change(pick, "PUT")}
            >
              Berish
            </button>
          </div>
          {universityId && (
            <label className={styles.check}>
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Barcha fanlar
            </label>
          )}
        </div>
      )}
      {error && <p className={styles.error}>{error}</p>}
    </>
  );
}
