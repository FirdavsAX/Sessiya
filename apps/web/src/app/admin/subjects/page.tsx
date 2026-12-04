import { Suspense } from "react";
import type { Metadata } from "next";
import SubjectsAdmin from "./subjects-admin";

export const metadata: Metadata = { title: "Fanlar · Admin · Sessiya" };

export default function SubjectsPage({
  searchParams,
}: PageProps<"/admin/subjects">) {
  return (
    <Suspense fallback={null}>
      <SubjectsAdmin searchParams={searchParams} />
    </Suspense>
  );
}
