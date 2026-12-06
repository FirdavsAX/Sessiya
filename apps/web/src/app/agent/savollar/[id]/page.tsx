import { Suspense } from "react";
import type { Metadata } from "next";
import QuestionsAdmin from "../../../admin/subjects/[id]/questions/questions-admin";

export const metadata: Metadata = { title: "Savollar · Agent · Sessiya" };

/** The admin's questions screen in agent mode: fix only (D108). The API checks the subject. */
export default function AgentSubjectQuestionsPage({ params }: PageProps<"/agent/savollar/[id]">) {
  return (
    <Suspense fallback={null}>
      <QuestionsAdmin params={params} panel="agent" />
    </Suspense>
  );
}
