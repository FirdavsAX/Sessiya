import { Suspense } from "react";
import type { Metadata } from "next";
import ImportAdmin from "./import-admin";

export const metadata: Metadata = {
  title: "Savollarni yuklash · Admin · Sessiya",
};

export default function ImportPage({
  params,
}: PageProps<"/admin/subjects/[id]/import">) {
  return (
    <Suspense fallback={null}>
      <ImportAdmin params={params} />
    </Suspense>
  );
}
