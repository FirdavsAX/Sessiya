"use client";

import { useEffect, useState } from "react";
import { adminApi, type AgentSubjectRow, type SubjectOption } from "@/lib/admin";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

/**
 * Subjects whose questions this agent may fix (D108). Adding or removing
 * works at once and is written to the journal by the API.
 */
export default function QuestionSubjects({ agentId, canAdd }: { agentId: string; canAdd: boolean }) {
  const [list, setList] = useState<AgentSubjectRow[] | null>(null);
  const [options, setOptions] = useState<SubjectOption[]>([]);
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      adminApi<AgentSubjectRow[]>(`/agents/${agentId}/subjects`),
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
  }, [agentId]);

  async function change(subjectId: string, method: "PUT" | "DELETE") {
    setBusy(true);
    const r = await adminApi<AgentSubjectRow[]>(`/agents/${agentId}/subjects/${subjectId}`, method);
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Foydalanuvchi endi agent emas" : r.error);
    setError(null);
    setPick("");
    setList(r.data);
  }

  if (!list) return error ? <p className={styles.error}>{error}</p> : <Loading size={32} />;
  const free = options.filter((o) => !list.some((r) => r.subject.id === o.id));

  return (
    <>
      <p className={styles.muted}>
        Agent shu fanlarning savollarini tuzata oladi. Tuzatish darhol kuchga kiradi, eski savol arxivda qoladi va kim
        tuzatgani yoziladi.
      </p>
      {list.length === 0 ? (
        <p className={styles.muted}>Fan berilmagan.</p>
      ) : (
        <div className={styles.listRows}>
          {list.map((r) => (
            <div key={r.subject.id} className={`${styles.listRow} ${styles.codeRow}`}>
              <span className={styles.listText}>
                <span className={styles.listTitle}>{r.subject.name}</span>
                <span className={styles.listMeta}>{r.label}</span>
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
        <div className={styles.searchRow}>
          <select className={styles.input} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Fan tanlang</option>
            {free.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} — {o.place}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={styles.button}
            disabled={busy || !pick}
            onClick={() => void change(pick, "PUT")}
          >
            Berish
          </button>
        </div>
      )}
      {error && <p className={styles.error}>{error}</p>}
    </>
  );
}
