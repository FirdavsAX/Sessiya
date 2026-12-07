"use client";

import { useEffect, useState } from "react";
import { adminApi, formatPrice, type AgentRow } from "@/lib/admin";
import { ListRow, Pill } from "../ui";
import styles from "../admin.module.css";
import { Loading } from "../../spinner";

/** Every agent, and former agents with sales on record, with what they owe (D107). */
export default function AgentsAdmin() {
  const [list, setList] = useState<AgentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void adminApi<AgentRow[]>("/agents").then((r) => {
      if (!active) return;
      if (r.ok) setList(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  if (error) return <p className={styles.error}>{error}</p>;
  if (!list) return <Loading size={32} />;
  if (!list.length) return <p className={styles.muted}>Agent yo&apos;q. Foydalanuvchi kartasida &quot;Agent qilish&quot; ni bosing.</p>;

  const owed = list.reduce((sum, a) => sum + a.balance, 0);
  return (
    <>
      <div className={styles.stats}>
        <span>
          Agentlarda jami qoldiq: <strong>{formatPrice(owed)}</strong>
        </span>
      </div>
      <div className={styles.listRows}>
        {list.map((a) => (
          <ListRow
            key={a.id}
            href={`/admin/agents/${a.id}`}
            avatar={a.displayName}
            title={a.displayName}
            meta={[
              `qoldiq ${formatPrice(a.balance)}`,
              `sotilgan ${a.soldCount} ta`,
              `qo'lida ${a.unsold} ta`,
              a.telegramUsername && `@${a.telegramUsername}`,
            ]
              .filter(Boolean)
              .join(" · ")}
            pill={
              !a.active ? (
                <Pill tone="off">Faol emas</Pill>
              ) : a.unconfirmedCount ? (
                <Pill tone="danger">Tasdiqlanmagan {a.unconfirmedCount}</Pill>
              ) : undefined
            }
          />
        ))}
      </div>
    </>
  );
}
