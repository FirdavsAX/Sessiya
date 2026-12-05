import { Suspense } from "react";
import type { Metadata } from "next";
import CodesAdmin from "./codes-admin";

export const metadata: Metadata = { title: "Kodlar · Admin · Sessiya" };

export default function CodesPage() {
  return (
    <Suspense fallback={null}>
      <CodesAdmin />
    </Suspense>
  );
}
