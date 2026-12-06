import type { Metadata } from "next";
import { PageHeader } from "../ui";
import AgentsAdmin from "./agents-admin";

export const metadata: Metadata = { title: "Agentlar · Admin · Sessiya" };

export default function AgentsPage() {
  return (
    <>
      <PageHeader
        title="Agentlar"
        subtitle="Har agentning sotuvi, topshirgan puli va qoldig'i. Agent qilish: Foydalanuvchilar → foydalanuvchi kartasi."
      />
      <AgentsAdmin />
    </>
  );
}
