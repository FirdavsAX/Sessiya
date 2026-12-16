import { Suspense } from 'react';
import type { Metadata } from 'next';
import AssessmentShell from './shell';
import MyAssessments from './my-assessments';

export const metadata: Metadata = { title: 'Nazoratlar · Asosan' };

/** The participant's assessments (D133): join with an access code, then each one's state and result. */
export default function AssessmentsPage() {
  return (
    <Suspense fallback={null}>
      <AssessmentShell>
        <MyAssessments />
      </AssessmentShell>
    </Suspense>
  );
}
