"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  adminApi,
  formatDate,
  formatPrice,
  type AgentCode,
  type AgentCustomer,
  type AgentHandover,
  type AgentSaleRow,
  type AgentSummary,
  type Role,
  type UserStatus,
} from "@/lib/admin";
import { ConfirmForm } from "../../codes/codes-admin";
import { Sheet } from "../../sheet";
import { Chips, PageHeader, Pill } from "../../ui";
import { Field } from "../../universities/universities-admin";
import {
  Breakdown,
  CustomerList,
  HandoverList,
  PeriodChips,
  SalesList,
  SummaryFacts,
  periodQuery,
  type PeriodKey,
} from "../finance-ui";
import QuestionSubjects from "./question-subjects";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

type Agent = { id: string; displayName: string; telegramUsername: string | null; role: Role; status: UserStatus };
type Data = {
  agent: Agent;
  summary: AgentSummary;
  sales: AgentSaleRow[];
  codes: AgentCode[];
  handovers: AgentHandover[];
  customers: AgentCustomer[];
};
type Tab = "sales" | "codes" | "handovers" | "customers" | "subjects";
type Dialog =
  | { kind: "handover" }
  | { kind: "reverse"; handover: AgentHandover }
  | { kind: "cancelSale"; sale: AgentSaleRow }
  | { kind: "unassign"; code: AgentCode }
  | null;

/**
 * One agent for the admin (D107): money summary, sales (cancel before
 * redemption), codes held (take back), cash handovers (record, reverse) and
 * customers. Every action is checked and written to the journal by the API.
 */
export default function AgentAdmin({ id }: { id: string }) {
  const [period, setPeriod] = useState<PeriodKey>("all");
  const [tab, setTab] = useState<Tab>("sales");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const q = periodQuery(period);
    const base = `/agents/${id}`;
    void Promise.all([
      adminApi<{ agent: Agent; summary: AgentSummary }>(`${base}${q}`),
      adminApi<AgentSaleRow[]>(`${base}/sales${q}`),
      adminApi<AgentCode[]>(`${base}/codes`),
      adminApi<AgentHandover[]>(`${base}/handovers`),
      adminApi<AgentCustomer[]>(`${base}/customers`),
    ]).then(([a, s, c, h, m]) => {
      if (!active) return;
      if (a.ok && s.ok && c.ok && h.ok && m.ok) {
        setData({ ...a.data, sales: s.data, codes: c.data, handovers: h.data, customers: m.data });
      } else {
        setError([a, s, c, h, m].map((r) => (r.ok ? null : r.error)).find(Boolean) ?? null);
      }
    });
    return () => {
      active = false;
    };
  }, [id, period, version]);

  function done() {
    setDialog(null);
    setVersion((v) => v + 1);
  }

  if (error) return <p className={styles.error}>{error}</p>;
  if (!data) return <Loading size={32} />;
  const { agent, summary } = data;
  const held = data.codes.filter((c) => c.state === "ASSIGNED" || c.state === "EXPIRED");

  return (
    <>
      <PageHeader
        title={agent.displayName}
        subtitle={
          <>
            {agent.telegramUsername && `@${agent.telegramUsername} · `}
            {agent.role === "AGENT" ? (agent.status === "ACTIVE" ? "Agent" : "Agent, bloklangan") : "Endi agent emas"}
            {" · "}
            <Link href={`/admin/users/${agent.id}`}>Foydalanuvchi kartasi</Link>
          </>
        }
        back={{ href: "/admin/agents", label: "Agentlar" }}
        action={
          summary.balance > 0 && (
            <button type="button" className={styles.button} onClick={() => setDialog({ kind: "handover" })}>
              Pul qabul qilindi
            </button>
          )
        }
      />
      <PeriodChips value={period} onChange={setPeriod} />
      <SummaryFacts s={summary} period={period} />

      <Chips
        value={tab}
        options={[
          { value: "sales", label: `Sotuvlar · ${data.sales.length}` },
          { value: "codes", label: `Qo'lidagi kodlar · ${held.length}` },
          { value: "handovers", label: `Topshirilgan · ${data.handovers.length}` },
          { value: "customers", label: `Mijozlar · ${data.customers.length}` },
          { value: "subjects", label: "Savol fanlari" },
        ]}
        onChange={setTab}
      />
      {tab === "sales" && (
        <SalesList
          sales={data.sales}
          action={(s) =>
            !s.cancelledAt &&
            !s.redeemedAt && (
              <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "cancelSale", sale: s })}>
                Bekor qilish
              </button>
            )
          }
        />
      )}
      {tab === "codes" && <HeldCodes codes={held} onUnassign={(code) => setDialog({ kind: "unassign", code })} />}
      {tab === "handovers" && (
        <HandoverList
          list={data.handovers}
          action={(h) =>
            !h.reversesId &&
            !h.reversedBy && (
              <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "reverse", handover: h })}>
                Bekor qilish
              </button>
            )
          }
        />
      )}
      {tab === "customers" && <CustomerList list={data.customers} />}
      {tab === "subjects" && <QuestionSubjects kind="agents" userId={agent.id} canAdd={agent.role === "AGENT"} />}
      <Breakdown s={summary} />

      <Sheet open={dialog?.kind === "handover"} title="Pul qabul qilindi" onClose={() => setDialog(null)}>
        {dialog?.kind === "handover" && <HandoverForm agentId={agent.id} balance={summary.balance} onDone={done} />}
      </Sheet>
      <Sheet open={dialog?.kind === "reverse"} title="Topshiriqni bekor qilish" onClose={() => setDialog(null)}>
        {dialog?.kind === "reverse" && (
          <ConfirmForm
            text={`${formatDate(dialog.handover.receivedAt, true)} dagi ${formatPrice(dialog.handover.amount)} bekor qilinadi. Yozuv o'chmaydi: unga qarshi tuzatish qatori qo'shiladi va qoldiq shuncha oshadi.`}
            button="Bekor qilish"
            path={`/agent-handovers/${dialog.handover.id}/reverse`}
            reason
            danger
            conflict="Bu topshiriq allaqachon bekor qilingan"
            onDone={done}
          />
        )}
      </Sheet>
      <Sheet open={dialog?.kind === "cancelSale"} title="Sotuvni bekor qilish" onClose={() => setDialog(null)}>
        {dialog?.kind === "cancelSale" && (
          <ConfirmForm
            text={`${dialog.sale.subject.name} kodi sotuvi (${formatPrice(dialog.sale.amount)}) bekor qilinadi va agent qarzidan chiqadi. Kod agentda sotilmagan bo'lib qoladi.`}
            button="Sotuvni bekor qilish"
            path={`/agent-sales/${dialog.sale.id}/cancel`}
            reason
            danger
            conflict="Sotuv allaqachon bekor qilingan yoki kod ishlatilgan"
            onDone={done}
          />
        )}
      </Sheet>
      <Sheet open={dialog?.kind === "unassign"} title="Kodni qaytarib olish" onClose={() => setDialog(null)}>
        {dialog?.kind === "unassign" && (
          <ConfirmForm
            text={`${dialog.code.code} (${dialog.code.subject.name}) agentdan olinadi va yana bo'sh kod bo'ladi.`}
            button="Qaytarib olish"
            path="/activation-codes/unassign"
            body={{ codeIds: [dialog.code.id] }}
            conflict="Kod sotilgan yoki ishlatilgan"
            onDone={done}
          />
        )}
      </Sheet>
    </>
  );
}

