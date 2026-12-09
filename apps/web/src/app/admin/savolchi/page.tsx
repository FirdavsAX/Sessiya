import { Suspense } from "react";
import type { Metadata } from "next";
import SavolchiAdmin from "./savolchi-admin";

export const metadata: Metadata = { title: "Savolchi · Admin · Asosan" };

export default function SavolchiPage() {
  return (
    <Suspense fallback={null}>
      <SavolchiAdmin />
    </Suspense>
  );
}
