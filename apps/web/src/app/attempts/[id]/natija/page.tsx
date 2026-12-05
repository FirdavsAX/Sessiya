import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getAttempt, getAttemptResult, getMe, getShadowOverview } from '@/lib/api';
import { Badge } from '../../../student-ui';
import ShadowButton from '../../../fanlar/[id]/practice/shadow-button';
import ResultReview from './result-review';
import styles from '../../../fanlar/[id]/practice/practice.module.css';
import shell from '../../../student.module.css';

export const metadata: Metadata = { title: 'Natija · Sessiya' };

// Figma S·11 (Practice result), S·08 / S·09 (Exam result: passed / not passed). Endless reuses S·11 with its own statistics (D41).
export default function ResultPage({ params }: PageProps<'/attempts/[id]/natija'>) {
  return (
    <Suspense fallback={null}>
      <Result params={params} />
    </Suspense>
  );
}

const num = (n: number) => String(Math.round(n * 100) / 100);

function compare(now: number, before: number): string {
  const d = Math.round((now - before) * 100) / 100;
  return d === 0 ? "asl natija bilan bir xil" : d > 0 ? `asl natijadan +${num(d)} ball yuqori` : `asl natijadan ${num(-d)} ball past`;
}

async function Result({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) redirect('/login');
  const [attempt, result] = await Promise.all([getAttempt(id), getAttemptResult(id)]);
  if (!attempt) notFound();
  if (!result) redirect(`/attempts/${id}`);
  const exam = result.mode === 'EXAM_SIMULATION';
  const endless = result.mode === 'ENDLESS' ? result.endless : null;
  const shadow = result.mode === 'SHADOW';
  if (result.mode !== 'PRACTICE' && !shadow && !exam && !endless) redirect(`/fanlar/${attempt.subjectId}`);
  const back = exam || endless ? `/fanlar/${attempt.subjectId}` : `/fanlar/${attempt.subjectId}/practice`;
  if (endless) return <EndlessResult attempt={attempt} result={result} stats={endless} back={back} />;
  const expired = result.score === null;
  // Only the latest finished Practice can be repeated (D84)
  const canShadow = result.mode === 'PRACTICE' && (await getShadowOverview(attempt.subjectId)).source?.id === result.id;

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
            <span className={shell.backTitle}>{exam ? 'Imtihon natijasi' : shadow ? 'Qayta ishlash natijasi' : 'Practice natijasi'}</span>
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
              <div className={styles.notice}>
                {result.source && (
                  <>
                    <b>
                      Asl urinish: {num(result.source.score)} / {num(result.source.maxScore)} · {Math.round(result.source.scorePercent)}%
                    </b>
                    {' · '}
                    {compare(result.score ?? 0, result.source.score)}.{' '}
                  </>
                )}
                {shadow ? 'Qayta ishlash' : 'Practice'} ball bermaydi va reytingga ta&apos;sir qilmaydi.
              </div>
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
            {canShadow && <ShadowButton subjectId={attempt.subjectId} />}
            <Link href={back} className={styles.primary}>
              Yangi mashq
            </Link>
          </>
        )}
      </footer>
    </div>
  );
}

function EndlessResult({
  attempt,
  result,
  stats,
  back,
}: {
  attempt: NonNullable<Awaited<ReturnType<typeof getAttempt>>>;
  result: NonNullable<Awaited<ReturnType<typeof getAttemptResult>>>;
  stats: { answered: number; correct: number; bestStreak: number };
  back: string;
}) {
  // Only the questions the student reached are reviewed
  const reached = result.questions.filter((q) => q.selectedOptionIds.length > 0);
  const ids = new Set(reached.map((q) => q.questionId));
  return (
    <div className={shell.shell}>
      <header className={shell.topBar}>
        <Link href={back} className={shell.back}>
          <Image src="/icons/back.svg" width={20} height={20} alt="Orqaga" unoptimized />
          <span className={shell.backText}>
            <span className={shell.backTitle}>Endless natijasi</span>
            <span className={shell.backCode}>{attempt.subjectName}</span>
          </span>
        </Link>
      </header>
      <main className={styles.content}>
        <section className={styles.score}>
          <div className={styles.scoreMain}>
            <b>{stats.correct}</b>
            <span>/ {stats.answered}</span>
          </div>
          <p className={styles.scoreSub}>to&apos;g&apos;ri javob</p>
        </section>
        <div className={styles.notice}>Endless ball bermaydi va reytingga ta&apos;sir qilmaydi.</div>
        <section className={styles.breakdown}>
          <div><span>Javoblar</span><b>{stats.answered}</b></div>
          <div><span>To&apos;g&apos;ri</span><b>{stats.correct}</b></div>
          <div><span>Eng yaxshi streak</span><b>{stats.bestStreak}</b></div>
        </section>
        <div className={styles.head}>
          <h2>Javoblar</h2>
          <span>{reached.length} ta</span>
        </div>
        <ResultReview questions={attempt.questions.filter((q) => ids.has(q.questionId))} result={reached} />
      </main>
      <footer className={styles.bottom}>
        <Link href={back} className={styles.primary}>
          Fanga qaytish
        </Link>
      </footer>
    </div>
  );
}
