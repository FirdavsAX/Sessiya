"use client";

import { useEffect, useState, type FormEvent } from "react";
import { adminApi, formatDate, type AdminCode, type SubjectOption } from "@/lib/admin";
import { Field } from "../universities/universities-admin";
import { Chips, PageHeader, Pill } from "../ui";
import styles from "../admin.module.css";

const EXPIRY = [
  { days: 0, label: "Muddatsiz" },
  { days: 30, label: "1 oy" },
  { days: 90, label: "3 oy" },
  { days: 180, label: "6 oy" },
  { days: 365, label: "1 yil" },
];

type Tab = "unused" | "used";

/** Figma A·15: make N one-time codes for a subject (D72) and see which were used. */
export default function CodesAdmin() {
  const [subjects, setSubjects] = useState<SubjectOption[] | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [codes, setCodes] = useState<{ for: string; list: AdminCode[] } | null>(null);
  const [tab, setTab] = useState<Tab>("unused");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void adminApi<SubjectOption[]>("/subjects").then((r) => {
      if (!active) return;
      if (r.ok) setSubjects(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!subjectId) return;
    let active = true;
    void adminApi<AdminCode[]>(`/subjects/${subjectId}/codes`).then((r) => {
      if (!active) return;
      if (r.ok) setCodes({ for: subjectId, list: r.data });
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [subjectId]);

  const subject = subjects?.find((s) => s.id === subjectId);
  const all = codes?.for === subjectId ? codes.list : null;
  const unused = all?.filter((c) => !c.redeemedAt) ?? [];
  const used = all?.filter((c) => c.redeemedAt) ?? [];
  const shown = tab === "unused" ? unused : used;

  async function copy(text: string, key: string) {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  }

  function downloadCsv() {
    if (!all || !subject) return;
    const rows = [
      ["code", "subject", "created", "expires", "used_at", "used_by"],
      ...all.map((c) => [
        c.code,
        subject.name,
        c.createdAt,
        c.expiresAt ?? "",
        c.redeemedAt ?? "",
        c.redeemedBy ? (c.redeemedBy.telegramUsername ? `@${c.redeemedBy.telegramUsername}` : c.redeemedBy.displayName) : "",
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `kodlar-${subject.code ?? subject.name}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader
        title="Faollashtirish kodlari"
        subtitle="Har kod bitta fanni bir marta ochadi. Talaba kodni saytda kiritadi."
      />

      <CreateCodes
        subjects={subjects}
        subjectId={subjectId}
        onSubject={(id) => {
          setSubjectId(id);
          setTab("unused");
        }}
        onCreated={(made) => {
          setCodes((c) => ({ for: subjectId, list: [...made, ...(c?.for === subjectId ? c.list : [])] }));
          setTab("unused");
        }}
      />

      {error && <p className={styles.error}>{error}</p>}
      {subjectId && all === null && <p className={styles.muted}>Yuklanmoqda…</p>}
      {all && (
        <>
          <Chips
            value={tab}
            options={[
              { value: "unused", label: `Ishlatilmagan · ${unused.length}` },
              { value: "used", label: `Ishlatilgan · ${used.length}` },
            ]}
            onChange={setTab}
          />
          {shown.length === 0 ? (
            <p className={styles.muted}>{tab === "unused" ? "Bo'sh kod yo'q." : "Hali hech kim kod ishlatmagan."}</p>
          ) : (
            <div className={styles.listRows}>
              {shown.map((c) => {
                const expired = !c.redeemedAt && c.expiresAt && new Date(c.expiresAt) <= new Date();
                return (
                  <div key={c.id} className={styles.listRow}>
                    <span className={styles.listText}>
                      <span className={`${styles.listTitle} ${styles.code}`}>{c.code}</span>
                      <span className={styles.listMeta}>
                        {[
                          subject?.name,
                          formatDate(c.createdAt),
                          c.expiresAt && `${formatDate(c.expiresAt)} gacha`,
                          c.redeemedAt && `ishlatildi ${formatDate(c.redeemedAt, true)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {c.redeemedBy ? (
                      <Pill tone="on">
                        {c.redeemedBy.telegramUsername ? `@${c.redeemedBy.telegramUsername}` : c.redeemedBy.displayName}
                      </Pill>
                    ) : expired ? (
                      <Pill tone="danger">Muddati o&apos;tgan</Pill>
                    ) : (
                      <Pill tone="off">Bo&apos;sh</Pill>
                    )}
                    {!c.redeemedAt && (
                      <button type="button" className={styles.ghost} onClick={() => copy(c.code, c.id)}>
                        {copied === c.id ? "Nusxalandi" : "Nusxa"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className={styles.cardButtons}>
            {tab === "unused" && unused.length > 0 && (
              <button
                type="button"
                className={styles.ghostWide}
                onClick={() => copy(unused.map((c) => c.code).join("\n"), "all")}
              >
                {copied === "all" ? "Nusxalandi" : "Hammasini nusxalash"}
              </button>
            )}
            <button type="button" className={styles.ghostWide} onClick={downloadCsv}>
              CSV yuklab olish
            </button>
          </div>
        </>
      )}
    </>
  );
}

function CreateCodes({
  subjects,
  subjectId,
  onSubject,
  onCreated,
}: {
  subjects: SubjectOption[] | null;
  subjectId: string;
  onSubject: (id: string) => void;
  onCreated: (codes: AdminCode[]) => void;
}) {
  const [count, setCount] = useState("20");
  const [days, setDays] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(count);
  const ready = subjectId && Number.isInteger(n) && n >= 1 && n <= 200;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi<AdminCode[]>(`/subjects/${subjectId}/codes`, "POST", {
      count: n,
      ...(days && { expiresAt: new Date(Date.now() + days * 86_400_000).toISOString() }),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    onCreated(r.data);
  }

  return (
    <form className={styles.card} onSubmit={submit}>
      <h2 className={styles.cardTitle}>Yangi kodlar</h2>
      <Field label="Fan">
        <select className={styles.input} value={subjectId} onChange={(e) => onSubject(e.target.value)}>
          <option value="">{subjects ? "Tanlang" : "Yuklanmoqda…"}</option>
          {subjects?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.place}
            </option>
          ))}
        </select>
      </Field>
      <div className={styles.form}>
        <Field label="Soni (1–200)">
          <input
            className={styles.input}
            inputMode="numeric"
            value={count}
            onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <Field label="Muddat (ixtiyoriy)">
          <select className={styles.input} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {EXPIRY.map((x) => (
              <option key={x.days} value={x.days}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <button type="submit" className={styles.button} disabled={!ready || busy}>
        Kodlarni yaratish
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}
