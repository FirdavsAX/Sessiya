import { Suspense } from "react";
import type { Metadata } from "next";
import { getMe } from "@/lib/api";
import UserCardAdmin from "./user-card";

export const metadata: Metadata = { title: "Foydalanuvchi · Admin · Sessiya" };

export default function UserPage({ params }: PageProps<"/admin/users/[id]">) {
  return (
    <Suspense fallback={null}>
      <UserCardWithMe params={params} />
    </Suspense>
  );
}

/** The layout already let only admins in; the API checks every action again. */
async function UserCardWithMe({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) return null;
  return <UserCardAdmin id={id} meId={me.id} isSuperAdmin={me.role === "SUPER_ADMIN"} />;
}
