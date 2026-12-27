"use client";

import { use, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  adminApi,
  subjectsHref,
  termLabel,
  type Deleted,
  type Subject,
  type SubjectDetail,
  type SubjectSettings,
} from "@/lib/admin";
import { Field } from "../../universities/universities-admin";
import { PriceField, priceReady } from "../../ui";
import { Sheet } from "../../sheet";
import SubjectTeachers from "../../savolchi/subject-teachers";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

/**
 * One subject: details, exam settings (docs/05, D65) and publishing. An
 * archived subject is read-only: it can only be restored or deleted for good.
 */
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
  if (!subject) return <Loading size={32} />;

  const merge = (s: Subject) => setSubject((d) => d && { ...d, ...s });
  const back = subject.archivedAt
    ? { href: "/admin/subjects/archived", label: "Arxiv" }
    : {
        href: subjectsHref({
          university: subject.university.id,
          program: subject.term.program.id,
          term: subject.term.id,
        }),
        label: "Fanlar",
      };

  return (
    <>
      <div className={styles.header}>
        <Link href={back.href} className={styles.back}>
          ← {back.label}
        </Link>
        <h1 className={styles.title}>{subject.name}</h1>
        <p className={styles.muted}>
          {subject.university.name} · {subject.term.program.name}
          {subject.university.kind === "SCHOOL"
            ? " · Maktab fani"
            : ` · ${termLabel(subject.term)}`}
        </p>
      </div>

      {subject.archivedAt ? (
        <Archived subject={subject} onChange={merge} />
      ) : (
        <Active subject={subject} onChange={merge} />
      )}
    </>
  );
}

function Active({
  subject,
  onChange: merge,
}: {
  subject: SubjectDetail;
  onChange: (s: Subject) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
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
              href={`/admin/subjects/${subject.id}/samples`}
              className={styles.ghostLink}
            >
              Bepul namunalar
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
      <SubjectTeachers subjectId={subject.id} universityId={subject.university.id} />
      <Details subject={subject} onChange={merge} />
      <Settings subject={subject} onChange={merge} />

      <div className={styles.dangerZone}>
        <span className={styles.muted}>
          Fan endi kerak bo&apos;lmasa, avval arxivga o&apos;tkaziladi.
        </span>
        <button
          type="button"
          className={styles.dangerText}
          onClick={() => setConfirm(true)}
        >
          Arxivga o&apos;tkazish
        </button>
      </div>
      <Sheet
        open={confirm}
        title="Fanni arxivlash"
        onClose={() => setConfirm(false)}
      >
        <ConfirmForm
          text="Fan katalogdan, talabalarning fanlari ro'yxatidan va yangi testlardan darhol yo'qoladi; kodlar va kirish berish ishlamaydi. Xaridlar, to'lovlar, natijalar va ballar saqlanadi. Fanni arxivdan tiklasa, sotib olganlarga kirish qaytadi."
          button="Arxivga o'tkazish"
          path={`/subjects/${subject.id}/archive`}
          method="POST"
          onDone={(s) => {
            setConfirm(false);
            merge(s as Subject);
          }}
        />
      </Sheet>
    </>
  );
}

/** The archive view of one subject: restore it, or delete it for good. */
function Archived({
  subject,
  onChange,
}: {
  subject: SubjectDetail;
  onChange: (s: Subject) => void;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function restore() {
    setBusy(true);
    const r = await adminApi<Subject>(`/subjects/${subject.id}/restore`, "POST");
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    onChange(r.data);
  }

  return (
    <>
      <section className={styles.card}>
        <div className={styles.cardHead}>
          <div>
            <h2 className={styles.cardTitle}>
              <span className={styles.badge}>Arxivda</span>
            </h2>
            <p className={styles.muted}>
              Talabalarga ko&apos;rinmaydi, sotib olganlar ham kira olmaydi.
              Xaridlar, natijalar va ballar saqlangan. Tiklansa, fan avvalgi
              holatiga qaytadi (
              {`${subject.isPublished ? "nashr qilingan" : "qoralama"}, ${subject.questionCount} savol`}
              ).
            </p>
          </div>
          <button
            type="button"
            className={styles.button}
            disabled={busy}
            onClick={() => void restore()}
          >
            Tiklash
          </button>
        </div>
        {error && <p className={styles.error}>{error}</p>}
      </section>
      <div className={styles.dangerZone}>
        <Link
          href={`/admin/subjects/${subject.id}/questions`}
          className={styles.ghostLink}
        >
          Savollar
        </Link>
        <button
          type="button"
          className={styles.dangerText}
          onClick={() => setConfirm(true)}
        >
          Butunlay o&apos;chirish
        </button>
      </div>
      <Sheet
        open={confirm}
        title="Fanni butunlay o'chirish"
        onClose={() => setConfirm(false)}
      >
        <ConfirmForm
          danger
          text="Buni ortga qaytarib bo'lmaydi. Fan tarixi bo'lmasa (xarid, kod, urinish, duel), savollari bilan birga o'chadi. Tarixi bo'lsa, xaridlar, to'lovlar va natijalar o'zgarmaydi, fan esa hamma joydan butunlay yashiriladi. Fan nomi shu semestrda band bo'lib qoladi."
          button="Butunlay o'chirish"
          confirmText={subject.name}
          path={`/subjects/${subject.id}`}
          method="DELETE"
          onDone={() => {
            setConfirm(false);
            router.replace("/admin/subjects/archived");
          }}
        />
      </Sheet>
    </>
  );
}

/** A warning and one button; a permanent action also asks to type the name. */
function ConfirmForm({
  text,
  button,
  path,
  method,
  danger,
  confirmText,
  onDone,
}: {
  text: string;
  button: string;
  path: string;
  method: string;
  danger?: boolean;
  confirmText?: string;
  onDone: (data: Subject | Deleted) => void;
}) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = !confirmText || typed.trim() === confirmText.trim();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const r = await adminApi<Subject | Deleted>(path, method);
    setBusy(false);
    if (!r.ok)
      return setError(
        r.status === 409 ? "Holati o'zgargan. Sahifani yangilang" : r.error,
      );
    onDone(r.data);
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={danger ? styles.noticeDanger : styles.notice}>{text}</p>
      {confirmText && (
        <Field label={`Tasdiqlash uchun fan nomini yozing: ${confirmText}`}>
          <input
            className={styles.input}
            value={typed}
            autoComplete="off"
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
      )}
      <button
        type="submit"
        className={danger ? styles.buttonDanger : styles.button}
        disabled={!ready || busy}
      >
        {button}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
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
    form.name.trim() !== "" && priceReady(form.price);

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
          <span className={styles.hint}>Talabaga ham ko&apos;rinadi</span>
        </Field>
        <PriceField
          price={form.price}
          small
          onChange={(price) => setForm({ ...form, price })}
        />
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
  // The platform's rule comes from the API (D138): the form only scales it to the typed question count
  const perQuestion = s.examTotalPoints / s.examQuestionCount;
  const total = values.examQuestionCount * perQuestion;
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
        Jami ball: {num(total)} (har savol {num(perQuestion)} ball) · O&apos;tish:{" "}
        {s.examPassPercent}%, ya&apos;ni {num((total * s.examPassPercent) / 100)} ball. Bu
        qiymatlar hamma fanda bir xil. Nazoratlarda ularni yaratgan odam belgilaydi.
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

