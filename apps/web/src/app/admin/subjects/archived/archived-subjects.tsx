"use client";

import { useEffect, useState } from "react";
import { adminApi, formatDate, formatPrice, type ArchivedSubject } from "@/lib/admin";
import { ListRow, PageHeader, Pill } from "../../ui";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

/** Archived subjects of every university: open one to restore it or delete it for good. */
export default function ArchivedSubjects() {
  const [list, setList] = useState<ArchivedSubject[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void adminApi<ArchivedSubject[]>("/subjects/archived").then((r) => {
      if (!active) return;
      if (r.ok) setList(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Arxiv"
        subtitle="Arxivdagi fanlar talabalarga ko'rinmaydi. Fanni ochib, tiklash yoki butunlay o'chirish mumkin."
        back={{ href: "/admin/subjects", label: "Fanlar" }}
      />
      {error && <p className={styles.error}>{error}</p>}
      {!list && !error && <Loading size={32} />}
      {list?.length === 0 && <p className={styles.muted}>Arxiv bo&apos;sh.</p>}
      {list && list.length > 0 && (
        <div className={styles.listRows}>
          {list.map((s) => (
            <ListRow
              key={s.id}
              href={`/admin/subjects/${s.id}`}
              title={s.name}
              meta={[s.place, formatPrice(s.priceAmount), `${s.questionCount} savol`, formatDate(s.archivedAt)]
                .filter(Boolean)
                .join(" · ")}
              pill={<Pill tone="off">Arxivda</Pill>}
            />
          ))}
        </div>
      )}
    </>
  );
}
