"use client";

import { useEffect, useState } from "react";
import {
  adminApi,
  formatDate,
  SUBMISSION_STATUS_LABEL,
  type SubmissionPage,
  type SubmissionStatus,
} from "@/lib/admin";
import { Chips, ListRow, PageHeader, Pill } from "../ui";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

type Filter = "PENDING" | "DONE" | "REJECTED" | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "PENDING", label: "Kutilmoqda" },
  { value: "DONE", label: "Nashr qilingan" },
  { value: "REJECTED", label: "Rad etilgan" },
  { value: "all", label: "Hammasi" },
];

const TONE: Record<SubmissionStatus, "on" | "off" | "danger" | "accent"> = {
  PENDING: "accent",
  PUBLISHED: "on",
  PARTIALLY_PUBLISHED: "on",
  REJECTED: "danger",
  WITHDRAWN: "off",
};

/**
 * D118: files teachers sent from Sessiya Savolchi. Pending ones oldest first;
 * a row opens the review (same layout as the import page).
 */
export default function SubmissionsAdmin() {
  const [filter, setFilter] = useState<Filter>("PENDING");
  const [page, setPage] = useState<SubmissionPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    // "Nashr qilingan" shows full and partial publishes together
    const statuses: (SubmissionStatus | null)[] =
      filter === "DONE"
        ? ["PUBLISHED", "PARTIALLY_PUBLISHED"]
        : [filter === "all" ? null : filter];
    void Promise.all(
      statuses.map((s) =>
        adminApi<SubmissionPage>(`/submissions${s ? `?status=${s}` : ""}`),
      ),
    ).then((rs) => {
      if (!active) return;
      const failed = rs.find((r) => !r.ok);
      if (failed && !failed.ok) return setError(failed.error);
      const items = rs.flatMap((r) => (r.ok ? r.data.items : []));
      if (filter === "DONE")
        items.sort((a, b) =>
          (b.reviewedAt ?? "").localeCompare(a.reviewedAt ?? ""),
        );
      setError(null);
      setPage({
        items,
        total: rs.reduce((n, r) => n + (r.ok ? r.data.total : 0), 0),
        page: 1,
        pageSize: 50,
      });
    });
    return () => {
      active = false;
    };
  }, [filter]);

  return (
    <>
      <PageHeader
        title="Tekshiruv navbati"
        subtitle="O'qituvchilar Sessiya Savolchi ilovasidan yuborgan savollar. Nashr qilingan savollar darhol bazaga qo'shiladi."
      />
      <Chips value={filter} options={FILTERS} onChange={setFilter} />
      {error && <p className={styles.error}>{error}</p>}
      {!page ? (
        !error && <Loading size={32} />
      ) : page.items.length === 0 ? (
        <p className={styles.muted}>
          {filter === "PENDING"
            ? "Tekshiruvni kutayotgan fayl yo'q."
            : "Hech narsa topilmadi."}
        </p>
      ) : (
        <div className={styles.listRows}>
          {page.items.map((s) => (
            <ListRow
              key={s.id}
              href={`/admin/submissions/${s.id}`}
              avatar={s.teacher.displayName}
              title={`${s.subject.name}${s.title ? ` · ${s.title}` : ""}`}
              meta={[
                s.teacher.displayName,
                `${s.questionCount} ta savol`,
                s.createdCount !== null && `${s.createdCount} ta nashr`,
                formatDate(s.createdAt, true),
              ]
                .filter(Boolean)
                .join(" · ")}
              pill={
                <Pill tone={TONE[s.status]}>
                  {SUBMISSION_STATUS_LABEL[s.status]}
                </Pill>
              }
            />
          ))}
        </div>
      )}
      {page && page.total > page.items.length && (
        <p className={styles.hint}>
          Birinchi {page.items.length} tasi ko&apos;rsatildi ({page.total} dan).
        </p>
      )}
    </>
  );
}
