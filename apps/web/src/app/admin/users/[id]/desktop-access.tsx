"use client";

import { useEffect, useState } from "react";
import { adminApi, formatDate, type DesktopAccess, type DesktopCodeIssued, type DesktopEventPage } from "@/lib/admin";
import { Sheet } from "../../sheet";
import { Pill } from "../../ui";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

const EVENT_LABEL: Record<string, string> = {
  ACTIVATE_OK: "Kompyuter faollashtirildi",
  ACTIVATE_FAIL: "Kod qabul qilinmadi",
  ACTIVATION_DENIED: "Faollashtirilmagan kompyuterdan so'rov",
};

function errorText(status: number | undefined, fallback: string): string {
  if (status === 422) return "Avval foydalanuvchiga o'qituvchi yoki agent rolini bering";
  if (status === 503) return "O'rnatish kodlari serverda sozlanmagan (SAVOLCHI_CODE_PEPPER)";
  return fallback;
}

/**
 * D127: the Savolchi block of the user card. One-time setup code (shown once)
 * and the PCs it activated; inside the existing card, no new screen.
 */
export default function DesktopAccessBlock({ userId }: { userId: string }) {
  const [data, setData] = useState<DesktopAccess | null>(null);
  const [events, setEvents] = useState<DesktopEventPage | null>(null);
  const [issued, setIssued] = useState<DesktopCodeIssued | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void adminApi<DesktopAccess>(`/users/${userId}/desktop`).then((r) => {
      if (!active) return;
      if (r.ok) setData(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [userId, version]);

  const reload = () => setVersion((v) => v + 1);

  async function issue() {
    setBusy(true);
    setConfirm(false);
    const r = await adminApi<DesktopCodeIssued>(`/users/${userId}/desktop-code`, "POST", {});
    setBusy(false);
    if (!r.ok) return setError(errorText(r.status, r.error));
    setError(null);
    setIssued(r.data);
    reload();
  }

  async function remove(path: string) {
    setBusy(true);
    const r = await adminApi(path, "DELETE");
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    reload();
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  }

  if (!data) return error ? <p className={styles.error}>{error}</p> : <Loading size={32} />;
  const live = data.activations.filter((a) => !a.revokedAt);

  return (
    <>
      <p className={styles.muted}>
        Asosan Savolchi kompyuter ilovasi bir martalik o&apos;rnatish kodi bilan ochiladi. Kod faqat shu foydalanuvchining
        Telegram akkaunti bilan ishlaydi; ko&apos;pi bilan 3 ta kompyuter.
      </p>
      <div className={styles.facts}>
        <div className={styles.fact}>
          <span>O&apos;rnatish kodi</span>
          {data.liveCode ? (
            <span>
              …{data.liveCode.hint} ·{" "}
              {data.liveCode.expired ? (
                <Pill tone="off">Muddati o&apos;tgan</Pill>
              ) : (
                `${formatDate(data.liveCode.expiresAt, true)} gacha`
              )}
            </span>
          ) : (
            <span>—</span>
          )}
        </div>
      </div>

      {live.length === 0 ? (
        <p className={styles.muted}>Faollashtirilgan kompyuter yo&apos;q.</p>
      ) : (
        <div className={styles.listRows}>
          {live.map((a) => (
            <div key={a.id} className={`${styles.listRow} ${styles.codeRow}`}>
              <span className={styles.listText}>
                <span className={styles.listTitle}>{a.deviceName ?? "Kompyuter"}</span>
                <span className={styles.listMeta}>
                  {[
                    a.appVersion && `v${a.appVersion}`,
                    `faollashtirilgan ${formatDate(a.createdAt)}`,
                    a.lastSeenAt && `oxirgi faollik ${formatDate(a.lastSeenAt, true)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <button
                type="button"
                className={styles.ghost}
                disabled={busy}
                onClick={() => void remove(`/users/${userId}/desktop-activations/${a.id}`)}
              >
                Bekor qilish
              </button>
            </div>
          ))}
        </div>
      )}

      <div className={styles.actions}>
        {data.liveCode && (
          <button type="button" className={styles.ghost} disabled={busy} onClick={() => void remove(`/users/${userId}/desktop-code`)}>
            Kodni bekor qilish
          </button>
        )}
        <button
          type="button"
          className={styles.ghost}
          disabled={busy}
          onClick={() => (data.liveCode ? setConfirm(true) : void issue())}
        >
          {data.liveCode ? "Yangi kod" : "O'rnatish kodi berish"}
        </button>
      </div>
      {error && <p className={styles.error}>{error}</p>}

      <details
        onToggle={(e) => {
          if ((e.target as HTMLDetailsElement).open && !events)
            void adminApi<DesktopEventPage>(`/users/${userId}/desktop-events`).then((r) => r.ok && setEvents(r.data));
        }}
      >
        <summary className={styles.muted}>Tarix</summary>
        {!events ? (
          <Loading size={24} />
        ) : events.items.length === 0 ? (
          <p className={styles.muted}>Hali hech narsa yo&apos;q.</p>
        ) : (
          <ul className={styles.issues}>
            {events.items.map((e, i) => (
              <li key={i}>
                {formatDate(e.createdAt, true)} · {EVENT_LABEL[e.type] ?? e.type}
                {e.reason ? ` (${e.reason})` : ""}
                {e.ip ? ` · ${e.ip}` : ""}
              </li>
            ))}
          </ul>
        )}
      </details>

      <Sheet open={confirm} title="Yangi kod" onClose={() => setConfirm(false)}>
        <div className={styles.sheetForm}>
          <p>Eski kod bekor qilinadi.</p>
          <button type="button" className={styles.button} disabled={busy} onClick={() => void issue()}>
            Yangi kod berish
          </button>
        </div>
      </Sheet>

      <Sheet
        open={issued !== null}
        title="O'rnatish kodi"
        onClose={() => {
          setIssued(null);
          setCopied(null);
        }}
      >
        {issued && (
          <div className={styles.sheetForm}>
            <pre className={styles.pre}>{issued.code}</pre>
            <button type="button" className={styles.button} onClick={() => void copy(issued.code, "code")}>
              {copied === "code" ? "Nusxa olindi" : "Kodni nusxalash"}
            </button>
            {issued.downloadUrl && (
              <button type="button" className={styles.ghost} onClick={() => void copy(issued.downloadUrl!, "link")}>
                {copied === "link" ? "Nusxa olindi" : "Yuklab olish havolasini nusxalash"}
              </button>
            )}
            <p className={styles.muted}>
              Bu kodni faqat o&apos;qituvchining o&apos;ziga bering. Kod bir marta ishlaydi va{" "}
              {formatDate(issued.expiresAt, true)} gacha amal qiladi. O&apos;qituvchi o&apos;zining Telegram akkaunti bilan
              kirishi kerak. Oyna yopilgach kod qayta ko&apos;rsatilmaydi.
            </p>
          </div>
        )}
      </Sheet>
    </>
  );
}
