import type { Metadata } from 'next';
import AssessmentsList from '../../_organizer/assessments-list';

export const metadata: Metadata = { title: 'Nazoratlar · Admin · Asosan' };

export default function AssessmentsPage() {
  return <AssessmentsList base="/admin" />;
}
