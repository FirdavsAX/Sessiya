"use client";

import { useEffect, useState, type FormEvent } from "react";
import { adminApi, formatDate, formatPrice, type AdminCode, type AgentRow, type SubjectOption } from "@/lib/admin";
import { Sheet } from "../sheet";
import { Field } from "../universities/universities-admin";
import { Chips, PageHeader, Pill } from "../ui";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

const EXPIRY = [
  { days: 0, label: "Muddatsiz" },
  { days: 30, label: "1 oy" },
  { days: 90, label: "3 oy" },
  { days: 180, label: "6 oy" },
  { days: 365, label: "1 yil" },
];

type Tab = "unused" | "used" | "revoked";
type Dialog = { kind: "revoke" | "expiry" | "unassign" | "cancelSale"; code: AdminCode } | { kind: "assign" } | null;

/**
 * Figma A·15: make N one-time codes for a subject (D72) and see which were used.
 * An unused code can be revoked, and its end date moved (D103). Codes are
 * given to agents and taken back; a wrong agent sale is cancelled (D104).
 */
export default function CodesAdmin() {
  const [subjects, setSubjects] = useState<SubjectOption[] | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [codes, setCodes] = useState<{ for: string; list: AdminCode[] } | null>(null);
  const [tab, setTab] = useState<Tab>("unused");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void adminApi<SubjectOption[]>("/subjects").then((r) => {
      if (!active) return;
      // School subjects are free: no codes or grants (D112)
      if (r.ok) setSubjects(r.data.filter((s) => !s.isFree));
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
  }, [subjectId, version]);

  /** Loads the list again after an action that changes several codes. */
  function reload() {
    setDialog(null);
    setVersion((v) => v + 1);
  }

  const subject = subjects?.find((s) => s.id === subjectId);
  const all = codes?.for === subjectId ? codes.list : null;
  const unused = all?.filter((c) => !c.redeemedAt && !c.revokedAt) ?? [];
  const used = all?.filter((c) => c.redeemedAt) ?? [];
  const revoked = all?.filter((c) => c.revokedAt) ?? [];
  const shown = tab === "unused" ? unused : tab === "used" ? used : revoked;
  const free = unused.filter((c) => !c.agent && !c.sales.length && !(c.expiresAt && new Date(c.expiresAt) <= new Date()));

  /** Puts the changed codes in place of the old ones. */
  function replace(changed: AdminCode[]) {
    const byId = new Map(changed.map((c) => [c.id, c]));
    setCodes((c) => c && { for: c.for, list: c.list.map((x) => byId.get(x.id) ?? x) });
    setDialog(null);
  }

  async function copy(text: string, key: string) {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  }

  function downloadCsv() {
    if (!all || !subject) return;
    const rows = [
      ["code", "subject", "price", "created", "expires", "revoked_at", "agent", "sold_at", "sale", "used_at", "used_by"],
      ...all.map((c) => [
        c.code,
        subject.name,
        String(c.priceAmount),
        c.createdAt,
        c.expiresAt ?? "",
        c.revokedAt ?? "",
        c.agent?.displayName ?? "",
        c.sales[0]?.soldAt ?? "",
        c.sales[0] ? (c.sales[0].source === "REDEMPTION" ? "auto" : "agent") : "",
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
      {subjectId && all === null && <Loading size={32} />}
      {all && (
        <>
          <Chips
            value={tab}
            options={[
              { value: "unused", label: `Ishlatilmagan · ${unused.length}` },
              { value: "used", label: `Ishlatilgan · ${used.length}` },
              ...(revoked.length ? [{ value: "revoked" as const, label: `Bekor qilingan · ${revoked.length}` }] : []),
            ]}
            onChange={setTab}
          />
          {shown.length === 0 ? (
            <p className={styles.muted}>
              {tab === "unused" ? "Bo'sh kod yo'q." : tab === "used" ? "Hali hech kim kod ishlatmagan." : "Bekor qilingan kod yo'q."}
            </p>
          ) : (
            <div className={styles.listRows}>
              {shown.map((c) => {
                const open = !c.redeemedAt && !c.revokedAt;
                const expired = open && c.expiresAt && new Date(c.expiresAt) <= new Date();
                const sale = c.sales[0];
                return (
                  <div key={c.id} className={`${styles.listRow} ${styles.codeRow}`}>
                    <span className={styles.listText}>
                      <span className={`${styles.listTitle} ${styles.code}`}>{c.code}</span>
                      <span className={styles.listMeta}>
                        {[
                          subject?.name,
                          formatPrice(c.priceAmount),
                          formatDate(c.createdAt),
                          c.expiresAt && `${formatDate(c.expiresAt)} gacha`,
                          c.agent && `agent: ${c.agent.displayName}`,
                          sale &&
                            `sotildi ${formatDate(sale.soldAt)}${sale.source === "REDEMPTION" ? " (avtomatik)" : ""}${
                              sale.cashConfirmedAt ? "" : ", pul tasdiqlanmagan"
                            }`,
                          c.redeemedAt && `ishlatildi ${formatDate(c.redeemedAt, true)}`,
                          c.revokedAt && `bekor qilindi ${formatDate(c.revokedAt)}${c.revokeReason ? `: ${c.revokeReason}` : ""}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {c.redeemedBy ? (
                      <Pill tone="on">
                        {c.redeemedBy.telegramUsername ? `@${c.redeemedBy.telegramUsername}` : c.redeemedBy.displayName}
                      </Pill>
                    ) : c.revokedAt ? (
                      <Pill tone="danger">Bekor qilingan</Pill>
                    ) : expired ? (
                      <Pill tone="danger">Muddati o&apos;tgan</Pill>
                    ) : sale ? (
                      <Pill tone="accent">Sotilgan</Pill>
                    ) : c.agent ? (
                      <Pill tone="accent">Agentda</Pill>
                    ) : (
                      <Pill tone="off">Bo&apos;sh</Pill>
                    )}
                    <div className={styles.codeActions}>
                      {open && !expired && (
                        <button type="button" className={styles.ghost} onClick={() => copy(c.code, c.id)}>
                          {copied === c.id ? "Nusxalandi" : "Nusxa"}
                        </button>
                      )}
                      {open && (
                        <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "expiry", code: c })}>
                          Muddat
                        </button>
                      )}
                      {open && sale && (
                        <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "cancelSale", code: c })}>
                          Sotuvni bekor qilish
                        </button>
                      )}
                      {open && !sale && c.agent && (
                        <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "unassign", code: c })}>
                          Qaytarib olish
                        </button>
                      )}
                      {open && !sale && (
                        <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "revoke", code: c })}>
                          Bekor qilish
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className={`${styles.cardButtons} ${styles.codeButtons}`}>
            {tab === "unused" && free.length > 0 && (
              <button type="button" className={styles.ghostWide} onClick={() => setDialog({ kind: "assign" })}>
                Agentga berish
              </button>
            )}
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

      <Sheet open={dialog?.kind === "revoke"} title="Kodni bekor qilish" onClose={() => setDialog(null)}>
        {dialog?.kind === "revoke" && <RevokeForm code={dialog.code} onDone={replace} />}
      </Sheet>
      <Sheet open={dialog?.kind === "expiry"} title="Kod muddati" onClose={() => setDialog(null)}>
        {dialog?.kind === "expiry" && <ExpiryForm code={dialog.code} onDone={replace} />}
      </Sheet>
      <Sheet open={dialog?.kind === "assign"} title="Agentga berish" onClose={() => setDialog(null)}>
        {dialog?.kind === "assign" && <AssignForm subjectId={subjectId} free={free.length} onDone={reload} />}
      </Sheet>
      <Sheet open={dialog?.kind === "unassign"} title="Kodni qaytarib olish" onClose={() => setDialog(null)}>
        {dialog?.kind === "unassign" && (
          <ConfirmForm
            text={`${dialog.code.code} ${dialog.code.agent?.displayName ?? "agent"}dan qaytariladi va bo'sh kodlarga qo'shiladi.`}
            button="Qaytarib olish"
            path="/activation-codes/unassign"
            body={{ codeIds: [dialog.code.id] }}
            onDone={reload}
          />
        )}
      </Sheet>
      <Sheet open={dialog?.kind === "cancelSale"} title="Sotuvni bekor qilish" onClose={() => setDialog(null)}>
        {dialog?.kind === "cancelSale" && dialog.code.sales[0] && (
          <ConfirmForm
            text={`${dialog.code.code} sotuvi bekor qilinadi va pul agent hisobidan chiqadi. Kod agentda qoladi va yana sotilishi mumkin.`}
            button="Sotuvni bekor qilish"
            danger
            reason
            path={`/agent-sales/${dialog.code.sales[0].id}/cancel`}
            onDone={reload}
          />
        )}
      </Sheet>
    </>
  );
}

/** Revoking needs a reason; the code then never opens the subject. */
function RevokeForm({ code, onDone }: { code: AdminCode; onDone: (changed: AdminCode[]) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi("/activation-codes/revoke", "POST", { codeIds: [code.id], reason: reason.trim() });
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Kod allaqachon ishlatilgan yoki bekor qilingan" : r.error);
    onDone([{ ...code, revokedAt: new Date().toISOString(), revokeReason: reason.trim() }]);
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={styles.noticeDanger}>
        <span className={styles.code}>{code.code}</span> endi hech qachon fanni ochmaydi. Buni ortga qaytarib bo&apos;lmaydi.
      </p>
      <Field label="Sabab">
        <input className={styles.input} maxLength={500} placeholder="Kod yo'qoldi" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <button type="submit" className={styles.buttonDanger} disabled={busy || !reason.trim()}>
        Bekor qilish
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

/** A new end date counted from today, or no end. */
function ExpiryForm({ code, onDone }: { code: AdminCode; onDone: (changed: AdminCode[]) => void }) {
  const [days, setDays] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const expiresAt = days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
    const r = await adminApi<AdminCode>(`/activation-codes/${code.id}/expiry`, "PATCH", { expiresAt });
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Kod allaqachon ishlatilgan yoki bekor qilingan" : r.error);
    onDone([r.data]);
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={styles.notice}>
        <span className={styles.code}>{code.code}</span>:{" "}
        {code.expiresAt ? `hozir ${formatDate(code.expiresAt)} gacha` : "hozir muddatsiz"}.
      </p>
      <Field label="Yangi muddat (bugundan)">
        <select className={styles.input} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {EXPIRY.map((x) => (
            <option key={x.days} value={x.days}>
              {x.label}
            </option>
          ))}
        </select>
      </Field>
      <button type="submit" className={styles.button} disabled={busy}>
        Saqlash
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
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

/** Gives the oldest N free codes of the subject to an agent. */
function AssignForm({ subjectId, free, onDone }: { subjectId: string; free: number; onDone: () => void }) {
  const [agents, setAgents] = useState<AgentRow[] | null>(null);
  const [agentId, setAgentId] = useState("");
  const [count, setCount] = useState(String(Math.min(10, free)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(count);

  useEffect(() => {
    let active = true;
    void adminApi<AgentRow[]>("/agents").then((r) => {
      if (!active) return;
      if (r.ok) setAgents(r.data.filter((a) => a.active));
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi("/activation-codes/assign", "POST", { agentId, subjectId, count: n });
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Bo'sh kodlar yetmaydi yoki foydalanuvchi faol agent emas" : r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <Field label="Agent">
        <select className={styles.input} value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          <option value="">{agents ? (agents.length ? "Tanlang" : "Agent yo'q") : "Yuklanmoqda…"}</option>
          {agents?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName}
              {a.telegramUsername ? ` (@${a.telegramUsername})` : ""} · qo&apos;lida {a.unsold} ta
            </option>
          ))}
        </select>
      </Field>
      <Field label={`Soni (1–${free})`}>
        <input
          className={styles.input}
          inputMode="numeric"
          value={count}
          onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
        />
      </Field>
      <button type="submit" className={styles.button} disabled={busy || !agentId || !(n >= 1 && n <= free)}>
        Berish
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

/** One confirm step, with a required reason when asked. */
/** A sheet that asks once, optionally for a reason, then POSTs to the admin API. */
export function ConfirmForm({
  text,
  button,
  path,
  body = {},
  reason: withReason,
  danger,
  conflict = "Kod holati o'zgargan. Sahifani yangilang",
  onDone,
}: {
  text: string;
  /** Shown on 409 */
  conflict?: string;
  button: string;
  path: string;
  body?: Record<string, unknown>;
  reason?: boolean;
  danger?: boolean;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi(path, "POST", withReason ? { ...body, reason: reason.trim() } : body);
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? conflict : r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={danger ? styles.noticeDanger : styles.notice}>{text}</p>
      {withReason && (
        <Field label="Sabab">
          <input className={styles.input} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
      <button
        type="submit"
        className={danger ? styles.buttonDanger : styles.button}
        disabled={busy || (withReason && !reason.trim())}
      >
        {button}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}
