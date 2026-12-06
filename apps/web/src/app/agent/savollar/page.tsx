import type { Metadata } from "next";
import { PageHeader } from "../../admin/ui";
import AgentSubjects from "./agent-subjects";

export const metadata: Metadata = { title: "Savollar · Agent · Sessiya" };

/** Subjects an admin let this agent fix (D108). */
export default function AgentQuestionsPage() {
  return (
    <>
      <PageHeader
        title="Savollar"
        subtitle="Admin sizga bergan fanlar. Tuzatish darhol talabalarga ko'rinadi; eski savol arxivda qoladi."
      />
      <AgentSubjects />
    </>
  );
}
