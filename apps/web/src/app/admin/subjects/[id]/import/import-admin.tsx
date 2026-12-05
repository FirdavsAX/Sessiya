"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  adminApi,
  adminUpload,
  type ImportPreview,
  type ImportResult,
  type SubjectDetail,
} from "@/lib/admin";
import styles from "../../../admin.module.css";

const TEXT_EXAMPLE = `# Hujayra organoidlari

## Hujayraning energiya stansiyasi qaysi organoid?
+mitoxondriya
-ribosoma
-lizosoma
> Mitoxondriya ATF hosil qiladi.

## Mitoxondriya strukturasida farqlanadi:
+tashqi membrana
+ichki membrana
-nukleoidlar`;

const JSON_EXAMPLE = `{
  "format": "sessiya.questions.v1",
  "questions": [
    {
      "topic": "Hujayra organoidlari",
      "text": "Hujayraning energiya stansiyasi qaysi organoid?",
      "explanation": "Mitoxondriya ATF hosil qiladi.",
      "options": [
        { "text": "mitoxondriya", "correct": true },
        { "text": "ribosoma", "correct": false }
      ]
    }
  ]
}`;

/**
 * Question import (D69): choose a file, check the preview, publish. Questions
 * with errors are skipped; duplicates are skipped unless ticked.
 */
