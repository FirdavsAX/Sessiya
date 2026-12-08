"use client";

import { useEffect, useState } from "react";
import { adminApi, ROLE_LABEL, type AdminUserRow } from "@/lib/admin";
import { Chips, ListRow, PageHeader, Pill } from "../ui";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

type Filter = "all" | "blocked" | "admins" | "agents" | "teachers";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Hammasi" },
  { value: "blocked", label: "Bloklangan" },
  { value: "admins", label: "Adminlar" },
  { value: "agents", label: "Agentlar" },
  { value: "teachers", label: "O'qituvchilar" },
];

/** Figma A·11: search by name, @username or Telegram id; a row opens the user card. */
export default function UsersAdmin() {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [list, setList] = useState<AdminUserRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (filter === "blocked") params.set("status", "BLOCKED");
    if (filter === "admins") params.set("role", "ADMIN");
    if (filter === "agents") params.set("role", "AGENT");
    if (filter === "teachers") params.set("role", "TEACHER");
    const t = setTimeout(() => {
      void adminApi<AdminUserRow[]>(`/users?${params.toString()}`).then((r) => {
        if (!active) return;
        if (r.ok) {
          setList(r.data);
          setError(null);
        } else setError(r.error);
      });
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q, filter]);

  return (
    <>
      <PageHeader
        title="Foydalanuvchilar"
        subtitle="Kirish berish, qaytarish, bloklash va rollar foydalanuvchi sahifasida."
      />
      <input
        className={styles.input}
        placeholder="Ism, @username yoki Telegram ID"
        aria-label="Qidirish"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <Chips value={filter} options={FILTERS} onChange={setFilter} />

      {error && <p className={styles.error}>{error}</p>}
      {list === null && !error && <Loading size={32} />}
      {list?.length === 0 && <p className={styles.muted}>Hech kim topilmadi.</p>}
      {list && list.length > 0 && (
        <div className={styles.listRows}>
          {list.map((u) => (
            <ListRow
              key={u.id}
              href={`/admin/users/${u.id}`}
              avatar={u.displayName}
              title={u.displayName}
              meta={[
                u.telegramUsername && `@${u.telegramUsername}`,
                u.profile?.university.name ?? "profil yo'q",
                `${u._count.subjectAccess} fan`,
              ]
                .filter(Boolean)
                .join(" · ")}
              pill={
                u.status === "BLOCKED" ? (
                  <Pill tone="danger">Bloklangan</Pill>
                ) : u.role !== "STUDENT" ? (
                  <Pill tone="accent">{ROLE_LABEL[u.role]}</Pill>
                ) : (
                  <Pill tone="on">Faol</Pill>
                )
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
