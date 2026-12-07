import { Suspense } from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getDuel, getDuelInvitation, getMySubjects } from '@/lib/api';
import JoinDuel from './join-duel';
import styles from '../../../../student.module.css';
import { Loading } from '../../../../spinner';

export const metadata: Metadata = { title: 'Duelga taklif · Sessiya' };

export default function InvitationPage({ params }: PageProps<'/arena/taklif/[code]'>) {
  return (
    <Suspense fallback={<Loading />}>
      <Invitation params={params} />
    </Suspense>
  );
}

async function Invitation({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const invite = await getDuelInvitation(code);
  if (!invite) notFound();
  // A player of this Duel (the creator, or the opponent coming back after closing
  // the browser) goes to the Duel itself: the API shows it only to its players,
  // so nobody else gets in this way. Expired, finished and cancelled Duels open
  // there too, with their own screen.
  if (await getDuel(invite.duelId)) redirect(`/arena/duel/${invite.duelId}`);
  // Duel only on a subject the student has (the API checks it again on join).
  const owned = (await getMySubjects()).some((s) => s.id === invite.subject.id && s.hasAccess);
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
        {!invite.open ? (
          <p className={styles.note}>Bu taklif endi amal qilmaydi: muddati tugagan yoki raqib allaqachon qo&apos;shilgan.</p>
        ) : owned ? (
          <JoinDuel code={code} duelId={invite.duelId} />
        ) : (
          <>
            <p className={styles.note}>Duelga qo&apos;shilish uchun bu fan sizda olingan bo&apos;lishi kerak.</p>
            <Link href="/?tab=katalog" className={styles.secondaryButton}>
              Fanlar katalogi
            </Link>
          </>
        )}
      </section>
    </>
  );
}
