"use client";

import { useEffect, useState } from "react";
import { agentApi, formatPrice, type AgentHandover, type AgentSaleRow, type AgentSummary } from "@/lib/admin";
import {
  Breakdown,
  HandoverList,
  PeriodChips,
  SalesList,
  SummaryFacts,
  periodQuery,
  type PeriodKey,
} from "../../admin/agents/finance-ui";
import { Sheet } from "../../admin/sheet";
import { Chips } from "../../admin/ui";
import styles from "../../admin/admin.module.css";
import { Loading } from "../../spinner";

type Tab = "sales" | "unconfirmed" | "handovers";
type Data = { summary: AgentSummary; sales: AgentSaleRow[]; handovers: AgentHandover[] };

/** Read only, except "Pulni oldim" on a sale written at redemption. */
export default function AgentReport() {
  const [period, setPeriod] = useState<PeriodKey>("all");
  const [tab, setTab] = useState<Tab>("sales");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<AgentSaleRow | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const q = periodQuery(period);
    void Promise.all([
      agentApi<AgentSummary>(`/summary${q}`),
      agentApi<AgentSaleRow[]>(`/sales${q}`),
      agentApi<AgentHandover[]>("/handovers"),
    ]).then(([s, l, h]) => {
      if (!active) return;
      if (s.ok && l.ok && h.ok) setData({ summary: s.data, sales: l.data, handovers: h.data });
      else setError(!s.ok ? s.error : !l.ok ? l.error : !h.ok ? h.error : null);
    });
    return () => {
      active = false;
    };
  }, [period, version]);

  const unconfirmed = data?.sales.filter((s) => !s.cancelledAt && !s.cashConfirmedAt) ?? [];

  return (
    <>
      <PeriodChips value={period} onChange={setPeriod} />
      {error && <p className={styles.error}>{error}</p>}
      {!data && !error && <Loading size={32} />}
      {data && (
        <>
          <SummaryFacts s={data.summary} period={period} />
          <Chips
            value={tab}
            options={[
              { value: "sales", label: `Sotuvlar · ${data.sales.length}` },
              ...(unconfirmed.length
                ? [{ value: "unconfirmed" as const, label: `Pul tasdiqlanmagan · ${unconfirmed.length}` }]
                : []),
              { value: "handovers", label: `Topshirilgan · ${data.handovers.length}` },
            ]}
            onChange={setTab}
          />
          {tab === "handovers" ? (
            <HandoverList list={data.handovers} />
          ) : (
            <SalesList
              sales={tab === "unconfirmed" ? unconfirmed : data.sales}
              action={(s) =>
                !s.cancelledAt &&
                !s.cashConfirmedAt && (
                  <button type="button" className={styles.ghost} onClick={() => setConfirm(s)}>
                    Pulni oldim
                  </button>
                )
              }
            />
          )}
          <Breakdown s={data.summary} />
        </>
      )}
      <Sheet open={!!confirm} title="Pulni oldim" onClose={() => setConfirm(null)}>
        {confirm && (
          <ConfirmFormAgent
            sale={confirm}
            onDone={() => {
              setConfirm(null);
              setVersion((v) => v + 1);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function ConfirmFormAgent({ sale, onDone }: { sale: AgentSaleRow; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await agentApi(`/sales/${sale.id}/confirm-cash`, "POST");
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Allaqachon tasdiqlangan" : r.error);
    onDone();
  }
  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={styles.notice}>
        {sale.subject.name} kodi ishlatilgan. Uning puli ({formatPrice(sale.amount)}) sizda ekanini tasdiqlaysizmi?
      </p>
      <button type="submit" className={styles.button} disabled={busy}>
        Ha, pulni oldim
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}
