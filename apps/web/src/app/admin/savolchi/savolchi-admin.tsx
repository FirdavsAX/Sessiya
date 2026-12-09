"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { adminApi, type SavolchiTeacherRow } from "@/lib/admin";
import { ListRow, PageHeader, Pill } from "../ui";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

/**
 * The Savolchi section (D128): teachers, how many subjects they write for and
 * whether their desktop app is set up. Test-taking access lives on the user
 * card and is separate. A teacher's card gives subjects and setup codes.
 */
export default function SavolchiAdmin() {
  const [rows, setRows] = useState<SavolchiTeacherRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void adminApi<SavolchiTeacherRow[]>("/savolchi/teachers").then((r) => {
      if (!active) return;
      if (r.ok) setRows(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Savolchi"
        subtitle="O'qituvchilar, ular savol yozadigan fanlar va Savolchi ilovasini o'rnatish. Bu test ishlash huquqidan alohida: fan sotib olish Savolchi'da fan ochmaydi."
        action={
          <Link href="/admin/submissions" className={styles.ghostLink}>
            Tekshiruv navbati
          </Link>
        }
      />
      {error && <p className={styles.error}>{error}</p>}
      {!rows ? (
        !error && <Loading size={32} />
      ) : rows.length === 0 ? (
        <p className={styles.muted}>
          Hali o&apos;qituvchi yo&apos;q. Foydalanuvchi ro&apos;yxatdan o&apos;tishda «O&apos;qituvchiman»ni tanlaydi
          yoki admin uning rolini o&apos;zgartiradi.
        </p>
      ) : (
        <div className={styles.listRows}>
          {rows.map((t) => (
            <ListRow
              key={t.id}
              href={`/admin/users/${t.id}`}
              avatar={t.displayName}
              title={t.displayName}
              meta={[
                t.university?.name ?? "profil yo'q",
                `${t.subjectCount} ta fan`,
                t.activeComputers > 0 && `${t.activeComputers} ta kompyuter`,
              ]
                .filter(Boolean)
                .join(" · ")}
              pill={
                t.status === "BLOCKED" ? (
                  <Pill tone="danger">Bloklangan</Pill>
                ) : t.activeComputers > 0 ? (
                  <Pill tone="on">Ilova faol</Pill>
                ) : t.liveCode ? (
                  <Pill tone="accent">Kod berilgan</Pill>
                ) : (
                  <Pill tone="off">Kod berilmagan</Pill>
                )
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
