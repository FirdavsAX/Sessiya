'use client';

import { useState } from 'react';
import Image from 'next/image';
import type { AttemptQuestion, AttemptResult } from '@/lib/attempts';
import { countRight, isPlacement } from '@/lib/placement';
import { PlacementAnswer } from '../../../placement-answer';
import { HotspotPicture, QuestionPicture } from '../../../question-picture';
import { QuestionText } from '../../../question-text';
import { questionLine } from '@/lib/question-text';
import styles from '../../../fanlar/[id]/practice/practice.module.css';

const LETTERS = 'ABCDEFGHIJ';

/** Per-question review: tap a row to see what was picked and what was right. */
export default function ResultReview({ questions, result }: { questions: AttemptQuestion[]; result: AttemptResult['questions'] }) {
  const [open, setOpen] = useState<string | null>(null);
  const byId = new Map(questions.map((q) => [q.questionId, q]));

  return (
    <ul className={styles.review}>
      {result.map((r, i) => {
        const q = byId.get(r.questionId);
        if (!q) return null;
        const hit = countRight(q.type, r.selectedOptionIds, r.correctOptionIds);
        const tone = r.isFullyCorrect ? styles.ok : (r.score ?? 0) > 0 ? styles.part : styles.bad;
        const label = r.isFullyCorrect
          ? "To'g'ri"
          : r.selectedOptionIds.length === 0 && !r.selectedPoint
            ? 'Javobsiz'
            : (r.score ?? 0) > 0
              ? `Qisman · ${hit} / ${r.correctOptionIds.length}`
              : "Noto'g'ri";
        const isOpen = open === r.questionId;
        return (
          <li key={r.questionId}>
            <button type="button" className={styles.reviewRow} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.questionId)}>
              <span className={`${styles.num} ${tone}`}>{i + 1}</span>
              <span className={styles.reviewText}>
                <b>{questionLine(q.text)}</b>
                <small className={tone} style={{ background: 'none' }}>{label}</small>
              </span>
              <span className={styles.val}>{(r.score ?? 0).toFixed(2)}</span>
              <Image src="/icons/chev-right.svg" width={16} height={16} alt="" unoptimized className={`${styles.chev} ${isOpen ? styles.chevOpen : ''}`} />
            </button>
            {isOpen && (
              <div className={styles.detail}>
                <QuestionText text={q.text} tablesOnly />
                {q.image &&
                  (q.type === 'HOTSPOT' ? (
                    <HotspotPicture image={q.image} point={r.selectedPoint} areas={r.correctAreas} correct={r.isFullyCorrect ?? false} />
                  ) : (
                    <QuestionPicture image={q.image} />
                  ))}
                {isPlacement(q.type) && (
                  <PlacementAnswer prompts={q.prompts} options={q.options} value={r.selectedOptionIds} correctIds={r.correctOptionIds} />
                )}
                {!isPlacement(q.type) && q.options.map((o, k) => {
                  const right = r.correctOptionIds.includes(o.id);
                  const picked = r.selectedOptionIds.includes(o.id);
                  return (
                    <div key={o.id} className={`${styles.opt} ${right ? styles.optRight : picked ? styles.optWrong : ''}`}>
                      <b>{LETTERS[k]}</b>
                      <span>{o.text}</span>
                      <span className={styles.optTag}>{right && picked ? "To'g'ri · tanlangan" : right ? "To'g'ri" : picked ? 'Tanlangan' : ''}</span>
                    </div>
                  );
                })}
                {r.explanation && <p className={styles.explain}>{r.explanation}</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
