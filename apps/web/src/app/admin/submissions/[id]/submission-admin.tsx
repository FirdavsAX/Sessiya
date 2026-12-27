"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  adminApi,
  formatDate,
  SUBMISSION_STATUS_LABEL,
  type ReviewDecision,
  type SubmissionDetail,
} from "@/lib/admin";
import { TYPE_LABEL } from "@/lib/hotspot";
import { MarkedPicture, QuestionPicture } from "../../../question-picture";
import { QuestionText } from "../../../question-text";
import { questionLine } from "@/lib/question-text";
import { Sheet } from "../../sheet";
import { Pill } from "../../ui";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

const DECISION_LABEL: Record<ReviewDecision, string> = {
  PUBLISHED: "Nashr qilindi",
  SKIPPED_BY_ADMIN: "O'tkazildi",
  SKIPPED_DUPLICATE: "Takror, o'tkazildi",
  SKIPPED_ERROR: "Xato, o'tkazildi",
};

/** Messages for the answers the review can get besides a network error. */
function reviewError(status: number | undefined, fallback: string): string {
  if (status === 409)
    return "Bu fayl allaqachon ko'rib chiqilgan yoki o'qituvchi uni qaytarib olgan. Sahifani yangilang";
  if (status === 422)
    return "Nashr qilinadigan savol qolmadi yoki fan arxivda. Rad etish mumkin";
  return fallback;
}

const toggle = (set: Set<number>, at: number) => {
  const next = new Set(set);
  if (next.has(at)) next.delete(at);
  else next.add(at);
  return next;
};

/**
 * D126: one teacher file, read again against the current bank, in the import
 * page's layout. The admin unticks questions to skip, ticks duplicates to
 * include, writes comments, then publishes (at once, cannot be undone) or
 * rejects with a comment.
 */
