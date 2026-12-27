"use client";

import { use, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  adminApi,
  formatDate,
  type AdminQuestion,
  type QuestionPage,
  type QuestionRef,
  type QuestionStatus,
  type SubjectDetail,
} from "@/lib/admin";
import { TYPE_LABEL } from "@/lib/hotspot";
import { isPlacement } from "@/lib/placement";
import { MarkedPicture, QuestionPicture } from "../../../../question-picture";
import { QuestionText } from "../../../../question-text";
import { questionLine } from "@/lib/question-text";
import { BulkBar, type Selection } from "./bulk-bar";
import { HotspotForm } from "./hotspot-form";
import { Field } from "../../../universities/universities-admin";
import styles from "../../../admin.module.css";
import { Loading } from "../../../../spinner";

const STATUS_LABEL: Record<QuestionStatus, string> = {
  DRAFT: "Qoralama",
  PUBLISHED: "Nashr qilingan",
  ARCHIVED: "Arxiv",
};

/**
 * Questions of a subject (D70): find one by its permanent number or text, then
 * fix it (a copy replaces it and keeps the number) or archive it. An archived
 * one can be restored or deleted for good. Admins only: agents no longer fix
 * questions (D128).
 */
export default function QuestionsAdmin({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const api = adminApi;
  const [subject, setSubject] = useState<{ name: string } | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | QuestionStatus>("PUBLISHED");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<QuestionPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [adding, setAdding] = useState(false);
  // Ticked questions, on any page and across searches; another status clears them
  const [selected, setSelected] = useState<Selection>(new Map());
  const [selecting, setSelecting] = useState(false);

  useEffect(() => {
    void adminApi<SubjectDetail>(`/subjects/${id}`).then((r) => {
      if (r.ok) setSubject(r.data);
      else setError(r.error);
    });
  }, [id]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const p = new URLSearchParams({ page: String(page) });
      if (q.trim()) p.set("q", q.trim());
      if (status) p.set("status", status);
      void api<QuestionPage>(
        `/subjects/${id}/questions?${p.toString()}`,
      ).then((r) => {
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
  }, [api, id, q, status, page, reload]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filter =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  const query = () => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (status) p.set("status", status);
    return p;
  };
  const changeStatus = (v: "" | QuestionStatus) => {
    filter(setStatus)(v);
    setSelected(new Map());
  };
  const toggle = (x: QuestionRef, on: boolean) =>
    setSelected((old) => {
      const next = new Map(old);
      if (on) next.set(x.id, x.status);
      else next.delete(x.id);
      return next;
    });

  /** Ticks everything the filter matches, on every page. */
  async function selectAll() {
    setSelecting(true);
    const r = await adminApi<QuestionRef[]>(
      `/subjects/${id}/questions/ids?${query().toString()}`,
    );
    setSelecting(false);
    if (!r.ok) return setError(r.error);
    setSelected((old) => new Map([...old, ...r.data.map((x) => [x.id, x.status] as const)]));
  }

  const onPage = data?.items.filter((x) => selected.has(x.id)).length ?? 0;
  const allSelected =
    !!data && data.total > 0 && onPage === data.items.length && selected.size >= data.total;

  return (
    <>
      <div className={styles.header}>
        <Link
          href={`/admin/subjects/${id}`}
          className={styles.back}
        >
          ← {subject?.name ?? "Fan"}
        </Link>
        <h1 className={styles.title}>
          Savollar
        </h1>
        <p className={styles.muted}>
          Har savolning doimiy raqami bor. Tuzatilgan savol o&apos;sha raqamni
          saqlaydi, eskisi arxivga o&apos;tadi.
        </p>
      </div>

      <div className={styles.form}>
        <Field label="Qidirish">
          <input
            className={styles.input}
            placeholder="Raqam (masalan 123) yoki matn"
            value={q}
            maxLength={200}
            onChange={(e) => filter(setQ)(e.target.value)}
          />
        </Field>
        <Field label="Holat" small>
          <select
            className={styles.input}
            value={status}
            onChange={(e) =>
              changeStatus(e.target.value as "" | QuestionStatus)
            }
          >
            <option value="PUBLISHED">Nashr qilingan</option>
            <option value="ARCHIVED">Arxiv</option>
            <option value="">Hammasi</option>
          </select>
        </Field>
      </div>

      {adding ? (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Yangi nuqtali savol</h2>
          <HotspotForm
            subjectId={id}
            onCancel={() => setAdding(false)}
            onDone={() => {
              setAdding(false);
              setReload((n) => n + 1);
            }}
          />
        </section>
      ) : (
        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={() => setAdding(true)}>
            + Nuqtali savol
          </button>
          <Link href={`/admin/subjects/${id}/samples`} className={`${styles.ghostLink} ${styles.compact}`}>
            Bepul namunalar
          </Link>
        </div>
      )}

      {error && <p className={styles.error}>{error}</p>}
      {!data && !error && <Loading size={32} />}
      {data && (
        <section className={styles.card}>
          <p className={styles.muted}>
            {data.total} ta savol
            {data.total === 0 && (
              <>
                {" "}
                ·{" "}
                <Link href={`/admin/subjects/${id}/import`}>
                  Savollarni yuklash
                </Link>
              </>
            )}
          </p>
          {data.total > 0 && (
            <label className={styles.check}>
              <input
                type="checkbox"
                className={styles.selectBox}
                checked={allSelected}
                disabled={selecting}
                ref={(el) => {
                  if (el) el.indeterminate = selected.size > 0 && !allSelected;
                }}
                onChange={() =>
                  allSelected ? setSelected(new Map()) : void selectAll()
                }
              />
              Hammasini tanlash ({data.total})
            </label>
          )}
          {data.items.map((item) => (
            <QuestionItem
              key={item.id}
              question={item}
              selected={selected.has(item.id)}
              onSelect={(on) => toggle(item, on)}
              onChange={() => {
                toggle(item, false);
                setReload((n) => n + 1);
              }}
            />
          ))}
          {pages > 1 && (
            <div className={styles.actions}>
              <button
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
      <BulkBar
        subjectId={id}
        selected={selected}
        onClear={() => setSelected(new Map())}
        onDone={() => {
          setSelected(new Map());
          setPage(1);
          setReload((n) => n + 1);
        }}
        onOpenArchive={() => changeStatus("ARCHIVED")}
      />
    </>
  );
}

function QuestionItem({
  question: x,
  selected,
  onSelect,
  onChange,
}: {
  question: AdminQuestion;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onChange: () => void;
}) {
  const [mode, setMode] = useState<"view" | "fix" | "archive" | "delete">(
    "view",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(path: string, method: string, conflict: string) {
    setBusy(true);
    const r = await adminApi<unknown>(path, method);
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? conflict : r.error);
    setError(null);
    setMode("view");
    onChange();
  }
  const archive = () =>
    act(`/questions/${x.id}/archive`, "POST", "Savol allaqachon arxivda");
  const restore = () =>
    act(
      `/questions/${x.id}/restore`,
      "POST",
      "Tiklab bo'lmadi: shu raqamda boshqa faol savol bor",
    );
  const remove = () =>
    act(
      `/questions/${x.id}`,
      "DELETE",
      "O'chirib bo'lmadi: savol arxivda emas. Sahifani yangilang",
    );

  return (
    <div className={styles.question}>
      <div className={styles.questionHead}>
        <input
          type="checkbox"
          className={styles.selectBox}
          aria-label={`#${x.position} savolni tanlash`}
          checked={selected}
          onChange={(e) => onSelect(e.target.checked)}
        />
        <span className={styles.number}>#{x.position}</span>
        <p className={styles.questionText}>{questionLine(x.text)}</p>
        {x.type !== "SINGLE_CHOICE" && (
          <span className={styles.badge}>{TYPE_LABEL[x.type]}</span>
        )}
        {x.isSample && <span className={styles.badge}>Namuna</span>}
        {x.status !== "PUBLISHED" && (
          <span className={styles.badge}>{STATUS_LABEL[x.status]}</span>
        )}
      </div>
      {mode === "fix" && x.type === "HOTSPOT" ? (
        <HotspotForm
          question={x}
          onCancel={() => setMode("view")}
          onDone={() => {
            setMode("view");
            onChange();
          }}
        />
      ) : mode === "fix" ? (
        <FixForm
          question={x}
          onCancel={() => setMode("view")}
          onDone={() => {
            setMode("view");
            onChange();
          }}
        />
      ) : (
        <>
          <QuestionText text={x.text} tablesOnly />
          {x.image && (
            <div style={{ maxWidth: 420 }}>
              {x.areas ? <MarkedPicture image={x.image} areas={x.areas} points={[]} /> : <QuestionPicture image={x.image} />}
            </div>
          )}
          <ul className={styles.options}>
            {x.options.map((o) => (
              <li key={o.id} data-correct={o.isCorrect || undefined}>
                {x.type === "ORDERING" ? `${o.position}.` : o.isCorrect ? "✓" : "–"}{" "}
                {o.prompt && `${o.prompt} ↔ `}
                {o.text}
              </li>
            ))}
          </ul>
          {x.explanation && (
            <p className={`${styles.muted} ${styles.options}`}>
              Izoh: {x.explanation}
            </p>
          )}
          {x.replacesId && (
            <p className={`${styles.hint} ${styles.options}`}>
              Tuzatilgan {formatDate(x.createdAt, true)}
              {x.createdBy &&
                ` · ${x.createdBy.displayName}${x.createdBy.role === "AGENT" ? " (agent)" : ""}`}
            </p>
          )}
          {x.status === "PUBLISHED" && (
            <div className={styles.actions}>
              {mode === "archive" ? (
                <>
                  <span className={styles.muted}>
                    Arxivga o&apos;tkazilsinmi? Talabalarga boshqa chiqmaydi.
                  </span>
                  <button
                    className={styles.button}
                    disabled={busy}
                    onClick={() => void archive()}
                  >
                    Ha, arxivga
                  </button>
                  <button
                    className={styles.ghost}
                    onClick={() => setMode("view")}
                  >
                    Yo&apos;q
                  </button>
                </>
              ) : (
                <>
                  <button
                    className={styles.ghost}
                    onClick={() => setMode("fix")}
                  >
                    Tuzatish
                  </button>
                  <button
                    className={styles.ghost}
                    onClick={() => setMode("archive")}
                  >
                    Arxivga
                  </button>
                </>
              )}
            </div>
          )}
          {x.status === "ARCHIVED" && (
            <div className={styles.actions}>
              {mode === "delete" ? (
                <>
                  <span className={styles.error}>
                    Butunlay o&apos;chirilsinmi? Qaytarib bo&apos;lmaydi.
                    Tugagan urinishlar va natijalar o&apos;zgarmaydi.
                  </span>
                  <button
                    className={styles.buttonDanger}
                    disabled={busy}
                    onClick={() => void remove()}
                  >
                    Ha, o&apos;chirish
                  </button>
                  <button
                    className={styles.ghost}
                    onClick={() => setMode("view")}
                  >
                    Yo&apos;q
                  </button>
                </>
              ) : (
                <>
                  {x.replacedBy ? (
                    <span className={styles.hint}>
                      Tuzatilgan nusxasi bor, tiklanmaydi
                    </span>
                  ) : (
                    <button
                      className={styles.ghost}
                      disabled={busy}
                      onClick={() => void restore()}
                    >
                      Tiklash
                    </button>
                  )}
                  <button
                    className={styles.dangerText}
                    onClick={() => setMode("delete")}
                  >
                    Butunlay o&apos;chirish
                  </button>
                </>
              )}
            </div>
          )}
          {error && <p className={styles.error}>{error}</p>}
        </>
      )}
    </div>
  );
}

function FixForm({
  question: x,
  onCancel,
  onDone,
}: {
  question: AdminQuestion;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState(x.text);
  const [explanation, setExplanation] = useState(x.explanation ?? "");
  const [options, setOptions] = useState(
    x.options.map((o) => ({
      text: o.text,
      correct: o.isCorrect,
      ...(o.prompt !== null && { prompt: o.prompt }),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Matching and ordering (D142): every row is right, its place is what counts
  const placement = isPlacement(x.type);
  const matching = x.type === "MATCHING";

  /** Moves a row one place up: the order is the answer. */
  const moveUp = (i: number) =>
    setOptions((list) =>
      list.map((o, j) => (j === i - 1 ? list[i]! : j === i ? list[i - 1]! : o)),
    );

  const setOption = (
    i: number,
    patch: Partial<{ text: string; correct: boolean; prompt: string }>,
  ) =>
    setOptions((list) =>
      list.map((o, j) => (j === i ? { ...o, ...patch } : o)),
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const api = adminApi;
    const r = await api<AdminQuestion>(`/questions/${x.id}/fix`, "POST", {
      text,
      explanation: explanation.trim() || null,
      options,
    });
    setBusy(false);
    if (!r.ok)
      return setError(
        r.status === 400
          ? placement
            ? "Savolni tekshiring: 2–10 qator, bo'sh yoki takror qator bo'lmasin"
            : "Savolni tekshiring: kamida 2 variant va 1 to'g'ri javob kerak"
          : r.status === 403
            ? "Bu fan sizga endi biriktirilmagan"
            : r.status === 409
              ? "Savolni kimdir hozirgina tuzatdi. Sahifani yangilang"
              : r.error,
      );
    onDone();
  }

  return (
    <form className={styles.list} onSubmit={(e) => void submit(e)}>
      <Field label="Savol matni">
        <textarea
          className={styles.textarea}
          value={text}
          maxLength={5000}
          required
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      {options.map((o, i) => (
        <div key={i} className={styles.actions}>
          {placement ? (
            <span className={styles.number}>{i + 1}</span>
          ) : (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={o.correct}
                onChange={(e) => setOption(i, { correct: e.target.checked })}
              />
              To&apos;g&apos;ri
            </label>
          )}
          {matching && (
            <input
              className={`${styles.input} ${styles.grow}`}
              aria-label={`${i + 1}-juftlikning chap tomoni`}
              value={o.prompt ?? ""}
              maxLength={1000}
              required
              onChange={(e) => setOption(i, { prompt: e.target.value })}
            />
          )}
          <input
            className={`${styles.input} ${styles.grow}`}
            value={o.text}
            maxLength={1000}
            required
            onChange={(e) => setOption(i, { text: e.target.value })}
          />
          {x.type === "ORDERING" && (
            <button
              type="button"
              className={styles.ghost}
              aria-label={`${i + 1}-qatorni yuqoriga`}
              disabled={i === 0}
              onClick={() => moveUp(i)}
            >
              ↑
            </button>
          )}
          <button
            type="button"
            className={styles.ghost}
            disabled={options.length <= 2}
            onClick={() => setOptions((list) => list.filter((_, j) => j !== i))}
          >
            O&apos;chirish
          </button>
        </div>
      ))}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.ghost}
          disabled={placement && options.length >= 10}
          onClick={() =>
            setOptions((l) => [
              ...l,
              { text: "", correct: placement, ...(matching && { prompt: "" }) },
            ])
          }
        >
          {placement ? "+ Qator" : "+ Variant"}
        </button>
      </div>
      <Field label="Izoh (ixtiyoriy)">
        <textarea
          className={styles.textarea}
          value={explanation}
          maxLength={5000}
          onChange={(e) => setExplanation(e.target.value)}
        />
      </Field>
      <p className={styles.hint}>
        Saqlanganda yangi nusxa #{x.position} raqami bilan nashr qilinadi,
        eskisi arxivga o&apos;tadi. Tugatilgan urinishlar o&apos;zgarmaydi.
      </p>
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button className={styles.button} disabled={busy}>
          Saqlash
        </button>
        <button type="button" className={styles.ghost} onClick={onCancel}>
          Bekor qilish
        </button>
      </div>
    </form>
  );
}
