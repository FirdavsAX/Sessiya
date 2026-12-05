"use client";

import { useEffect, useState } from "react";
import { adminApi, ROLE_LABEL, type AdminUser, type Role } from "@/lib/admin";
import { Field } from "../universities/universities-admin";
import styles from "../admin.module.css";

type Filter = "" | Role;

/**
 * Users and their roles (D67): any admin makes a student an admin; only the
 * super admin takes admin away. Nobody changes a super admin or themselves.
 */
export default function UsersAdmin({
  meId,
  isSuperAdmin,
}: {
  meId: string;
  isSuperAdmin: boolean;
}) {
  const [q, setQ] = useState("");
  const [role, setRole] = useState<Filter>("");
  const [list, setList] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (role) params.set("role", role);
      void adminApi<AdminUser[]>(
        `/users${params.size ? `?${params.toString()}` : ""}`,
      ).then((r) => {
        if (!active) return;
        if (r.ok) {
          setList(r.data);
          setError(null);
        } else setError(r.error);
      });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, role]);

  const replace = (u: AdminUser) =>
    setList((l) => l && l.map((x) => (x.id === u.id ? u : x)));

  return (
    <>
      <div className={styles.header}>
        <h1 className={styles.title}>Foydalanuvchilar</h1>
        <p className={styles.muted}>
          Har qanday admin talabani admin qila oladi. Adminlikdan olishni faqat
          super admin qiladi.
        </p>
      </div>

      <div className={styles.form}>
        <Field label="Qidirish">
          <input
            className={styles.input}
            placeholder="Ism yoki @username"
            value={q}
            maxLength={100}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field label="Rol" small>
          <select
            className={styles.input}
            value={role}
            onChange={(e) => setRole(e.target.value as Filter)}
          >
            <option value="">Hammasi</option>
            <option value="STUDENT">Talabalar</option>
            <option value="ADMIN">Adminlar</option>
            <option value="SUPER_ADMIN">Super admin</option>
          </select>
        </Field>
      </div>

      {error && <p className={styles.error}>{error}</p>}
      {list === null && !error && <p className={styles.muted}>Yuklanmoqda…</p>}
      {list?.length === 0 && (
        <p className={styles.muted}>Hech kim topilmadi.</p>
      )}
      {list && list.length > 0 && (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Foydalanuvchi</th>
              <th className={styles.optional}>Oxirgi kirish</th>
              <th>Rol</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((u) => (
              <UserRow
                key={u.id}
                user={u}
                me={u.id === meId}
                isSuperAdmin={isSuperAdmin}
                onChange={replace}
              />
            ))}
          </tbody>
        </table>
      )}
      {list?.length === 50 && (
        <p className={styles.muted}>
          Birinchi 50 ta ko&apos;rsatildi. Aniqroq qidiring.
        </p>
      )}
    </>
  );
}

function UserRow({
  user: u,
  me,
  isSuperAdmin,
  onChange,
}: {
  user: AdminUser;
  me: boolean;
  isSuperAdmin: boolean;
  onChange: (u: AdminUser) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function set(role: "STUDENT" | "ADMIN") {
    setBusy(true);
    const r = await adminApi<AdminUser>(`/users/${u.id}/role`, "PATCH", {
      role,
    });
    setBusy(false);
    if (!r.ok)
      return setError(r.status === 403 ? "Bunga huquqingiz yo'q" : r.error);
    setError(null);
    onChange(r.data);
  }

  const action =
    me || u.role === "SUPER_ADMIN" ? null : u.role === "STUDENT" ? (
      <button
        type="button"
        className={styles.ghost}
        disabled={busy}
        onClick={() => set("ADMIN")}
      >
        Admin qilish
      </button>
    ) : isSuperAdmin ? (
      <button
        type="button"
        className={styles.ghost}
        disabled={busy}
        onClick={() => set("STUDENT")}
      >
        Adminlikdan olish
      </button>
    ) : null;

  return (
    <tr>
      <td>
        {u.displayName}
        {me && <span className={styles.muted}> (siz)</span>}
        {u.telegramUsername && (
          <div className={styles.muted}>@{u.telegramUsername}</div>
        )}
        {error && <p className={styles.error}>{error}</p>}
      </td>
      <td className={styles.optional}>
        {u.lastLoginAt
          ? new Date(u.lastLoginAt).toLocaleDateString("uz-UZ")
          : "—"}
      </td>
      <td>
        <span
          className={styles.badge}
          data-on={u.role !== "STUDENT" || undefined}
        >
          {ROLE_LABEL[u.role]}
        </span>
      </td>
      <td>{action}</td>
    </tr>
  );
}
