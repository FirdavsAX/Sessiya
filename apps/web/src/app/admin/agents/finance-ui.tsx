"use client";

import type { ReactNode } from "react";
import {
  formatDate,
  formatPrice,
  type AgentCustomer,
  type AgentHandover,
  type AgentSaleRow,
  type AgentSummary,
} from "@/lib/admin";
import { Chips, Pill } from "../ui";
import styles from "../admin.module.css";

/**
 * Agent money parts shared by the admin's agent page and the agent's own
 * report (D107). No separate Figma screens: built from the admin panel's
 * facts block, lists, pills and tables.
 */

export type PeriodKey = "all" | "today" | "month";

/** Today in Tashkent as "2026-12-06". */
function tashkentToday(): string {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
}

/** The API's ?from=&to= for a period chip. */
export function periodQuery(p: PeriodKey): string {
  if (p === "all") return "";
  const today = tashkentToday();
  return p === "today" ? `?from=${today}&to=${today}` : `?from=${today.slice(0, 8)}01&to=${today}`;
}

export function PeriodChips({ value, onChange }: { value: PeriodKey; onChange: (p: PeriodKey) => void }) {
  return (
    <Chips
      value={value}
      options={[
        { value: "all", label: "Hammasi" },
        { value: "month", label: "Shu oy" },
        { value: "today", label: "Bugun" },
      ]}
      onChange={onChange}
    />
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.fact}>
      <span>{label}</span>
      <span>{children}</span>
    </div>
  );
}

/** Sold (owed), unconfirmed, handed over and the balance; the balance is always all time. */
export function SummaryFacts({ s, period }: { s: AgentSummary; period: PeriodKey }) {
  return (
    <div className={styles.facts}>
      <Fact label="Sotuv summasi">
        {formatPrice(s.soldAmount)} · {s.soldCount} ta
      </Fact>
      <Fact label="Qo'lda / avtomatik">
        {s.manualCount} / {s.autoCount}
      </Fact>
      <Fact label="Pul tasdiqlanmagan">
        {s.unconfirmedCount ? `${formatPrice(s.unconfirmedAmount)} · ${s.unconfirmedCount} ta` : "—"}
      </Fact>
      <Fact label="Ishlatilgan kodlar">{s.redeemedCount} ta</Fact>
      <Fact label="Topshirilgan">{formatPrice(s.handedOver)}</Fact>
      <Fact label={period === "all" ? "Qoldiq (qarz)" : "Qoldiq (qarz), jami"}>
        <strong>{formatPrice(s.balance)}</strong>
      </Fact>
      <Fact label="Qo'lida sotilmagan kod">
        {s.unsold} ta{s.expiredUnsold ? ` · muddati o'tgan ${s.expiredUnsold} ta` : ""}
      </Fact>
    </div>
  );
}

/** Sales by subject and by day (Tashkent days). */
export function Breakdown({ s }: { s: AgentSummary }) {
  if (!s.soldCount) return null;
  return (
    <>
      <h2 className={styles.sectionTitle}>Fanlar bo&apos;yicha</h2>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Fan</th>
            <th>Soni</th>
            <th>Summa</th>
          </tr>
        </thead>
        <tbody>
          {s.bySubject.map((r) => (
            <tr key={r.subject.id}>
              <td>{r.subject.name}</td>
              <td>{r.count}</td>
              <td>{formatPrice(r.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2 className={styles.sectionTitle}>Kunlar bo&apos;yicha</h2>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Kun</th>
            <th>Soni</th>
            <th>Summa</th>
          </tr>
        </thead>
        <tbody>
          {s.byDay.slice(0, 31).map((r) => (
            <tr key={r.day}>
              <td>{formatDate(`${r.day}T00:00:00+05:00`)}</td>
              <td>{r.count}</td>
              <td>{formatPrice(r.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const who = (c: { displayName: string; telegramUsername: string | null }) =>
  c.telegramUsername ? `@${c.telegramUsername}` : c.displayName;

/** Sales, newest first; automatic ones and unconfirmed cash are marked. */
export function SalesList({
  sales,
  action,
}: {
  sales: AgentSaleRow[];
  /** A button for a row, e.g. "Pulni oldim" or "Bekor qilish" */
  action?: (s: AgentSaleRow) => ReactNode;
}) {
  if (!sales.length) return <p className={styles.muted}>Sotuv yo&apos;q.</p>;
  return (
    <div className={styles.listRows}>
      {sales.map((s) => (
        <div key={s.id} className={`${styles.listRow} ${styles.codeRow}`}>
          <span className={styles.listText}>
            <span className={styles.listTitle}>
              {s.subject.name} · {formatPrice(s.amount)}
            </span>
            <span className={styles.listMeta}>
              {[
                <span key="c" className={styles.code}>
                  {s.code.code}
                </span>,
                formatDate(s.soldAt, true),
                s.source === "REDEMPTION" ? "avtomatik (kod ishlatilganda)" : "agent yozgan",
                s.note && `"${s.note}"`,
                s.customer && `ishlatdi: ${who(s.customer)}`,
                s.cancelledAt && `bekor qilindi ${formatDate(s.cancelledAt)}: ${s.cancelReason}`,
              ]
                .filter(Boolean)
                .flatMap((x, i) => (i ? [" · ", x] : [x]))}
            </span>
          </span>
          {s.cancelledAt ? (
            <Pill tone="off">Bekor qilingan</Pill>
          ) : !s.cashConfirmedAt ? (
            <Pill tone="danger">Pul tasdiqlanmagan</Pill>
          ) : s.redeemedAt ? (
            <Pill tone="on">Ishlatilgan</Pill>
          ) : (
            <Pill tone="accent">Sotilgan</Pill>
          )}
          {action?.(s)}
        </div>
      ))}
    </div>
  );
}

/** Cash the agent handed over; a reversal is its own negative row. */
export function HandoverList({
  list,
  action,
}: {
  list: AgentHandover[];
  action?: (h: AgentHandover) => ReactNode;
}) {
  if (!list.length) return <p className={styles.muted}>Hali pul topshirilmagan.</p>;
  return (
    <div className={styles.listRows}>
      {list.map((h) => (
        <div key={h.id} className={`${styles.listRow} ${styles.codeRow}`}>
          <span className={styles.listText}>
            <span className={styles.listTitle}>{formatPrice(h.amount)}</span>
            <span className={styles.listMeta}>
              {[
                formatDate(h.receivedAt, true),
                `qabul qildi: ${h.receivedBy.displayName}`,
                h.note && `"${h.note}"`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          {h.reversesId ? (
            <Pill tone="danger">Tuzatish</Pill>
          ) : h.reversedBy ? (
            <Pill tone="off">Bekor qilingan</Pill>
          ) : (
            <Pill tone="on">Topshirildi</Pill>
          )}
          {action?.(h)}
        </div>
      ))}
    </div>
  );
}

export function CustomerList({ list }: { list: AgentCustomer[] }) {
  if (!list.length) return <p className={styles.muted}>Hali hech kim kodni ishlatmagan.</p>;
  return (
    <div className={styles.listRows}>
      {list.map((c) => (
        <div key={c.id} className={styles.listRow}>
          <span className={styles.listText}>
            <span className={styles.listTitle}>{c.customer.displayName}</span>
            <span className={styles.listMeta}>
              {[
                c.customer.telegramUsername && `@${c.customer.telegramUsername}`,
                c.customer.university,
                c.subject.name,
                formatDate(c.redeemedAt, true),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