export default function SubmissionAdmin({ id }: { id: string }) {
  const [s, setS] = useState<SubmissionDetail | null>(null);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [include, setInclude] = useState<Set<number>>(new Set());
  const [comments, setComments] = useState<Record<number, string>>({});
  const [adminComment, setAdminComment] = useState("");
  const [dialog, setDialog] = useState<"publish" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void adminApi<SubmissionDetail>(`/submissions/${id}`).then((r) => {
      if (!active) return;
      if (r.ok) setS(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [id]);

  if (!s)
    return error ? (
      <p className={styles.error}>{error}</p>
    ) : (
      <Loading size={32} />
    );

  const review = s.review;
  const pending = s.status === "PENDING";
  const duplicateAt = new Set(review?.duplicates.map((d) => d.at));
  const count = review
    ? review.questions.filter(
        (q) => !skip.has(q.at) && (!duplicateAt.has(q.at) || include.has(q.at)),
      ).length
    : 0;
  const notes = new Map(s.reviewNotes?.map((n) => [n.at, n]));
  const commentList = Object.entries(comments)
    .map(([at, comment]) => ({ at: Number(at), comment: comment.trim() }))
    .filter((c) => c.comment);

  async function send(kind: "publish" | "reject") {
    setBusy(true);
    const body =
      kind === "publish"
        ? {
            skip: [...skip],
            includeDuplicates: [...include],
            comments: commentList,
            ...(adminComment.trim() && { adminComment: adminComment.trim() }),
          }
        : { adminComment: adminComment.trim(), comments: commentList };
    const r = await adminApi<SubmissionDetail>(
      `/submissions/${id}/${kind}`,
      "POST",
      body,
    );
    setBusy(false);
    setDialog(null);
    if (!r.ok) return setError(reviewError(r.status, r.error));
    setError(null);
    setS(r.data);
  }

  return (
    <>
      <div className={styles.header}>
        <Link href="/admin/submissions" className={styles.back}>
          ← Tekshiruv navbati
        </Link>
        <h1 className={styles.title}>
          {s.subject.name}
          {s.title ? ` · ${s.title}` : ""}
        </h1>
        <p className={styles.muted}>{s.subject.label}</p>
      </div>

      <div className={styles.facts}>
        <div className={styles.fact}>
          <span>O&apos;qituvchi</span>
          <Link href={`/admin/users/${s.teacher.id}`}>
            {s.teacher.displayName}
            {s.teacher.telegramUsername
              ? ` (@${s.teacher.telegramUsername})`
              : ""}
          </Link>
        </div>
        <div className={styles.fact}>
          <span>Holat</span>
          <Pill
            tone={
              pending
                ? "accent"
                : s.status === "REJECTED"
                  ? "danger"
                  : s.status === "WITHDRAWN"
                    ? "off"
                    : "on"
            }
          >
            {SUBMISSION_STATUS_LABEL[s.status]}
          </Pill>
        </div>
        <div className={styles.fact}>
          <span>Yuborilgan</span>
          <span>{formatDate(s.createdAt, true)}</span>
        </div>
        <div className={styles.fact}>
          <span>Savollar</span>
          <span>{s.questionCount} ta</span>
        </div>
        {s.createdCount !== null && (
          <div className={styles.fact}>
            <span>Nashr qilindi</span>
            <span>
              {s.createdCount} ta (#{s.firstNumber}–#{s.lastNumber})
            </span>
          </div>
        )}
        {s.reviewedAt && (
          <div className={styles.fact}>
            <span>Ko&apos;rib chiqdi</span>
            <span>
              {[s.reviewedBy?.displayName, formatDate(s.reviewedAt, true)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        )}
      </div>
      {s.note && (
        <p className={styles.muted}>
          O&apos;qituvchi izohi: &quot;{s.note}&quot;
        </p>
      )}
      {s.adminComment && (
        <p className={styles.muted}>
          Admin izohi: &quot;{s.adminComment}&quot;
        </p>
      )}
      {error && <p className={styles.error}>{error}</p>}

      {!review ? (
        <p className={styles.muted}>
          Fan o&apos;chirilgan: faylni ko&apos;rib bo&apos;lmaydi.
        </p>
      ) : (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            {pending ? "Tekshiruv" : "Savollar natijasi"}
          </h2>
          {/* After review the bank already holds the published ones: the counts would read as duplicates */}
          {pending && (
            <div className={styles.stats}>
              <span>
                To&apos;g&apos;ri: <strong>{review.valid}</strong>
              </span>
              <span>
                Xato: <strong>{review.errors.length}</strong>
              </span>
              <span>
                Takror: <strong>{review.duplicates.length}</strong>
              </span>
            </div>
          )}
          {pending && (
            <p className={styles.hint}>
              Fayl hozirgi bazaga nisbatan qayta tekshirildi. Belgini olib
              tashlangan savollar nashr qilinmaydi; takrorlar belgilansa baribir
              qo&apos;shiladi.
            </p>
          )}

          {review.errors.length > 0 && (
            <>
              <h3 className={styles.label}>
                Xatolar (bu savollar o&apos;tkazib yuboriladi)
              </h3>
              <ul className={styles.issues}>
                {review.errors.map((e, i) => (
                  <li key={i} className={styles.error}>
                    {e.at > 0 ? `${e.at}-savol: ` : ""}
                    {e.message}
                  </li>
                ))}
              </ul>
            </>
          )}
          {review.warnings.length > 0 && (
            <>
              <h3 className={styles.label}>Ogohlantirishlar</h3>
              <ul className={styles.issues}>
                {review.warnings.map((w, i) => (
                  <li key={i}>
                    {w.at > 0 ? `${w.at}-savol: ` : ""}
                    {w.message}
                  </li>
                ))}
              </ul>
            </>
          )}

          {pending && <h3 className={styles.label}>Savollar</h3>}
          {review.questions.map((q) => {
            const isDuplicate = duplicateAt.has(q.at);
            const chosen = isDuplicate
              ? include.has(q.at) && !skip.has(q.at)
              : !skip.has(q.at);
            const note = notes.get(q.at);
            return (
              <div key={q.at} className={styles.question}>
                <div className={styles.questionHead}>
                  {pending ? (
                    <label className={styles.check}>
                      <input
                        type="checkbox"
                        checked={chosen}
                        onChange={() => {
                          if (isDuplicate) {
                            setInclude((x) => toggle(x, q.at));
                            setSkip((x) => {
                              const next = new Set(x);
                              next.delete(q.at);
                              return next;
                            });
                          } else setSkip((x) => toggle(x, q.at));
                        }}
                      />
                      <span className={styles.number}>{q.at}</span>
                    </label>
                  ) : (
                    <span className={styles.number}>
                      {note?.number ? `#${note.number}` : q.at}
                    </span>
                  )}
                  <p className={styles.questionText}>{questionLine(q.text)}</p>
                  {q.type !== "SINGLE_CHOICE" && (
                    <span className={styles.badge}>{TYPE_LABEL[q.type]}</span>
                  )}
                  {pending && isDuplicate && (
                    <span className={styles.badge}>
                      {q.firstAt === null
                        ? "Fanda bor"
                        : `${q.firstAt}-savol bilan bir xil`}
                    </span>
                  )}
                  {note && (
                    <span className={styles.badge}>
                      {DECISION_LABEL[note.decision]}
                    </span>
                  )}
                </div>
                <QuestionText text={q.text} tablesOnly />
                {q.image && (
                  <div style={{ maxWidth: 420 }}>
                    {q.areas ? (
                      <MarkedPicture image={q.image} areas={q.areas} points={[]} />
                    ) : (
                      <QuestionPicture image={q.image} />
                    )}
                  </div>
                )}
                <ul className={styles.options}>
                  {q.options.map((o, i) => (
                    <li key={i} data-correct={o.correct || undefined}>
                      {o.correct ? "✓" : "–"} {o.prompt && `${o.prompt} ↔ `}
                      {o.text}
                    </li>
                  ))}
                </ul>
                {q.explanation && (
                  <p className={`${styles.muted} ${styles.options}`}>
                    Izoh: {q.explanation}
                  </p>
                )}
                {pending ? (
                  <input
                    className={`${styles.input} ${styles.options}`}
                    placeholder="O'qituvchiga izoh (ixtiyoriy)"
                    maxLength={2000}
                    value={comments[q.at] ?? ""}
                    onChange={(e) =>
                      setComments((c) => ({ ...c, [q.at]: e.target.value }))
                    }
                  />
                ) : (
                  note?.comment && (
                    <p className={`${styles.hint} ${styles.options}`}>
                      Admin: {note.comment}
                    </p>
                  )
                )}
              </div>
            );
          })}

          {pending && (
            <>
              <h3 className={styles.label}>Umumiy izoh</h3>
              <textarea
                className={styles.textarea}
                placeholder="Rad etishda majburiy"
                maxLength={2000}
                value={adminComment}
                onChange={(e) => setAdminComment(e.target.value)}
              />
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.ghost}
                  disabled={busy || !adminComment.trim()}
                  title={
                    adminComment.trim() ? undefined : "Avval umumiy izoh yozing"
                  }
                  onClick={() => setDialog("reject")}
                >
                  Rad etish
                </button>
                <button
                  type="button"
                  className={styles.button}
                  disabled={busy || count === 0}
                  onClick={() => setDialog("publish")}
                >
                  Nashr qilish ({count} ta savol)
                </button>
              </div>
            </>
          )}
        </section>
      )}

      <Sheet
        open={dialog !== null}
        title={dialog === "reject" ? "Rad etish" : "Nashr qilish"}
        onClose={() => setDialog(null)}
      >
        <div className={styles.sheetForm}>
          <p>
            {dialog === "reject"
              ? "Fayl rad etiladi, o'qituvchi izohingizni ilovada ko'radi."
              : `${count} ta savol darhol nashr qilinadi. Bekor qilib bo'lmaydi.`}
          </p>
          <button
            type="button"
            className={styles.button}
            disabled={busy}
            onClick={() => dialog && void send(dialog)}
          >
            {dialog === "reject" ? "Rad etish" : "Nashr qilish"}
          </button>
        </div>
      </Sheet>
    </>
  );
}
