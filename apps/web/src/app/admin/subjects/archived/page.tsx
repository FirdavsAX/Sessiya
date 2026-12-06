import type { Metadata } from "next";
import ArchivedSubjects from "./archived-subjects";

export const metadata: Metadata = { title: "Arxiv · Fanlar · Admin · Sessiya" };

export default function ArchivedSubjectsPage() {
  return <ArchivedSubjects />;
}
