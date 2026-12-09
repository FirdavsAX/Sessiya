'use client';

import { useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { practiceKey } from '@/lib/attempts';
import styles from '../../student.module.css';

const noop = () => () => {};

/**
 * Practice mode card. An unfinished Practice started in this browser is offered
 * to continue, as on the Exam card (D98); its answers are only in this browser.
 */
export default function PracticeCard({ subjectId }: { subjectId: string }) {
  const unfinished = useSyncExternalStore(
    noop,
    () => {
      try {
        return localStorage.getItem(practiceKey(subjectId));
      } catch {
        return null;
      }
    },
    () => null,
  );
  return (
    <Link href={unfinished ? `/attempts/${unfinished}` : `/fanlar/${subjectId}/practice`} className={styles.mode}>
      <span className={styles.modeText}>
        <span className={styles.modeTitle}>Mashq qilish</span>
        <span className={styles.rowMeta}>
          {unfinished ? 'Tugallanmagan mashq bor: davom ettirish' : 'Yangi mashq yoki oldingi urinishni qayta ishlash'}
        </span>
      </span>
      <Image src="/icons/chev-right.svg" width={16} height={16} alt="" unoptimized />
    </Link>
  );
}
