// Student subject types and formatting, safe for client components.
/** A subject row of the catalog or of "my subjects" (API `SubjectCard`). */
export type SubjectCard = {
  id: string;
  name: string;
  code: string | null;
  priceAmount: number;
  course: number;
  semester: number;
  questionCount: number;
  hasAccess: boolean;
  /** Free subject (price 0, D116): open to its own university or school, no code form */
  isFree: boolean;
  /** The subject belongs to a school (D111): `programName` is its grade */
  isSchool: boolean;
  /** In the user's own university or school: only these can start a Duel (D117) */
  isOwn: boolean;
  /** Programme name; for a school subject its grade, e.g. "8-sinf" */
  programName: string;
};

export type SubjectView = SubjectCard & {
  description: string | null;
  sampleCount: number;
  exam: { questionCount: number; timeLimitMinutes: number; passPercent: number };
};


/** "150 000 so'm" */
export const formatPrice = (amount: number) =>
  `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
