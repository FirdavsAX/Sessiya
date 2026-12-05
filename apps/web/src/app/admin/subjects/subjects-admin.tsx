"use client";

import { use, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  adminApi,
  formatPrice,
  termLabel,
  type Program,
  type Subject,
  type University,
} from "@/lib/admin";
import { Field } from "../universities/universities-admin";
import styles from "../admin.module.css";

type Query = { university?: string; program?: string; term?: string };
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) =>
  typeof v === "string" && v ? v : undefined;

/** Subjects of one term (D64), picked by university → programme → term. The choice lives in the URL. */
export default function SubjectsAdmin({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const raw = use(searchParams);
  const query: Query = {
    university: one(raw.university),
    program: one(raw.program),
    term: one(raw.term),
  };
  const router = useRouter();

  const [universities, setUniversities] = useState<University[] | null>(null);
  const [programs, setPrograms] = useState<{
    for: string;
    list: Program[];
  } | null>(null);
  const [subjects, setSubjects] = useState<{
    for: string;
    list: Subject[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void adminApi<University[]>("/universities").then((r) => {
      if (!active) return;
      if (r.ok) setUniversities(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!query.university) return;
    let active = true;
    const id = query.university;
    void adminApi<Program[]>(`/universities/${id}/programs`).then((r) => {
      if (!active) return;
      if (r.ok) setPrograms({ for: id, list: r.data });
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [query.university]);

  useEffect(() => {
    if (!query.term) return;
    let active = true;
    const id = query.term;
    void adminApi<Subject[]>(`/terms/${id}/subjects`).then((r) => {
      if (!active) return;
      if (r.ok) setSubjects({ for: id, list: r.data });
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [query.term]);

  const go = (next: Query) => {
    const q = Object.fromEntries(
      Object.entries(next).filter(([, v]) => v),
    ) as Record<string, string>;
    router.replace(
      `/admin/subjects${Object.keys(q).length ? `?${new URLSearchParams(q).toString()}` : ""}`,
    );
  };

  const programList =
    programs && programs.for === query.university ? programs.list : null;
  const program = programList?.find((p) => p.id === query.program);
  const term = program?.terms.find((t) => t.id === query.term);
  const subjectList = term && subjects?.for === term.id ? subjects.list : null;

  return (
    <>
      <div className={styles.header}>
        <h1 className={styles.title}>Fanlar</h1>
        <p className={styles.muted}>
          Har bir fan bitta kurs va semestrga tegishli. Boshqa
          yo&apos;nalishdagi xuddi shu fan alohida qo&apos;shiladi.
        </p>
      </div>

      <div className={styles.card}>
        <div className={styles.form}>
          <Field label="Universitet">
            <select
              className={styles.input}
              value={query.university ?? ""}
              onChange={(e) => go({ university: e.target.value })}
            >
              <option value="">Tanlang</option>
              {universities?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Yo'nalish">
            <select
              className={styles.input}
              value={program?.id ?? ""}
              disabled={!programList}
              onChange={(e) =>
                go({ university: query.university, program: e.target.value })
              }
            >
              <option value="">Tanlang</option>
              {programList?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kurs va semestr">
            <select
              className={styles.input}
              value={term?.id ?? ""}
              disabled={!program || program.terms.length === 0}
              onChange={(e) => go({ ...query, term: e.target.value })}
            >
              <option value="">
                {program && program.terms.length === 0
                  ? "Qo'shilmagan"
                  : "Tanlang"}
              </option>
              {program?.terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {termLabel(t)} ({t.subjectCount})
                </option>
              ))}
            </select>
          </Field>
        </div>
        {universities?.length === 0 && (
          <p className={styles.muted}>
            Avval <Link href="/admin/universities">universitet</Link>{" "}
            qo&apos;shing.
          </p>
        )}
        {program && program.terms.length === 0 && (
          <p className={styles.muted}>
            Bu yo&apos;nalishga kurs va semestr{" "}
            <Link href={`/admin/universities/${query.university}`}>
              universitet sahifasida
            </Link>{" "}
            qo&apos;shiladi.
          </p>
        )}
      </div>

      {error && <p className={styles.error}>{error}</p>}

      {term && query.university && program && (
        <>
          {subjectList === null ? (
            <p className={styles.muted}>Yuklanmoqda…</p>
          ) : subjectList.length === 0 ? (
            <p className={styles.muted}>Bu semestrda hali fan yo&apos;q.</p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Fan</th>
                  <th>Narx</th>
                  <th className={styles.optional}>Mavzular</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {subjectList.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/admin/subjects/${s.id}`}>{s.name}</Link>
                      {s.code && (
                        <span className={styles.muted}> · {s.code}</span>
                      )}
                    </td>
                    <td>{formatPrice(s.priceAmount)}</td>
                    <td className={styles.optional}>{s.topicCount}</td>
                    <td>
                      <span
                        className={styles.badge}
                        data-on={s.isPublished || undefined}
                      >
                        {s.isPublished ? "Nashr qilingan" : "Qoralama"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <CreateSubject
            termId={term.id}
            onCreated={(s) => {
              setSubjects({
                for: term.id,
                list: [...(subjectList ?? []), s].sort((a, b) =>
                  a.name.localeCompare(b.name),
                ),
              });
              router.push(`/admin/subjects/${s.id}`);
            }}
          />
        </>
      )}
    </>
  );
}

export function CreateSubject({
  termId,
  onCreated,
  inSheet = false,
}: {
  termId: string;
  onCreated: (s: Subject) => void;
  /** Inside a Sheet: no card frame or title, fields stacked */
  inSheet?: boolean;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = Number(price);
  const ready = name.trim() !== "" && Number.isInteger(amount) && amount > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi<Subject>(`/terms/${termId}/subjects`, "POST", {
      name,
      priceAmount: amount,
    });
    setBusy(false);
    if (!r.ok)
      return setError(
        r.status === 409 ? "Bu semestrda shu nomli fan bor" : r.error,
      );
    setName("");
    setPrice("");
    setError(null);
    onCreated(r.data);
  }

  return (
    <form className={inSheet ? styles.sheetForm : styles.card} onSubmit={submit}>
      {!inSheet && <h2 className={styles.cardTitle}>Yangi fan</h2>}
      <div className={inSheet ? styles.sheetForm : styles.form}>
        <Field label="Nomi">
          <input
            className={styles.input}
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Narx (so'm)" small={!inSheet}>
          <input
            className={styles.input}
            inputMode="numeric"
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <button
          type="submit"
          className={styles.button}
          disabled={!ready || busy}
        >
          Qo&apos;shish
        </button>
      </div>
      <p className={styles.muted}>
        Fan qoralama sifatida yaratiladi: nashr qilinmaguncha talabalarga
        ko&apos;rinmaydi.
      </p>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}
