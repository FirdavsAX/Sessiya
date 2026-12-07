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
import { Sheet } from "../sheet";
import { Chips, ListRow, PageHeader, Pill } from "../ui";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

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

  const programList =
    programs && programs.for === query.university ? programs.list : null;
  const program = programList?.find((p) => p.id === query.program);
  // A school grade has one hidden term (D111): choosing the grade chooses it
  const isSchool =
    universities?.find((u) => u.id === query.university)?.kind === "SCHOOL";
  const term = isSchool
    ? program?.terms[0]
    : program?.terms.find((t) => t.id === query.term);
  const termId = term?.id;

  useEffect(() => {
    if (!termId) return;
    let active = true;
    const id = termId;
    void adminApi<Subject[]>(`/terms/${id}/subjects`).then((r) => {
      if (!active) return;
      if (r.ok) setSubjects({ for: id, list: r.data });
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [termId]);

  const go = (next: Query) => {
    const q = Object.fromEntries(
      Object.entries(next).filter(([, v]) => v),
    ) as Record<string, string>;
    router.replace(
      `/admin/subjects${Object.keys(q).length ? `?${new URLSearchParams(q).toString()}` : ""}`,
    );
  };

  const subjectList = term && subjects?.for === term.id ? subjects.list : null;

  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader
        title="Fanlar"
        subtitle="Universitet fani alohida sotiladi, maktab fani bepul. Fan bitta semestrga (maktabda sinfga) tegishli."
        action={
          <div className={styles.actions}>
            <Link href="/admin/subjects/archived" className={styles.ghostLink}>
              Arxiv
            </Link>
            {term && (
              <button
                type="button"
                className={styles.button}
                onClick={() => setAdding(true)}
              >
                + Fan
              </button>
            )}
          </div>
        }
      />

      {universities && universities.length > 0 && (
        <Chips
          value={query.university ?? ""}
          options={universities.map((u) => ({
            value: u.id,
            label: u.kind === "SCHOOL" ? `${u.name} · Maktab` : u.name,
          }))}
          onChange={(university) => go({ university })}
        />
      )}
      {programList && programList.length > 0 && (
        <Chips
          value={program?.id ?? ""}
          options={programList.map((p) => ({ value: p.id, label: p.name }))}
          onChange={(p) => go({ university: query.university, program: p })}
        />
      )}
      {!isSchool && program && program.terms.length > 0 && (
        <Chips
          value={term?.id ?? ""}
          options={program.terms.map((t) => ({
            value: t.id,
            label: `${termLabel(t)} (${t.subjectCount})`,
          }))}
          onChange={(t) => go({ ...query, term: t })}
        />
      )}
      {universities?.length === 0 && (
        <p className={styles.muted}>
          Avval <Link href="/admin/universities">universitet</Link>{" "}
          qo&apos;shing.
        </p>
      )}
      {programList?.length === 0 && (
        <p className={styles.muted}>
          {isSchool
            ? "Bu maktabda hali sinf yo'q."
            : "Bu universitetda hali yo'nalish yo'q."}
        </p>
      )}
      {!isSchool && program && program.terms.length === 0 && (
        <p className={styles.muted}>
          Bu yo&apos;nalishga kurs va semestr{" "}
          <Link href={`/admin/universities/${query.university}`}>
            universitet sahifasida
          </Link>{" "}
          qo&apos;shiladi.
        </p>
      )}
      {!query.university && universities && universities.length > 0 && (
        <p className={styles.muted}>Universitet, yo&apos;nalish va semestrni (maktabda sinfni) tanlang.</p>
      )}

      {error && <p className={styles.error}>{error}</p>}

      {term &&
        (subjectList === null ? (
          <Loading size={32} />
        ) : subjectList.length === 0 ? (
          <p className={styles.muted}>
            {isSchool ? "Bu sinfda hali fan yo'q." : "Bu semestrda hali fan yo'q."}
          </p>
        ) : (
          <div className={styles.listRows}>
            {subjectList.map((s) => (
              <ListRow
                key={s.id}
                href={`/admin/subjects/${s.id}`}
                title={s.name}
                meta={[s.code, isSchool ? "Bepul" : formatPrice(s.priceAmount), `${s.questionCount} savol`]
                  .filter(Boolean)
                  .join(" · ")}
                pill={
                  s.isPublished ? (
                    <Pill tone="on">Nashr</Pill>
                  ) : (
                    <Pill tone="off">Qoralama</Pill>
                  )
                }
              />
            ))}
          </div>
        ))}

      {term && (
        <Sheet
          open={adding}
          title={`Yangi fan · ${isSchool ? (program?.name ?? "") : termLabel(term)}`}
          onClose={() => setAdding(false)}
        >
          <CreateSubject
            termId={term.id}
            inSheet
            free={isSchool}
            onCreated={(s) => {
              setAdding(false);
              router.push(`/admin/subjects/${s.id}`);
            }}
          />
        </Sheet>
      )}
    </>
  );
}

export function CreateSubject({
  termId,
  onCreated,
  inSheet = false,
  free = false,
}: {
  termId: string;
  /** School subject (D114): no price field, always free */
  free?: boolean;
  onCreated: (s: Subject) => void;
  /** Inside a Sheet: no card frame or title, fields stacked */
  inSheet?: boolean;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = Number(price);
  const ready = name.trim() !== "" && (free || (Number.isInteger(amount) && amount > 0));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi<Subject>(`/terms/${termId}/subjects`, "POST", {
      name,
      priceAmount: free ? 0 : amount,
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
        {free ? (
          <Field label="Narx" small={!inSheet}>
            <input className={styles.input} value="Bepul (maktab fani)" disabled readOnly />
          </Field>
        ) : (
          <Field label="Narx (so'm)" small={!inSheet}>
            <input
              className={styles.input}
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
        )}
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
