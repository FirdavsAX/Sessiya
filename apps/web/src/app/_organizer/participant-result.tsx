'use client';

import { useEffect, useState } from 'react';
import { formatDate } from '@/lib/admin';
import { api, ATTEMPT_STATUS_LABEL, type ParticipantResult } from '@/lib/organizer';
import { PageHeader } from '../admin/ui';
import { Loading } from '../spinner';
import { AnswerList, summaryText } from './answer-list';
import styles from '../admin/admin.module.css';

/** One participant's attempt with the key, for the organiser (D135). */
export default function ParticipantResultView({ base, id, userId }: { base: string; id: string; userId: string }) {
  const [r, setR] = useState<ParticipantResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api<ParticipantResult>(`/assessments/${id}/results/${userId}`).then((x) => {
      if (!active) return;
      if (x.ok) setR(x.data);
      else setError(x.error);
    });
    return () => {
      active = false;
    };
  }, [id, userId]);

  const back = { href: `${base}/assessments/${id}`, label: r?.assessment.title ?? 'Nazorat' };
  if (error) {
    return (
      <>
        <PageHeader title="Natija" back={back} />
        <p className={styles.error}>{error}</p>
      </>
    );
  }
  if (!r) return <Loading size={32} />;

  return (
    <>
      <PageHeader title={r.user.displayName} back={back} subtitle={`${r.assessment.title} · ${r.assessment.subject.name}`} />
      <div className={styles.facts}>
        <div className={styles.fact}>
          <span>Holat</span>
          <span>{r.attempt ? ATTEMPT_STATUS_LABEL[r.attempt.status] : ATTEMPT_STATUS_LABEL.NOT_STARTED}</span>
        </div>
        {r.attempt && (
          <div className={styles.fact}>
            <span>Boshlagan</span>
            <span>{formatDate(r.attempt.startedAt, true)}</span>
          </div>
        )}
        {r.attempt?.finishedAt && (
          <div className={styles.fact}>
            <span>Tugatgan</span>
            <span>{formatDate(r.attempt.finishedAt, true)}</span>
          </div>
        )}
        {r.result && (
          <div className={styles.fact}>
            <span>Natija</span>
            <span>{summaryText(r.result)}</span>
          </div>
        )}
      </div>
      {r.questions.length > 0 ? (
        <AnswerList questions={r.questions} />
      ) : (
        <p className={styles.muted}>{r.attempt?.status === 'IN_PROGRESS' ? 'Qatnashchi hali ishlamoqda.' : "Javoblar yo'q."}</p>
      )}
    </>
  );
}
