'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { formatPrice, type SubjectCard } from '@/lib/subjects';
import { Badge, meta } from '../student-ui';
import styles from '../student.module.css';

/** Catalog rows with a name search (Figma S·02). */
export default function CatalogList({ subjects }: { subjects: SubjectCard[] }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLocaleLowerCase('uz');
  const shown = q ? subjects.filter((s) => s.name.toLocaleLowerCase('uz').includes(q)) : subjects;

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
      {shown.length === 0 ? (
        <p className={styles.empty}>{subjects.length === 0 ? "Universitetingizda hali fan yo'q." : 'Hech narsa topilmadi.'}</p>
      ) : (
        <ul className={styles.tiles}>
          {shown.map((s) => (
            <li key={s.id}>
              <Link href={`/fanlar/${s.id}`} className={styles.tile}>
                <span className={styles.rowText}>
                  <span className={styles.rowTitle}>{s.name}</span>
                  <span className={styles.rowMeta}>
                    {meta(s.code, `${s.questionCount} savol`, `${s.topicCount} mavzu`)}
                  </span>
                </span>
                <span className={styles.tileFoot}>
                  {s.hasAccess ? <Badge tone="success">Sizda bor</Badge> : <span className={styles.price}>{formatPrice(s.priceAmount)}</span>}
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
