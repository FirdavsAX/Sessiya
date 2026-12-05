import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getAttempt, getAttemptResult, getMe } from '@/lib/api';
import { Badge } from '../../../student-ui';
import ResultReview from './result-review';
import styles from '../../../fanlar/[id]/practice/practice.module.css';
import shell from '../../../student.module.css';

export const metadata: Metadata = { title: 'Natija · Sessiya' };

// Figma S·11 (Practice result), S·08 / S·09 (Exam result: passed / not passed).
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
  const exam = result.mode === 'EXAM_SIMULATION';
  if (result.mode !== 'PRACTICE' && !exam) redirect(`/fanlar/${attempt.subjectId}`);
  const back = exam ? `/fanlar/${attempt.subjectId}` : `/fanlar/${attempt.subjectId}/practice`;
  const expired = result.score === null;

  const full = result.questions.filter((q) => q.isFullyCorrect).length;
  const partial = result.questions.filter((q) => !q.isFullyCorrect && (q.score ?? 0) > 0).length;
  const wrong = result.questions.length - full - partial;
  const day = new Date(attempt.startedAt).toDateString() === new Date().toDateString() ? 'bugun' : new Date(attempt.startedAt).toLocaleDateString('uz-UZ');

  return (
    <div className={shell.shell}>
      <header className={shell.topBar}>
        <Link href={back} className={shell.back}>
          <Image src="/icons/back.svg" width={20} height={20} alt="Orqaga" unoptimized />
          <span className={shell.backText}>
            <span className={shell.backTitle}>{exam ? 'Imtihon natijasi' : 'Practice natijasi'}</span>
            <span className={shell.backCode}>
              {attempt.subjectName} · {attempt.totalQuestions} savol · {day}
            </span>
          </span>
        </Link>
      </header>
      <main className={styles.content}>
        {expired ? (
          <div className={styles.notice}>Vaqt tugadi va natija yuborilmadi: imtihon hisoblanmaydi, ball berilmaydi.</div>
        ) : (
          <>
            <section className={styles.score}>
              {exam && <Badge tone={result.passed ? 'success' : 'muted'}>{result.passed ? "O'tdi" : "O'tmadi"}</Badge>}
              <div className={styles.scoreMain}>
                <b>{num(result.score ?? 0)}</b>
                <span>/ {num(result.maxScore)}</span>
              </div>
              <p className={styles.scoreSub}>
                {exam ? `${num(result.scorePercent ?? 0)}% · o'tish chegarasi ${result.passPercent ?? 70}%` : `${Math.round(result.scorePercent ?? 0)}%`}
              </p>
            </section>
            {exam ? (
              <div className={styles.notice}>
                <b>+{num(result.pointsAwarded)} ball</b> reytingga.{' '}
                {result.passed ? 'Imtihon natijasi to\'liq reytingga qo\'shildi.' : "O'tmagan imtihon ball bermaydi. Natija tarixda saqlanadi."}
              </div>
            ) : (
              <div className={styles.notice}>Practice ball bermaydi va reytingga ta&apos;sir qilmaydi.</div>
            )}
          </>
        )}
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
        {exam ? (
          <>
            <Link href={back} className={styles.secondary}>
              Fanga qaytish
            </Link>
            <Link href={back} className={styles.primary}>
              Yana topshirish
            </Link>
          </>
        ) : (
          <>
            <Link href={back} className={styles.secondary}>
              Qayta ishlash
            </Link>
            <Link href={back} className={styles.primary}>
              Yangi mashq
            </Link>
          </>
        )}
      </footer>
    </div>
  );
}
