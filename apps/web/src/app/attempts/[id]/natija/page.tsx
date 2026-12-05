import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getAttempt, getAttemptResult, getMe } from '@/lib/api';
import ResultReview from './result-review';
import styles from '../../../fanlar/[id]/practice/practice.module.css';
import shell from '../../../student.module.css';

export const metadata: Metadata = { title: 'Natija · Sessiya' };

// Figma S·11 (Practice result). Exam results (S·08, S·09) come with M9.
export default function ResultPage({ params }: PageProps<'/attempts/[id]/natija'>) {
  return (
    <Suspense fallback={null}>
      <Result params={params} />
    </Suspense>
  );
}

const num = (n: number) => String(Math.round(n * 100) / 100);

async function Result({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) redirect('/login');
  const [attempt, result] = await Promise.all([getAttempt(id), getAttemptResult(id)]);
  if (!attempt) notFound();
  if (!result) redirect(`/attempts/${id}`);
  if (result.mode !== 'PRACTICE') redirect(`/fanlar/${attempt.subjectId}`);

  const full = result.questions.filter((q) => q.isFullyCorrect).length;
  const partial = result.questions.filter((q) => !q.isFullyCorrect && (q.score ?? 0) > 0).length;
  const wrong = result.questions.length - full - partial;
  const day = new Date(attempt.startedAt).toDateString() === new Date().toDateString() ? 'bugun' : new Date(attempt.startedAt).toLocaleDateString('uz-UZ');

  return (
    <div className={shell.shell}>
      <header className={shell.topBar}>
        <Link href={`/fanlar/${attempt.subjectId}/practice`} className={shell.back}>
          <Image src="/icons/back.svg" width={20} height={20} alt="Orqaga" unoptimized />
          <span className={shell.backText}>
            <span className={shell.backTitle}>Practice natijasi</span>
            <span className={shell.backCode}>
              {attempt.subjectName} · {attempt.totalQuestions} savol · {day}
            </span>
          </span>
        </Link>
      </header>
      <main className={styles.content}>
        <section className={styles.score}>
          <div className={styles.scoreMain}>
            <b>{num(result.score ?? 0)}</b>
            <span>/ {num(result.maxScore)}</span>
          </div>
          <p className={styles.scoreSub}>{Math.round(result.scorePercent ?? 0)}%</p>
        </section>
        <div className={styles.notice}>Practice ball bermaydi va reytingga ta&apos;sir qilmaydi.</div>
        <section className={styles.breakdown}>
          <div><span>To&apos;liq to&apos;g&apos;ri</span><b>{full}</b></div>
          <div><span>Qisman to&apos;g&apos;ri</span><b>{partial}</b></div>
          <div><span>Noto&apos;g&apos;ri</span><b>{wrong}</b></div>
        </section>
        <div className={styles.head}>
          <h2>Javoblar</h2>
          <span>{result.questions.length} ta</span>
        </div>
        <ResultReview questions={attempt.questions} result={result.questions} />
      </main>
      <footer className={styles.bottom}>
        <Link href={`/fanlar/${attempt.subjectId}/practice`} className={styles.secondary}>
          Qayta ishlash
        </Link>
        <Link href={`/fanlar/${attempt.subjectId}/practice`} className={styles.primary}>
          Yangi mashq
        </Link>
      </footer>
    </div>
  );
}
