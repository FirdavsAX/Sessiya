"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  adminApi,
  type AdminQuestion,
  type QuestionPage,
  type SubjectDetail,
} from "@/lib/admin";
import { TYPE_LABEL } from "@/lib/hotspot";
import { questionLine } from "@/lib/question-text";
import { QuestionPicture } from "../../../../question-picture";
import { Loading } from "../../../../spinner";
import { PageHeader } from "../../../ui";
import styles from "../../../admin.module.css";

const byNumber = (a: AdminQuestion, b: AdminQuestion) => a.position - b.position;
const sameSet = (a: AdminQuestion[], b: AdminQuestion[]) =>
  a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));

/**
 * The free samples of a subject (D37, D144): the questions a student without
 * access can practise. The admin swaps the marked ones; only a full set is
 * saved, so the system never fills a gap with a question the admin took out.
 */
export default function SamplesAdmin({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [subject, setSubject] = useState<SubjectDetail | null>(null);
  const [saved, setSaved] = useState<AdminQuestion[] | null>(null);
  const [chosen, setChosen] = useState<AdminQuestion[]>([]);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<QuestionPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      adminApi<SubjectDetail>(`/subjects/${id}`),
      adminApi<QuestionPage>(`/subjects/${id}/questions?status=PUBLISHED&sample=true`),
    ]).then(([s, samples]) => {
      if (!active) return;
      if (!s.ok) return setError(s.error);
      if (!samples.ok) return setError(samples.error);
      setSubject(s.data);
      setSaved(samples.data.items);
      setChosen(samples.data.items);
    });
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const p = new URLSearchParams({ status: "PUBLISHED", page: String(page) });
      if (q.trim()) p.set("q", q.trim());
      void adminApi<QuestionPage>(`/subjects/${id}/questions?${p.toString()}`).then((r) => {
        if (!active) return;
        if (r.ok) {
          setData(r.data);
          setError(null);
        } else setError(r.error);
      });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, q, page]);

  const back = { href: `/admin/subjects/${id}`, label: subject?.name ?? "Fan" };
  if (!subject || !saved)
    return (
      <>
        <PageHeader title="Bepul namunalar" back={back} />
        {error ? <p className={styles.error}>{error}</p> : <Loading size={32} />}
      </>
    );

  const needed = Math.min(subject.freeSampleCount, subject.questionCount);
  const left = needed - chosen.length;
  const changed = !sameSet(chosen, saved);
  const readOnly = !!subject.archivedAt;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  function toggle(x: AdminQuestion, on: boolean) {
    setDone(false);
    setSaveError(null);
    setChosen((old) =>
      on ? [...old, x].sort(byNumber) : old.filter((o) => o.id !== x.id),
    );
  }

  async function save() {
    setBusy(true);
    const r = await adminApi<QuestionPage>(`/subjects/${id}/samples`, "PUT", {
      questionIds: chosen.map((x) => x.id),
    });
    setBusy(false);
    if (!r.ok)
      return setSaveError(
        r.status === 409 || r.status === 400
          ? "Savollar yoki fan sozlamasi hozirgina o'zgardi. Sahifani yangilang"
          : r.error,
      );
    setSaveError(null);
    setSaved(r.data.items);
    setChosen(r.data.items);
    setDone(true);
  }

  return (
    <>
      <PageHeader
        title="Bepul namunalar"
        subtitle="Fanni hali ochmagan talaba «Mashq qilish»da faqat shu savollarni ishlaydi."
        back={back}
      />

      {subject.isPublished && subject.priceAmount === 0 && (
        <p className={styles.notice}>
          Bu fan bepul: hamma savoli ochiq, shuning uchun namunalar hozir
          talabaga ko&apos;rinmaydi.
        </p>
      )}

      {needed === 0 ? (
        <p className={styles.notice}>
          {subject.questionCount === 0
            ? "Fanda hali savol yo'q. Avval savollarni yuklang."
            : "Fan sozlamalarida bepul namuna savollar soni 0. Avval sonini kiriting."}
        </p>
      ) : (
        <>
          <section className={styles.card}>
            <div className={styles.cardHead}>
              <h2 className={styles.cardTitle}>Tanlangan</h2>
              <span className={styles.pill} data-tone={left === 0 ? "on" : "accent"}>
                {chosen.length} / {needed}
              </span>
            </div>
            {chosen.length === 0 ? (
              <p className={styles.muted}>Pastdagi ro&apos;yxatdan savol belgilang.</p>
            ) : (
              <div className={styles.rows}>
                {chosen.map((x) => (
                  <div key={x.id} className={`${styles.row} ${styles.sampleRow}`}>
                    <span className={styles.number}>#{x.position}</span>
                    <span className={styles.sampleText}>{title(x)}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={`#${x.position} savolni namunadan olish`}
                        disabled={busy}
                        onClick={() => toggle(x, false)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <p className={styles.muted}>
              Sonini <Link href={`/admin/subjects/${id}`} style={{ color: "inherit" }}>fan sozlamalarida</Link>{" "}
              o&apos;zgartirish mumkin. Tanlangan savol arxivlansa, o&apos;rniga
              tizim boshqasini qo&apos;yadi.
            </p>
          </section>

          {!readOnly && (
            <section className={styles.card}>
              <h2 className={styles.cardTitle}>Savollardan tanlash</h2>
              <input
                className={styles.input}
                aria-label="Savol qidirish"
                placeholder="Raqam (masalan 123) yoki matn"
                value={q}
                maxLength={200}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
              />
              {left === 0 && (
                <p className={styles.muted}>
                  {needed} ta savol tanlangan. Boshqasini qo&apos;shish uchun
                  avval bittasini olib tashlang.
                </p>
              )}
              {error && <p className={styles.error}>{error}</p>}
              {!data && !error && <Loading size={32} />}
              {data && data.total === 0 && <p className={styles.muted}>Savol topilmadi.</p>}
              {data && data.total > 0 && (
                <div className={styles.rows}>
                  {data.items.map((x) => {
                    const on = chosen.some((c) => c.id === x.id);
                    return (
                      <SampleOption
                        key={x.id}
                        question={x}
                        on={on}
                        disabled={busy || (!on && left <= 0)}
                        onChange={(v) => toggle(x, v)}
                      />
                    );
                  })}
                </div>
              )}
              {pages > 1 && (
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.ghost}
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    ← Oldingi
                  </button>
                  <span className={styles.muted}>
                    {page} / {pages}
                  </span>
                  <button
                    type="button"
                    className={styles.ghost}
                    disabled={page >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    Keyingi →
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {changed ? (
        <div className={styles.bulkBar} role="status">
          <span className={saveError ? styles.error : undefined}>
            {saveError ??
              (left > 0
                ? `Yana ${left} ta savol tanlang`
                : left < 0
                  ? `${-left} ta savolni olib tashlang`
                  : `${needed} ta savol tanlandi`)}
          </span>
          <div className={styles.bulkActions}>
            <button
              type="button"
              className={styles.button}
              disabled={busy || left !== 0}
              onClick={() => void save()}
            >
              Saqlash
            </button>
            <button
              type="button"
              className={styles.ghost}
              disabled={busy}
              onClick={() => {
                setChosen(saved);
                setSaveError(null);
              }}
            >
              Bekor qilish
            </button>
          </div>
        </div>
      ) : (
        done && (
          <div className={styles.bulkBar} role="status">
            <span>Saqlandi. Talabalar endi shu {needed} ta savolni ko&apos;radi.</span>
          </div>
        )
      )}
    </>
  );
}

/** A picture question may have no text (D140). */
const title = (x: AdminQuestion) => questionLine(x.text) || "Rasmli savol";

/** One question to tick; its answers open on demand, to check it before choosing. */
function SampleOption({
  question: x,
  on,
  disabled,
  onChange,
}: {
  question: AdminQuestion;
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`${styles.row} ${styles.sampleRow}`}>
      <label className={styles.samplePick}>
        <input
          type="checkbox"
          className={styles.selectBox}
          checked={on}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className={styles.number}>#{x.position}</span>
        <span className={styles.sampleText}>{title(x)}</span>
      </label>
      {x.type !== "SINGLE_CHOICE" && <span className={styles.badge}>{TYPE_LABEL[x.type]}</span>}
      <button
        type="button"
        className={styles.ghost}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Yopish" : "Ko'rish"}
      </button>
      {open && (
        <div className={styles.sampleDetail}>
          {x.image && (
            <div style={{ maxWidth: 320 }}>
              <QuestionPicture image={x.image} />
            </div>
          )}
          <ul className={styles.options} style={{ marginLeft: 0 }}>
            {x.options.map((o) => (
              <li key={o.id} data-correct={o.isCorrect || undefined}>
                {x.type === "ORDERING" ? `${o.position}.` : o.isCorrect ? "✓" : "–"}{" "}
                {o.prompt && `${o.prompt} ↔ `}
                {o.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
