import { Suspense } from "react";
import type { Metadata } from "next";
import SubjectAdmin from "./subject-admin";

export const metadata: Metadata = { title: "Fan · Admin · Sessiya" };

export default function SubjectPage({
  params,
}: PageProps<"/admin/subjects/[id]">) {
  return (
    <Suspense fallback={null}>
      <SubjectAdmin params={params} />
    </Suspense>
  );
}
