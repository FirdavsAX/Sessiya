'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { forget } from './question-screen';

/**
 * A finished, expired or replaced (ABANDONED) attempt: drop its browser copy and
 * the subject's "continue" pointer (D98), then go back to the subject.
 */
export default function Gone({ id, subjectId }: { id: string; subjectId: string }) {
  const router = useRouter();
  useEffect(() => {
    forget({ id, subjectId });
    router.replace(`/fanlar/${subjectId}`);
  }, [id, subjectId, router]);
  return null;
}
