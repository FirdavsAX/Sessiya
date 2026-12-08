import type { Prisma } from "../../generated/prisma/client.js";

/** What the agent and teacher subject lists need about a subject. */
export const subjectLabelSelect = {
  id: true,
  name: true,
  programTerm: {
    select: {
      course: true,
      semester: true,
      program: {
        select: { name: true, university: { select: { name: true, kind: true } } },
      },
    },
  },
} as const satisfies Prisma.SubjectSelect;

type LabelSubject = Prisma.SubjectGetPayload<{ select: typeof subjectLabelSelect }>;

/** "Uni · Program · 1-kurs 2-semestr", or "Maktab · 110-maktab · 8-sinf" for a school subject (D115). */
export function subjectLabel({ programTerm: t }: Pick<LabelSubject, "programTerm">): {
  label: string;
  isSchool: boolean;
} {
  const isSchool = t.program.university.kind === "SCHOOL";
  return {
    label: isSchool
      ? `Maktab · ${t.program.university.name} · ${t.program.name}`
      : `${t.program.university.name} · ${t.program.name} · ${t.course}-kurs ${t.semester}-semestr`,
    isSchool,
  };
}
