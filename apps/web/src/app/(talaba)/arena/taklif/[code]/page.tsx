import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getDuelInvitation } from '@/lib/api';
import JoinDuel from './join-duel';
import styles from '../../../../student.module.css';

export const metadata: Metadata = { title: 'Duelga taklif · Sessiya' };

export default function InvitationPage({ params }: PageProps<'/arena/taklif/[code]'>) {
  return (
    <Suspense fallback={<p className={styles.empty}>Yuklanmoqda…</p>}>
      <Invitation params={params} />
    </Suspense>
  );
}

async function Invitation({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const invite = await getDuelInvitation(code);
  if (!invite) notFound();
  return (
    <>
      <div className={styles.titleBlock}>
        <h1 className={styles.pageTitle}>Duelga taklif</h1>
        <p className={styles.subtitle}>
          {invite.creator.displayName} sizni <b>{invite.subject.name}</b> fanidan duelga chaqirdi.
        </p>
      </div>
      <section className={`${styles.card} ${styles.accessCard}`}>
        <p className={styles.cardText}>25 savol, har biriga 30 soniya. Ikkalangizga bir xil savollar.</p>
        {invite.open ? (
          <JoinDuel code={code} duelId={invite.duelId} />
        ) : (
          <p className={styles.note}>Bu taklif endi amal qilmaydi: muddati tugagan yoki raqib allaqachon qo&apos;shilgan.</p>
        )}
      </section>
    </>
  );
}
