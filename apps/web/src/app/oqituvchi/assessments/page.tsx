import type { Metadata } from 'next';
import AssessmentsList from '../../_organizer/assessments-list';

export const metadata: Metadata = { title: "Nazoratlar · O'qituvchi · Asosan" };

export default function AssessmentsPage() {
  return <AssessmentsList base="/oqituvchi" />;
}
