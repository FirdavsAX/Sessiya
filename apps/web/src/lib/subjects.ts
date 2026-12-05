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
  topicCount: number;
  hasAccess: boolean;
};

export type SubjectView = SubjectCard & {
  description: string | null;
  sampleCount: number;
  exam: { questionCount: number; timeLimitMinutes: number; passPercent: number };
  topics: { id: string; name: string; questionCount: number }[];
};


/** "150 000 so'm" */
export const formatPrice = (amount: number) =>
  `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`;
