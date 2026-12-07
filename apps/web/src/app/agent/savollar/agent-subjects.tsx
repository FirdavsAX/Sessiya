"use client";

import { useEffect, useState } from "react";
import { agentApi, type AgentSubjectRow } from "@/lib/admin";
import { ListRow, Pill } from "../../admin/ui";
import styles from "../../admin/admin.module.css";
import { Loading } from "../../spinner";

export default function AgentSubjects() {
  const [list, setList] = useState<AgentSubjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void agentApi<AgentSubjectRow[]>("/subjects").then((r) => {
      if (!active) return;
      if (r.ok) setList(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  if (error) return <p className={styles.error}>{error}</p>;
  if (!list) return <Loading size={32} />;
  if (!list.length) return <p className={styles.muted}>Sizga hali fan berilmagan. Savollarni tuzatish uchun admin fan biriktiradi.</p>;
  return (
    <div className={styles.listRows}>
      {list.map((r) => (
        <ListRow key={r.subject.id} href={`/agent/savollar/${r.subject.id}`} title={r.subject.name} meta={r.label} pill={r.isSchool ? <Pill tone="on">Maktab</Pill> : undefined} />
      ))}
    </div>
  );
}
