import { Suspense } from "react";
import type { Metadata } from "next";
import SubmissionAdmin from "./submission-admin";

export const metadata: Metadata = { title: "Tekshiruv · Admin · Sessiya" };

export default function SubmissionPage({
  params,
}: PageProps<"/admin/submissions/[id]">) {
  return (
    <Suspense fallback={null}>
      <SubmissionWithId params={params} />
    </Suspense>
  );
}

async function SubmissionWithId({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SubmissionAdmin id={id} />;
}
