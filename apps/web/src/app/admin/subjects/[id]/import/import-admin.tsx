"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  adminApi,
  adminUpload,
  type ImportPreview,
  type ImportResult,
  type SubjectDetail,
} from "@/lib/admin";
import { TYPE_LABEL } from "@/lib/hotspot";
import { isPlacement } from "@/lib/placement";
import { QuestionPicture } from "../../../../question-picture";
import { questionLine } from "@/lib/question-text";
import styles from "../../../admin.module.css";
import { imageNames, matchImages, uploadImages } from "./import-images";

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
      "text": "Hujayraning energiya stansiyasi qaysi organoid?",
      "explanation": "Mitoxondriya ATF hosil qiladi.",
      "options": [
        { "text": "mitoxondriya", "correct": true },
        { "text": "ribosoma", "correct": false }
      ]
    },
    {
      "text": "Rasmda qaysi suyak ko'rsatilgan?",
      "image": "images/img_001.jpg",
      "options": [
        { "text": "son suyagi", "correct": true },
        { "text": "yelka suyagi", "correct": false }
      ]
    },
    {
      "type": "MATCHING",
      "text": "Mos keluvchisini toping",
      "pairs": [
        { "left": "yurak", "right": "qon haydaydi" },
        { "left": "o'pka", "right": "gaz almashadi" }
      ]
    },
    {
      "type": "ORDERING",
      "text": "To'g'ri ketma-ketlikni tuzing",
      "items": ["birinchi", "ikkinchi", "uchinchi"]
    }
  ]
}`;

/**
 * Question import (D69): choose a file, check the preview, publish. Questions
 * with errors are skipped; duplicates are skipped unless ticked. When the file
 * names pictures (D140) they are chosen and uploaded next, and the file is
 * checked again with them.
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
  // The pictures the file names, and the ids of those already uploaded
  const [names, setNames] = useState<string[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<string | null>(null);
  const uploaded = useRef(new Map<string, string>());

  useEffect(() => {
    void adminApi<SubjectDetail>(`/subjects/${id}`).then((r) => {
      if (r.ok) setSubject(r.data);
      else setError(r.error);
    });
  }, [id, result]);

  async function choose(f: File) {
    setFile(f);
    setPreview(null);
    setResult(null);
    setImages({});
    setNames([]);
    setBusy(true);
    // An unreadable file is refused by the check itself
    setNames(imageNames(await f.text().catch(() => "")));
    await check(f, {});
  }

  async function addImages(chosen: File[]) {
    if (!file) return;
    const files = matchImages(names, chosen);
    if (files.size === 0)
      return setError("Tanlangan fayllar orasida savollarda nomi yozilgan rasm topilmadi");
    setBusy(true);
    setError(null);
    const r = await uploadImages(files, uploaded.current, (n, total) =>
      setProgress(`Rasmlar yuklanmoqda: ${n} / ${total}`),
    );
    setProgress(null);
    setBusy(false);
    if ("error" in r) return setError(r.error);
    const all = { ...images, ...r.ids };
    setImages(all);
    await check(file, all);
  }

  async function check(f: File, withImages: Record<string, string>) {
    setInclude(new Set());
    setBusy(true);
    const form = new FormData();
    form.append("file", f);
    form.append("images", JSON.stringify(withImages));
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
    form.append("images", JSON.stringify(images));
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
    setNames([]);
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
  const missing = names.filter((n) => !images[n]);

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
            if (f) void choose(f);
            e.target.value = "";
          }}
        />
        <p className={styles.hint}>
          .txt yoki .json, UTF-8, ko&apos;pi bilan 10 MB va 5000 ta savol.
        </p>
        {names.length > 0 && (
          <>
            <h3 className={styles.label}>
              Rasmlar: {names.length - missing.length} / {names.length} yuklangan
            </h3>
            {missing.length > 0 && (
              <>
                <div className={styles.stats}>
                  <label>
                    Papkani tanlash{" "}
                    <input
                      type="file"
                      webkitdirectory=""
                      disabled={busy}
                      onChange={(e) => {
                        const files = [...(e.target.files ?? [])];
                        e.target.value = "";
                        if (files.length) void addImages(files);
                      }}
                    />
                  </label>
                  <label>
                    yoki rasmlarni{" "}
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      disabled={busy}
                      onChange={(e) => {
                        const files = [...(e.target.files ?? [])];
                        e.target.value = "";
                        if (files.length) void addImages(files);
                      }}
                    />
                  </label>
                </div>
                <p className={styles.hint}>
                  Rasm savolga fayldagi nomi bo&apos;yicha biriktiriladi. Yuklanmagan rasmli savol
                  o&apos;tkazib yuboriladi. Qolgani: {missing.slice(0, 5).join(", ")}
                  {missing.length > 5 && ` va yana ${missing.length - 5} ta`}
                </p>
              </>
            )}
          </>
        )}
        {busy && <p className={styles.muted}>{progress ?? "Tekshirilmoqda…"}</p>}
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
                    {questionLine(q.text)}{" "}
                    <span className={styles.muted}>
                      {q.type !== "HOTSPOT" &&
                        `· ${q.options} ${isPlacement(q.type) ? "qator" : "variant"}`}
                      {q.type !== "SINGLE_CHOICE" &&
                        ` · ${TYPE_LABEL[q.type].toLowerCase()}`}
                      {q.duplicate ? " · takror" : ""}
                    </span>
                    {q.image && (
                      <div style={{ maxWidth: 220 }}>
                        <QuestionPicture image={q.image} />
                      </div>
                    )}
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
          Matn (.txt): <code>## </code> savol
          matni, <code>+</code> to&apos;g&apos;ri variant, <code>-</code>{" "}
          noto&apos;g&apos;ri variant, <code>&gt; </code> izoh (ixtiyoriy).
          Bitta <code>+</code> bo&apos;lsa bitta javobli, bir nechta bo&apos;lsa
          ko&apos;p javobli savol. Har savolda kamida 2 variant va 1
          to&apos;g&apos;ri javob bo&apos;lishi kerak.
        </p>
        <pre className={styles.pre}>{TEXT_EXAMPLE}</pre>
        <p className={styles.muted}>
          JSON (.json) ham qabul qilinadi. Rasmli savol, moslashtirish (<code>pairs</code>) va
          ketma-ketlik (<code>items</code>, to&apos;g&apos;ri tartibda) faqat JSON orqali
          yuklanadi:
        </p>
        <pre className={styles.pre}>{JSON_EXAMPLE}</pre>
      </section>
    </>
  );
}
