import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getExamActive, getMe, getSubject } from '@/lib/api';
import AllQuestionsCard from './all-questions-card';
import ExamCard from './exam-card';
import { formatPrice, type SubjectView } from '@/lib/subjects';
import { Badge, meta } from '../../student-ui';
import CodeForm from './code-form';
import styles from '../../student.module.css';

export const metadata: Metadata = { title: 'Fan · Sessiya' };

// Figma S·03 (not opened) and S·04 (opened). Modes arrive in M8–M12 (D75).
export default function SubjectPage({ params }: PageProps<'/fanlar/[id]'>) {
  return (
    <Suspense fallback={null}>
      <Subject params={params} />
    </Suspense>
  );
}

async function Subject({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, getMe()]);
  if (!me) redirect('/login');
  if (!me.profileCompleted) redirect('/onboarding');
  const subject = await getSubject(id);
  if (!subject) notFound();

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <Link href={subject.hasAccess ? '/?tab=mening' : '/?tab=katalog'} className={styles.back}>
          <Image src="/icons/back.svg" width={20} height={20} alt="Orqaga" unoptimized />
          <span className={styles.backText}>
            <span className={styles.backTitle}>{subject.name}</span>
            {subject.code && <span className={styles.backCode}>{subject.code}</span>}
          </span>
        </Link>
      </header>
      <main className={`${styles.content} ${subject.hasAccess ? styles.contentTight : ''}`}>
        {subject.hasAccess ? <Opened subject={subject} examActive={await getExamActive(subject.id)} /> : <NotOpened subject={subject} />}
      </main>
    </div>
  );
}

function Title({ subject, line }: { subject: SubjectView; line: string | null }) {
  return (
    <div className={styles.titleBlock}>
      <h1 className={styles.pageTitle}>{subject.name}</h1>
      {line && <p className={styles.subtitle}>{line}</p>}
    </div>
  );
}

function NotOpened({ subject }: { subject: SubjectView }) {
  return (
    <>
      <Title subject={subject} line={subject.description} />
      <section className={styles.accessCard}>
        <div className={styles.accessHead}>
          <h2>Fanni ochish</h2>
          <span>{formatPrice(subject.priceAmount)}</span>
        </div>
        <CodeForm />
      </section>
      {subject.sampleCount > 0 && (
        <section className={styles.card}>
          <div className={styles.cardHead}>
            <h2>Bepul sinab ko&apos;ring</h2>
            <Badge>{subject.sampleCount} savol</Badge>
          </div>
          <p className={styles.cardText}>
            Practice rejimida {subject.sampleCount} ta namuna savolni ishlang. Boshqa rejimlar fan ochilgandan keyin.
          </p>
          <Link href={`/fanlar/${subject.id}/practice`} className={styles.secondaryButton}>
            Namuna savollarni ishlash
          </Link>
        </section>
      )}
      <div className={styles.sectionHead}>
        <h2>Mavzular</h2>
        <span>Hammasi · {subject.topics.length} ta</span>
      </div>
      {subject.topics.length === 0 ? (
        <p className={styles.empty}>Mavzular hali qo&apos;shilmagan.</p>
      ) : (
        <ul className={styles.list}>
          {subject.topics.map((t) => (
            <li key={t.id} className={styles.topicRow}>
              <Image src="/icons/lock.svg" width={16} height={16} alt="" unoptimized />
              <span className={styles.topicName}>{t.name}</span>
              <span className={styles.rowMeta}>{t.questionCount} savol</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Opened({ subject, examActive }: { subject: SubjectView; examActive: boolean }) {
  const { exam } = subject;
  const modes: { title: string; text: string; href?: string }[] = [
    { title: 'Practice', text: 'Yangi mashq yoki oldingi urinishni qayta ishlash', href: `/fanlar/${subject.id}/practice` },
    { title: 'Endless', text: "Vaqt chegarasisiz, to'xtagan joydan davom ettirish" },
  ];
  return (
    <>
      <Title subject={subject} line={meta(`${subject.questionCount} savol`, `${subject.topicCount} mavzu`)} />
      <p className={styles.owned}>
        <Image src="/icons/check.svg" width={16} height={16} alt="" unoptimized />
        Sizda bor
      </p>
      <div className={styles.sectionHead}>
        <h2>Rejimni tanlang</h2>
      </div>
      <ul className={styles.modes}>
        <li>
          <ExamCard
            subjectId={subject.id}
            text={`${exam.questionCount} savol · ${exam.timeLimitMinutes} daqiqa · o'tish ${exam.passPercent}%`}
            active={examActive}
          />
        </li>
        <li>
          <AllQuestionsCard subjectId={subject.id} />
        </li>
        {modes.map((m) => {
          const body = (
            <>
              <span className={styles.modeText}>
                <span className={styles.modeTitle}>
                  {m.title}
                                    {!m.href && <Badge tone="muted">Tez kunda</Badge>}
                </span>
                <span className={styles.rowMeta}>{m.text}</span>
              </span>
              <Image src="/icons/chev-right.svg" width={16} height={16} alt="" unoptimized />
            </>
          );
          return (
            <li key={m.title}>
              {m.href ? (
                <Link href={m.href} className={`${styles.mode} `}>
                  {body}
                </Link>
              ) : (
                <div className={`${styles.mode} `}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