function HeldCodes({ codes, onUnassign }: { codes: AgentCode[]; onUnassign: (c: AgentCode) => void }) {
  if (!codes.length) return <p className={styles.muted}>Agentda sotilmagan kod yo&apos;q.</p>;
  return (
    <div className={styles.listRows}>
      {codes.map((c) => (
        <div key={c.id} className={`${styles.listRow} ${styles.codeRow}`}>
          <span className={styles.listText}>
            <span className={`${styles.listTitle} ${styles.code}`}>{c.code}</span>
            <span className={styles.listMeta}>
              {[
                c.subject.name,
                formatPrice(c.priceAmount),
                c.assignedAt && `berilgan ${formatDate(c.assignedAt)}`,
                c.expiresAt && `${formatDate(c.expiresAt)} gacha`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          {c.state === "EXPIRED" ? <Pill tone="danger">Muddati o&apos;tgan</Pill> : <Pill tone="off">Sotilmagan</Pill>}
          <button type="button" className={styles.ghost} onClick={() => onUnassign(c)}>
            Qaytarib olish
          </button>
        </div>
      ))}
    </div>
  );
}

/** Cash received from the agent; never more than the balance (the API checks it too). */
function HandoverForm({ agentId, balance, onDone }: { agentId: string; balance: number; onDone: () => void }) {
  const [amount, setAmount] = useState(String(balance));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(amount);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi(`/agents/${agentId}/handovers`, "POST", { amount: n, ...(note.trim() && { note: note.trim() }) });
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Summa agent qoldig'idan katta. Sahifani yangilang" : r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={styles.notice}>
        Agent qoldig&apos;i: <strong>{formatPrice(balance)}</strong>. Qo&apos;lingizga olgan summani yozing. Xato bo&apos;lsa,
        keyin &quot;Bekor qilish&quot; bilan tuzatiladi.
      </p>
      <Field label="Summa, so'm">
        <input
          className={styles.input}
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
        />
      </Field>
      <Field label="Izoh (ixtiyoriy)">
        <input className={styles.input} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button type="submit" className={styles.button} disabled={busy || !n || n > balance}>
        {n ? `${formatPrice(n)} qabul qilindi` : "Summani yozing"}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}
