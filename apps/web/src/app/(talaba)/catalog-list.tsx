'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { formatPrice, type SubjectCard } from '@/lib/subjects';
import { Badge, meta } from '../student-ui';
import styles from '../student.module.css';

const ALL = '';

/**
 * Catalog rows with a name search (Figma S·02). For a school pupil (D113) `myGrade`
 * adds grade chips: the pupil's own grade first and chosen, other grades stay open.
 */
export default function CatalogList({ subjects, myGrade }: { subjects: SubjectCard[]; myGrade?: string }) {
  const [query, setQuery] = useState('');
  const grades =
    myGrade === undefined
      ? []
      : [...new Set(subjects.map((s) => s.programName))].sort((a, b) =>
          a === myGrade ? -1 : b === myGrade ? 1 : a.localeCompare(b, 'uz', { numeric: true }),
        );
  const [grade, setGrade] = useState(myGrade !== undefined && grades.includes(myGrade) ? myGrade : ALL);
  const q = query.trim().toLocaleLowerCase('uz');
  const inGrade = grade === ALL ? subjects : subjects.filter((s) => s.programName === grade);
  const shown = q ? inGrade.filter((s) => s.name.toLocaleLowerCase('uz').includes(q)) : inGrade;

  return (
    <>
      <input
        type="search"
        className={styles.input}
        placeholder="Fan nomini qidiring"
        aria-label="Fan nomini qidiring"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {grades.length > 1 && (
        <div className={styles.chips} role="group" aria-label="Sinf bo'yicha saralash">
          {[ALL, ...grades].map((g) => (
            <button
              key={g || 'all'}
              type="button"
              aria-pressed={grade === g}
              className={styles.chip}
              onClick={() => setGrade(g)}
            >
              {g || 'Hammasi'}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className={styles.empty}>{subjects.length === 0 ? myGrade !== undefined ? "Maktabingizda hali fan yo'q." : "Universitetingizda hali fan yo'q." : 'Hech narsa topilmadi.'}</p>
      ) : (
        <ul className={styles.tiles}>
          {shown.map((s) => (
            <li key={s.id}>
              <Link href={`/fanlar/${s.id}`} className={styles.tile}>
                <span className={styles.rowText}>
                  <span className={styles.rowTitle}>{s.name}</span>
                  <span className={styles.rowMeta}>
                    {meta(s.code, s.isSchool && grade === ALL && s.programName, `${s.questionCount} savol`)}
                  </span>
                </span>
                <span className={styles.tileFoot}>
                  {s.hasAccess && !s.isFree ? (
                    <Badge tone="success">Sizda bor</Badge>
                  ) : s.isFree ? (
                    <Badge tone="success">Bepul</Badge>
                  ) : (
                    <span className={styles.price}>{formatPrice(s.priceAmount)}</span>
                  )}
                  <Image src="/icons/chev-right.svg" width={16} height={16} alt="" unoptimized />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