export default function ImportAdmin({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [subject, setSubject] = useState<SubjectDetail | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [include, setInclude] = useState<Set<number>>(new Set());
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void adminApi<SubjectDetail>(`/subjects/${id}`).then((r) => {
      if (r.ok) setSubject(r.data);
      else setError(r.error);
    });
  }, [id, result]);

  async function check(f: File) {
    setFile(f);
    setPreview(null);
    setResult(null);
    setInclude(new Set());
    setBusy(true);
    const form = new FormData();
    form.append("file", f);
    const r = await adminUpload<ImportPreview>(
      `/subjects/${id}/import/preview`,
      form,
    );
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    setPreview(r.data);
  }

  async function publish() {
    if (!file) return;
    setBusy(true);
    const form = new FormData();
    form.append("file", file);
    form.append("includeDuplicates", JSON.stringify([...include]));
    const r = await adminUpload<ImportResult>(
      `/subjects/${id}/import/commit`,
      form,
    );
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    setResult(r.data);
    setPreview(null);
    setFile(null);
  }

  const toggle = (at: number) =>
    setInclude((s) => {
      const next = new Set(s);
      if (next.has(at)) next.delete(at);
      else next.add(at);
      return next;
    });

  const where = preview?.format === "json" ? "savol" : "qator";
  const count = preview
    ? preview.valid - preview.duplicates.length + include.size
    : 0;

  return (
    <>
      <div className={styles.header}>
        <Link href={`/admin/subjects/${id}`} className={styles.back}>
          ← {subject?.name ?? "Fan"}
        </Link>
        <h1 className={styles.title}>Savollarni yuklash</h1>
        <p className={styles.muted}>
          {subject
            ? `Hozir ${subject.questionCount} ta nashr qilingan savol. `
            : ""}
          Yuklangan savollar darhol nashr qilinadi va keyingi raqamlarni oladi.
        </p>
      </div>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Fayl</h2>
        <input
          type="file"
          accept=".txt,.json,text/plain,application/json"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void check(f);
            e.target.value = "";
          }}
        />
        <p className={styles.hint}>
          .txt yoki .json, UTF-8, ko&apos;pi bilan 10 MB va 5000 ta savol.
        </p>
        {busy && <p className={styles.muted}>Tekshirilmoqda…</p>}
        {error && <p className={styles.error}>{error}</p>}
        {result && (
          <p>
            <strong>{result.created} ta savol nashr qilindi</strong>
            {result.firstNumber !== null &&
              ` (#${result.firstNumber}–#${result.lastNumber})`}
            .
            {result.skippedErrors > 0 &&
              ` Xato tufayli o'tkazildi: ${result.skippedErrors}.`}
            {result.skippedDuplicates > 0 &&
              ` Takror tufayli o'tkazildi: ${result.skippedDuplicates}.`}{" "}
            <Link href={`/admin/subjects/${id}/questions`}>
              Savollar ro&apos;yxati
            </Link>
          </p>
        )}
      </section>

      {preview && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Tekshiruv: {file?.name}</h2>
          <div className={styles.stats}>
            <span>
              To&apos;g&apos;ri: <strong>{preview.valid}</strong>
            </span>
            <span>
              Xato: <strong>{preview.errors.length}</strong>
            </span>
            <span>
              Takror: <strong>{preview.duplicates.length}</strong>
            </span>
            {preview.newTopics.length > 0 && (
              <span>
                Yangi mavzular: <strong>{preview.newTopics.join(", ")}</strong>
              </span>
            )}
          </div>

          {preview.errors.length > 0 && (
            <>
              <h3 className={styles.label}>
                Xatolar (bu savollar o&apos;tkazib yuboriladi)
              </h3>
              <ul className={styles.issues}>
                {preview.errors.map((e, i) => (
                  <li key={i} className={styles.error}>
                    {e.at > 0 ? `${e.at}-${where}: ` : ""}
                    {e.message}
                  </li>
                ))}
              </ul>
            </>
          )}
          {preview.warnings.length > 0 && (
            <>
              <h3 className={styles.label}>Ogohlantirishlar</h3>
              <ul className={styles.issues}>
                {preview.warnings.map((w, i) => (
                  <li key={i}>
                    {w.at > 0 ? `${w.at}-${where}: ` : ""}
                    {w.message}
                  </li>
                ))}
              </ul>
            </>
          )}
          {preview.duplicates.length > 0 && (
            <>
              <h3 className={styles.label}>
                Takrorlar (belgilanganlari baribir qo&apos;shiladi)
              </h3>
              <ul className={styles.issues}>
                {preview.duplicates.map((d) => (
                  <li key={d.at}>
                    <label className={styles.check}>
                      <input
                        type="checkbox"
                        checked={include.has(d.at)}
                        onChange={() => toggle(d.at)}
                      />
                      {d.at}-{where}:{" "}
                      {d.firstAt === null
                        ? "fanda allaqachon bor"
                        : `faylda ${d.firstAt}-${where}da ham bor`}
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}

          {preview.questions.length > 0 && (
            <>
              <h3 className={styles.label}>Savollar</h3>
              <ul className={styles.issues}>
                {preview.questions.map((q) => (
                  <li key={q.at}>
                    <span className={styles.muted}>
                      {q.at}-{where}:
                    </span>{" "}
                    {q.text}{" "}
                    <span className={styles.muted}>
                      · {q.options} variant
                      {q.type === "MULTIPLE_CHOICE" ? " · ko'p javobli" : ""}
                      {q.topic ? ` · ${q.topic}` : ""}
                      {q.duplicate ? " · takror" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className={styles.actions}>
            <button
              className={styles.button}
              disabled={busy || count === 0}
              onClick={() => void publish()}
            >
              Nashr qilish ({count} ta savol)
            </button>
            <button
              className={styles.ghost}
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              Bekor qilish
            </button>
          </div>
        </section>
      )}

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Fayl formati</h2>
        <p className={styles.muted}>
          Matn (.txt): <code># </code> mavzu (ixtiyoriy), <code>## </code> savol
          matni, <code>+</code> to&apos;g&apos;ri variant, <code>-</code>{" "}
          noto&apos;g&apos;ri variant, <code>&gt; </code> izoh (ixtiyoriy).
          Bitta <code>+</code> bo&apos;lsa bitta javobli, bir nechta bo&apos;lsa
          ko&apos;p javobli savol. Har savolda kamida 2 variant va 1
          to&apos;g&apos;ri javob bo&apos;lishi kerak.
        </p>
        <pre className={styles.pre}>{TEXT_EXAMPLE}</pre>
        <p className={styles.muted}>JSON (.json) ham qabul qilinadi:</p>
        <pre className={styles.pre}>{JSON_EXAMPLE}</pre>
      </section>
    </>
  );
}
