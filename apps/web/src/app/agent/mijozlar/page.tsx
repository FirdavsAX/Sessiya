import type { Metadata } from "next";
import { PageHeader } from "../../admin/ui";
import AgentCustomers from "./agent-customers";

export const metadata: Metadata = { title: "Mijozlar · Agent · Sessiya" };

/** Students who redeemed this agent's codes (D107). */
export default function AgentCustomersPage() {
  return (
    <>
      <PageHeader title="Mijozlarim" subtitle="Kodingizni ishlatgan talabalar." />
      <AgentCustomers />
    </>
  );
}
