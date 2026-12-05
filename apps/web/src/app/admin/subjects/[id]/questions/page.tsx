import { Suspense } from "react";
import type { Metadata } from "next";
import QuestionsAdmin from "./questions-admin";

export const metadata: Metadata = { title: "Savollar · Admin · Sessiya" };

export default function QuestionsPage({
  params,
}: PageProps<"/admin/subjects/[id]/questions">) {
  return (
    <Suspense fallback={null}>
      <QuestionsAdmin params={params} />
    </Suspense>
  );
}
