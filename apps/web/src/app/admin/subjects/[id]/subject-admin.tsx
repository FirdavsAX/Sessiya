"use client";

import { use, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  adminApi,
  subjectsHref,
  termLabel,
  type Subject,
  type SubjectDetail,
  type SubjectSettings,
} from "@/lib/admin";
import { Field } from "../../universities/universities-admin";
import styles from "../../admin.module.css";

/** One subject: details, exam settings (docs/05, D65)and publishing. */
export default function SubjectAdmin({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [subject, setSubject] = useState<SubjectDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void adminApi<SubjectDetail>(`/subjects/${id}`).then((r) => {
      if (!active) return;
      if (r.ok) setSubject(r.data);
      else setLoadError(r.error);
    });
    return () => {
      active = false;
    };
  }, [id]);

  if (loadError) return <p className={styles.error}>{loadError}</p>;
  if (!subject) return <p className={styles.muted}>Yuklanmoqda…</p>;

  const merge = (s: Subject) => setSubject((d) => d && { ...d, ...s });
  const back = subjectsHref({
    university: subject.university.id,
    program: subject.term.program.id,
    term: subject.term.id,
  });

  return (
    <>
      <div className={styles.header}>
        <Link href={back} className={styles.back}>
          ← Fanlar
        </Link>
        <h1 className={styles.title}>{subject.name}</h1>
        <p className={styles.muted}>
          {subject.university.name} · {subject.term.program.name} ·{" "}
          {termLabel(subject.term)}
        </p>
      </div>

      <Publish subject={subject} onChange={merge} />
      <section className={styles.card}>
        <div className={styles.cardHead}>
          <div>
            <h2 className={styles.cardTitle}>
              Savollar ({subject.questionCount})
            </h2>
            <p className={styles.muted}>
              Fayldan yuklangan savollar darhol nashr qilinadi. Xato savolni
              raqami bo&apos;yicha topib tuzatish mumkin.
            </p>
          </div>
          <div className={styles.actions}>
            <Link
              href={`/admin/subjects/${subject.id}/questions`}
              className={styles.ghostLink}
            >
              Ro&apos;yxat
            </Link>
            <Link
              href={`/admin/subjects/${subject.id}/import`}
              className={styles.buttonLink}
            >
              Savollarni yuklash
            </Link>
          </div>
        </div>
      </section>
      <Details subject={subject} onChange={merge} />
      <Settings subject={subject} onChange={merge} />
    </>
  );
}

function usePatch(id: string, onChange: (s: Subject) => void) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  async function patch(body: Partial<Subject>) {
    setBusy(true);
    setSaved(false);
    const r = await adminApi<Subject>(`/subjects/${id}`, "PATCH", body);
    setBusy(false);
    if (!r.ok)
      return setError(
        r.status === 409 ? "Bu semestrda shu nomli fan bor" : r.error,
      );
    setError(null);
    setSaved(true);
    onChange(r.data);
  }
  return { patch, error, saved, busy };
}

function Publish({
  subject: s,
  onChange,
}: {
  subject: Subject;
  onChange: (s: Subject) => void;
}) {
  const { patch, error, busy } = usePatch(s.id, onChange);
  const short = !s.isPublished && s.questionCount < s.examQuestionCount;
  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <div>
          <h2 className={styles.cardTitle}>
            <span className={styles.badge} data-on={s.isPublished || undefined}>
              {s.isPublished ? "Nashr qilingan" : "Qoralama"}
            </span>
          </h2>
          <p className={styles.muted}>
            {s.isPublished
              ? "Katalogda ko'rinadi. Nashrdan olinsa yashiriladi, lekin sotib olganlar kirishni yo'qotmaydi."
              : short
                ? `Nashr qilish uchun kamida ${s.examQuestionCount} ta savol kerak: hozir ${s.questionCount} ta. Imtihon har safar shuncha savolni tasodifiy oladi.`
                : "Talabalarga ko'rinmaydi. Tayyor bo'lgach nashr qiling."}
          </p>
        </div>
        <button
          type="button"
          className={s.isPublished ? styles.ghost : styles.button}
          disabled={busy || short}
          onClick={() => patch({ isPublished: !s.isPublished })}
        >
          {s.isPublished ? "Nashrdan olish" : "Nashr qilish"}
        </button>
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </section>
  );
}

