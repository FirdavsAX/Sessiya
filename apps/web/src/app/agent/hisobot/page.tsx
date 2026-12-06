import type { Metadata } from "next";
import { PageHeader } from "../../admin/ui";
import AgentReport from "./agent-report";

export const metadata: Metadata = { title: "Hisobot · Agent · Sessiya" };

/** The agent's own money (D107): sold, unconfirmed, handed over, balance. */
export default function AgentReportPage() {
  return (
    <>
      <PageHeader
        title="Hisobot"
        subtitle="Sotuvlaringiz, adminga topshirgan pulingiz va qoldiq. Qoldiq = sotuv summasi − topshirilgan."
      />
      <AgentReport />
    </>
  );
}
