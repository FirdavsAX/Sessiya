"use client";

import { useEffect, useState } from "react";
import { agentApi, type AgentCustomer } from "@/lib/admin";
import { CustomerList } from "../../admin/agents/finance-ui";
import styles from "../../admin/admin.module.css";
import { Loading } from "../../spinner";

export default function AgentCustomers() {
  const [list, setList] = useState<AgentCustomer[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void agentApi<AgentCustomer[]>("/customers").then((r) => {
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
  return <CustomerList list={list} />;
}
