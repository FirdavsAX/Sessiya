import { Suspense } from "react";
import type { Metadata } from "next";
import SamplesAdmin from "./samples-admin";

export const metadata: Metadata = { title: "Bepul namunalar · Admin · Asosan" };

export default function SamplesPage({
  params,
}: PageProps<"/admin/subjects/[id]/samples">) {
  return (
    <Suspense fallback={null}>
      <SamplesAdmin params={params} />
    </Suspense>
  );
}
