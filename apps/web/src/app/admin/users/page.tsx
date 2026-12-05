import { Suspense } from "react";
import type { Metadata } from "next";
import UsersAdmin from "./users-admin";

export const metadata: Metadata = {
  title: "Foydalanuvchilar · Admin · Sessiya",
};

export default function UsersPage() {
  return (
    <Suspense fallback={null}>
      <UsersAdmin />
    </Suspense>
  );
}
