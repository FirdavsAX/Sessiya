import { Suspense } from "react";
import type { Metadata } from "next";
import { getMe } from "@/lib/api";
import UsersAdmin from "./users-admin";

export const metadata: Metadata = {
  title: "Foydalanuvchilar · Admin · Sessiya",
};

export default function UsersPage() {
  return (
    <Suspense fallback={null}>
      <Users />
    </Suspense>
  );
}

/** The layout already let only admins in; the API checks every role change again. */
async function Users() {
  const me = await getMe();
  if (!me) return null;
  return <UsersAdmin meId={me.id} isSuperAdmin={me.role === "SUPER_ADMIN"} />;
}
