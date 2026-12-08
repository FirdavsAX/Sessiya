import type { Metadata } from "next";
import ArchivedSubjects from "./archived-subjects";

export const metadata: Metadata = { title: "Arxiv · Fanlar · Admin · Asosan" };

export default function ArchivedSubjectsPage() {
  return <ArchivedSubjects />;
}
