import { Suspense } from "react";
import type { Metadata } from "next";
import AgentAdmin from "./agent-admin";

export const metadata: Metadata = { title: "Agent · Admin · Sessiya" };

export default function AgentPage({ params }: PageProps<"/admin/agents/[id]">) {
  return (
    <Suspense fallback={null}>
      <AgentWithId params={params} />
    </Suspense>
  );
}

async function AgentWithId({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AgentAdmin id={id} />;
}
