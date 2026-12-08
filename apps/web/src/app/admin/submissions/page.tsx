import { Suspense } from "react";
import type { Metadata } from "next";
import SubmissionsAdmin from "./submissions-admin";

export const metadata: Metadata = {
  title: "Tekshiruv navbati · Admin · Asosan",
};

export default function SubmissionsPage() {
  return (
    <Suspense fallback={null}>
      <SubmissionsAdmin />
    </Suspense>
  );
}