function Details({
  subject: s,
  onChange,
}: {
  subject: Subject;
  onChange: (s: Subject) => void;
}) {
  const [form, setForm] = useState({
    name: s.name,
    code: s.code ?? "",
    description: s.description ?? "",
    price: String(s.priceAmount),
  });
  const { patch, error, saved, busy } = usePatch(s.id, onChange);
  const amount = Number(form.price);
  const ready =
    form.name.trim() !== "" && Number.isInteger(amount) && amount > 0;

  function submit(e: FormEvent) {
    e.preventDefault();
    void patch({
      name: form.name,
      code: form.code,
      description: form.description,
      priceAmount: amount,
    });
  }

  return (
    <form className={styles.card} onSubmit={submit}>
      <h2 className={styles.cardTitle}>Asosiy</h2>
      <div className={styles.form}>
        <Field label="Nomi">
          <input
            className={styles.input}
            value={form.name}
            maxLength={200}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Kod (ixtiyoriy)" small>
          <input
            className={styles.input}
            value={form.code}
            maxLength={30}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
          />
          <span className={styles.hint}>Faqat admin ko&apos;radi</span>
        </Field>
        <Field label="Narx (so'm)" small>
          <input
            className={styles.input}
            inputMode="numeric"
            value={form.price}
            onChange={(e) =>
              setForm({ ...form, price: e.target.value.replace(/\D/g, "") })
            }
          />
        </Field>
      </div>
      <div className={styles.form}>
        <Field label="Tavsif (ixtiyoriy)">
          <textarea
            className={styles.textarea}
            rows={3}
            maxLength={2000}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>
      </div>
      <div className={styles.form}>
        <button
          type="submit"
          className={styles.button}
          disabled={!ready || busy}
        >
          Saqlash
        </button>
        {saved && !error && <span className={styles.muted}>Saqlandi</span>}
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

type SettingKey = keyof SubjectSettings;
const SETTINGS: { key: SettingKey; label: string; min: number; max: number }[] =
  [
    { key: "examQuestionCount", label: "Savollar soni", min: 5, max: 100 },
    { key: "examTimeLimitMinutes", label: "Vaqt (daqiqa)", min: 5, max: 180 },
    {
      key: "examMaxMultipleChoice",
      label: "Ko'p javobli savollar, ko'pi bilan",
      min: 0,
      max: 50,
    },
    { key: "freeSampleCount", label: "Bepul namuna savollar", min: 0, max: 50 },
  ];

function Settings({
  subject: s,
  onChange,
}: {
  subject: Subject;
  onChange: (s: Subject) => void;
}) {
  const [form, setForm] = useState<Record<SettingKey, string>>(
    () =>
      Object.fromEntries(
        SETTINGS.map(({ key }) => [key, String(s[key])]),
      ) as Record<SettingKey, string>,
  );
  const { patch, error, saved, busy } = usePatch(s.id, onChange);

  const values = Object.fromEntries(
    SETTINGS.map(({ key }) => [key, Number(form[key])]),
  ) as SubjectSettings;
  const outOfRange = SETTINGS.find(
    ({ key, min, max }) =>
      form[key] === "" || values[key] < min || values[key] > max,
  );
  const maxMultiple = Math.floor(values.examQuestionCount / 2);
  const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
  const total = num(values.examQuestionCount * 1.2);
  const pass = num(values.examQuestionCount * 1.2 * 0.7);
  const problem = outOfRange
    ? `${outOfRange.label}: ${outOfRange.min} dan ${outOfRange.max} gacha`
    : values.examMaxMultipleChoice > maxMultiple
      ? `Ko'p javobli savollar savollar sonining yarmidan oshmaydi: ko'pi bilan ${maxMultiple}`
      : null;

  return (
    <form
      className={styles.card}
      onSubmit={(e) => {
        e.preventDefault();
        if (!problem) void patch(values);
      }}
    >
      <h2 className={styles.cardTitle}>Imtihon sozlamalari</h2>
      <p className={styles.muted}>
        O&apos;zgarish faqat yangi urinishlarga ta&apos;sir qiladi; tugagan
        natijalar o&apos;zgarmaydi.
      </p>
      <div className={styles.form}>
        {SETTINGS.map(({ key, label, min, max }) => (
          <Field key={key} label={label}>
            <input
              className={styles.input}
              inputMode="numeric"
              value={form[key]}
              aria-describedby={`${key}-range`}
              onChange={(e) =>
                setForm({ ...form, [key]: e.target.value.replace(/\D/g, "") })
              }
            />
            <span id={`${key}-range`} className={styles.hint}>
              {min}–{max}
            </span>
          </Field>
        ))}
      </div>
      <p className={styles.muted}>
        Jami ball: {total} (har savol 1,2 ball) · O&apos;tish: 70%, ya&apos;ni{" "}
        {pass} ball. Bu qiymatlar savollar soniga qarab avtomatik hisoblanadi.
      </p>
      <div className={styles.form}>
        <button
          type="submit"
          className={styles.button}
          disabled={!!problem || busy}
        >
          Saqlash
        </button>
        {saved && !error && !problem && (
          <span className={styles.muted}>Saqlandi</span>
        )}
      </div>
      {problem && <p className={styles.error}>{problem}</p>}
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

