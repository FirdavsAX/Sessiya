"use client";

import { useEffect, useState, type FormEvent } from "react";
import { agentApi, formatDate, formatPrice, type AgentCode } from "@/lib/admin";
import { Sheet } from "../admin/sheet";
import { Field } from "../admin/universities/universities-admin";
import { Chips, Pill } from "../admin/ui";
import styles from "../admin/admin.module.css";
import { Loading } from "../spinner";

type Tab = "ASSIGNED" | "SOLD" | "REDEEMED" | "OTHER";
type Dialog = { kind: "sale" | "cash"; code: AgentCode } | null;

const EMPTY: Record<Tab, string> = {
  ASSIGNED: "Sotilmagan kod yo'q. Kodlarni admin beradi.",
  SOLD: "Sotilgan, hali ishlatilmagan kod yo'q.",
  REDEEMED: "Hali hech kim kodingizni ishlatmagan.",
  OTHER: "Muddati o'tgan yoki bekor qilingan kod yo'q.",
};

/**
 * The agent's codes (D104): copy a code for the student, record the sale when
 * the money is received, confirm the cash for a sale written at redemption.
 * Built from the admin panel's parts; there are no separate Figma screens.
 */
export default function AgentCodes() {
  const [list, setList] = useState<AgentCode[] | null>(null);
  const [tab, setTab] = useState<Tab>("ASSIGNED");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void agentApi<AgentCode[]>("/codes").then((r) => {
      if (!active) return;
      if (r.ok) setList(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [version]);

  function reload() {
    setDialog(null);
    setVersion((v) => v + 1);
  }

  async function copy(code: AgentCode) {
    await navigator.clipboard.writeText(code.code);
    setCopied(code.id);
    setTimeout(() => setCopied((c) => (c === code.id ? null : c)), 1500);
  }

  const by = (t: Tab) =>
    list?.filter((c) => (t === "OTHER" ? c.state === "EXPIRED" || c.state === "REVOKED" : c.state === t)) ?? [];
  const shown = by(tab);
  const unconfirmed = list?.filter((c) => c.sale && !c.sale.cashConfirmedAt).length ?? 0;

  return (
    <>
      {error && <p className={styles.error}>{error}</p>}
      {list === null && !error && <Loading size={32} />}
      {list && (
        <>
          {unconfirmed > 0 && (
            <p className={styles.notice}>
              {unconfirmed} ta kod siz &quot;Sotildi&quot; demasdan ishlatilgan. Pulni olgan bo&apos;lsangiz, &quot;Pulni oldim&quot; ni bosing.
            </p>
          )}
          <Chips
            value={tab}
            options={[
              { value: "ASSIGNED", label: `Sotilmagan · ${by("ASSIGNED").length}` },
              { value: "SOLD", label: `Sotilgan · ${by("SOLD").length}` },
              { value: "REDEEMED", label: `Ishlatilgan · ${by("REDEEMED").length}` },
              ...(by("OTHER").length ? [{ value: "OTHER" as const, label: `Boshqa · ${by("OTHER").length}` }] : []),
            ]}
            onChange={setTab}
          />
          {shown.length === 0 ? (
            <p className={styles.muted}>{EMPTY[tab]}</p>
          ) : (
            <div className={styles.listRows}>
              {shown.map((c) => (
                <div key={c.id} className={`${styles.listRow} ${styles.codeRow}`}>
                  <span className={styles.listText}>
                    <span className={`${styles.listTitle} ${styles.code}`}>{c.code}</span>
                    <span className={styles.listMeta}>
                      {[
                        c.subject.name,
                        formatPrice(c.priceAmount),
                        c.state !== "REDEEMED" && c.expiresAt && `${formatDate(c.expiresAt)} gacha`,
                        c.sale && `sotildi ${formatDate(c.sale.soldAt)}${c.sale.source === "REDEMPTION" ? " (avtomatik)" : ""}`,
                        c.sale?.note && `"${c.sale.note}"`,
                        c.customer &&
                          `ishlatdi: ${c.customer.telegramUsername ? `@${c.customer.telegramUsername}` : c.customer.displayName}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {c.state === "EXPIRED" ? (
                    <Pill tone="danger">Muddati o&apos;tgan</Pill>
                  ) : c.state === "REVOKED" ? (
                    <Pill tone="danger">Bekor qilingan</Pill>
                  ) : c.sale && !c.sale.cashConfirmedAt ? (
                    <Pill tone="danger">Pul tasdiqlanmagan</Pill>
                  ) : c.state === "REDEEMED" ? (
                    <Pill tone="on">Ishlatilgan</Pill>
                  ) : c.state === "SOLD" ? (
                    <Pill tone="accent">Sotilgan</Pill>
                  ) : (
                    <Pill tone="off">Sotilmagan</Pill>
                  )}
                  {(c.state === "ASSIGNED" || c.state === "SOLD") && (
                    <button type="button" className={styles.ghost} onClick={() => copy(c)}>
                      {copied === c.id ? "Nusxalandi" : "Nusxa"}
                    </button>
                  )}
                  {c.state === "ASSIGNED" && (
                    <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "sale", code: c })}>
                      Sotildi
                    </button>
                  )}
                  {c.sale && !c.sale.cashConfirmedAt && (
                    <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "cash", code: c })}>
                      Pulni oldim
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <Sheet open={dialog?.kind === "sale"} title="Sotuvni yozish" onClose={() => setDialog(null)}>
        {dialog?.kind === "sale" && <SaleForm code={dialog.code} onDone={reload} />}
      </Sheet>
      <Sheet open={dialog?.kind === "cash"} title="Pulni oldim" onClose={() => setDialog(null)}>
        {dialog?.kind === "cash" && dialog.code.sale && <CashForm code={dialog.code} onDone={reload} />}
      </Sheet>
    </>
  );
}

/** The agent confirms they received the code's price; the amount is not typed. */
function SaleForm({ code, onDone }: { code: AgentCode; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await agentApi(`/codes/${code.id}/sale`, "POST", note.trim() ? { note: note.trim() } : {});
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Kod allaqachon sotilgan, ishlatilgan yoki muddati o'tgan" : r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={styles.notice}>
        <span className={styles.code}>{code.code}</span> ({code.subject.name}) uchun talabadan{" "}
        <strong>{formatPrice(code.priceAmount)}</strong> oldingizmi? Bu summa sizning hisobingizga yoziladi.
      </p>
      <Field label="Izoh (ixtiyoriy)">
        <input className={styles.input} maxLength={500} placeholder="Kimga sotildi" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button type="submit" className={styles.button} disabled={busy}>
        Pulni oldim, sotildi
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

function CashForm({ code, onDone }: { code: AgentCode; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await agentApi(`/sales/${code.sale!.id}/confirm-cash`, "POST");
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Allaqachon tasdiqlangan" : r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={styles.notice}>
        <span className={styles.code}>{code.code}</span> ishlatilgan. Uning puli ({formatPrice(code.priceAmount)}) sizda ekanini
        tasdiqlaysizmi?
      </p>
      <button type="submit" className={styles.button} disabled={busy}>
        Ha, pulni oldim
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}
