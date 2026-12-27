"use client";

import { useState } from "react";
import { adminApi, type QuestionStatus } from "@/lib/admin";
import styles from "../../../admin.module.css";

/** Ticked questions: id → status when it was ticked. */
export type Selection = ReadonlyMap<string, QuestionStatus>;

type Action = "ARCHIVE" | "RESTORE" | "DELETE";

/** The API takes at most this many questions in one call. */
const PART = 500;

const TEXT: Record<Action, { ask: (n: number) => string; yes: string; done: string }> = {
  ARCHIVE: {
    ask: (n) => `${n} ta savol arxivga o'tkazilsinmi? Talabalarga boshqa chiqmaydi, keyin tiklash mumkin.`,
    yes: "Ha, arxivga",
    done: "arxivga o'tkazildi",
  },
  RESTORE: {
    ask: (n) => `${n} ta savol tiklansinmi? Talabalarga yana chiqadi.`,
    yes: "Ha, tiklash",
    done: "tiklandi",
  },
  DELETE: {
    ask: (n) =>
      `${n} ta savol butunlay o'chirilsinmi? Qaytarib bo'lmaydi. Tugagan urinishlar va natijalar o'zgarmaydi.`,
    yes: "Ha, o'chirish",
    done: "butunlay o'chirildi",
  },
};

/**
 * Stays at the bottom of the screen while questions are ticked: how many, and
 * what can be done with them. Deleting is only for archived ones (D109).
 */
export function BulkBar({
  subjectId,
  selected,
  onClear,
  onDone,
  onOpenArchive,
}: {
  subjectId: string;
  selected: Selection;
  onClear: () => void;
  onDone: () => void;
  onOpenArchive: () => void;
}) {
  const [asking, setAsking] = useState<Action | null>(null);
  /** Questions sent so far, while an action runs */
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ text: string; failed: boolean; archived: boolean } | null>(null);

  const archived = [...selected].filter(([, s]) => s === "ARCHIVED").map(([id]) => id);
  const live = [...selected].filter(([, s]) => s !== "ARCHIVED").map(([id]) => id);
  const idsFor = (action: Action) => (action === "ARCHIVE" ? live : archived);
  const busy = progress !== null;

  async function run(action: Action) {
    const ids = idsFor(action);
    let done = 0;
    let skipped = 0;
    let error: string | null = null;
    for (let i = 0; i < ids.length && !error; i += PART) {
      setProgress(i);
      const r = await adminApi<{ done: number; skipped: number }>(
        `/subjects/${subjectId}/questions/bulk`,
        "POST",
        { action, ids: ids.slice(i, i + PART) },
      );
      if (r.ok) {
        done += r.data.done;
        skipped += r.data.skipped;
      } else {
        error =
          r.status === 409
            ? "Fan arxivda yoki savollar hozirgina o'zgardi. Sahifani yangilang"
            : r.error;
      }
    }
    setProgress(null);
    setAsking(null);
    setResult({
      text: [
        `${done} ta savol ${TEXT[action].done}.`,
        skipped > 0 &&
          (action === "RESTORE"
            ? `${skipped} tasi tiklanmadi: tuzatilgan nusxasi bor yoki raqami band.`
            : `${skipped} tasi o'tkazib yuborildi: holati o'zgargan.`),
        error,
      ]
        .filter(Boolean)
        .join(" "),
      failed: !!error,
      archived: action === "ARCHIVE" && done > 0,
    });
    onDone();
  }

  if (selected.size === 0) {
    if (!result) return null;
    return (
      <div className={styles.bulkBar} role="status">
        <span className={result.failed ? styles.error : undefined}>{result.text}</span>
        <div className={styles.bulkActions}>
          {result.archived && (
            <button
              type="button"
              className={styles.ghost}
              onClick={() => {
                setResult(null);
                onOpenArchive();
              }}
            >
              Arxivni ochish
            </button>
          )}
          <button type="button" className={styles.ghost} onClick={() => setResult(null)}>
            Yopish
          </button>
        </div>
      </div>
    );
  }

  // The selection may have changed while the question was open
  const action = asking && idsFor(asking).length > 0 ? asking : null;
  if (action) {
    const total = idsFor(action).length;
    return (
      <div className={styles.bulkBar} role="status">
        <span className={action === "DELETE" ? styles.error : undefined}>
          {busy ? `Bajarilmoqda: ${progress} / ${total}` : TEXT[action].ask(total)}
        </span>
        <div className={styles.bulkActions}>
          <button
            type="button"
            className={action === "DELETE" ? styles.buttonDanger : styles.button}
            disabled={busy}
            onClick={() => void run(action)}
          >
            {TEXT[action].yes}
          </button>
          <button type="button" className={styles.ghost} disabled={busy} onClick={() => setAsking(null)}>
            Yo&apos;q
          </button>
        </div>
      </div>
    );
  }

  const ask = (next: Action) => {
    setResult(null);
    setAsking(next);
  };
  return (
    <div className={styles.bulkBar} role="status">
      <span>
        <strong>{selected.size} ta tanlandi</strong>
        {archived.length === 0 && (
          <span className={styles.muted}> · Butunlay o&apos;chirish uchun avval arxivlang</span>
        )}
      </span>
      <div className={styles.bulkActions}>
        {live.length > 0 && (
          <button type="button" className={styles.ghost} onClick={() => ask("ARCHIVE")}>
            Arxivlash ({live.length})
          </button>
        )}
        {archived.length > 0 && (
          <>
            <button type="button" className={styles.ghost} onClick={() => ask("RESTORE")}>
              Tiklash ({archived.length})
            </button>
            <button type="button" className={styles.dangerText} onClick={() => ask("DELETE")}>
              Butunlay o&apos;chirish ({archived.length})
            </button>
          </>
        )}
        <button type="button" className={styles.ghost} onClick={onClear}>
          Tanlovni bekor qilish
        </button>
      </div>
    </div>
  );
}
