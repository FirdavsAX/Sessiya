import { percent, score, verdict, type ResultQuestion, type ResultSummary } from '@/lib/organizer';
import { isPlacement } from '@/lib/placement';
import { PlacementAnswer } from '../placement-answer';
import { HotspotPicture, QuestionPicture } from '../question-picture';
import { QuestionText } from '../question-text';
import { questionLine } from '@/lib/question-text';
import own from './organizer.module.css';

const LETTERS = 'ABCDEFGHIJ';

/** Score line: "7 / 10 ball · 70%, to'g'ri 7, noto'g'ri 2, javobsiz 1". */
export function summaryText(r: ResultSummary): string {
  return `${score(r.score)} / ${score(r.maxScore)} ball · ${[percent(r.scorePercent), verdict(r)].filter(Boolean).join(' · ')} · to'g'ri ${r.correctCount}, noto'g'ri ${r.incorrectCount}, javobsiz ${r.unansweredCount}`;
}

/**
 * The graded questions of a finished attempt with the key (D135), in the
 * order the participant saw them: what they picked, what was right.
 */
export function AnswerList({ questions }: { questions: ResultQuestion[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {questions.map((q) => (
        <article key={q.questionId} className={own.answer}>
          <div className={own.answerHead}>
            <span>
              {q.position}. {questionLine(q.text)}
            </span>
            <span
              style={{
                whiteSpace: 'nowrap',
                color: q.isCorrect ? 'var(--color-success-text)' : q.answered ? 'var(--color-error-text)' : 'var(--color-text-muted)',
              }}
            >
              {q.isCorrect ? "To'g'ri" : q.answered ? (q.score > 0 ? `Qisman · ${score(q.score)}` : "Noto'g'ri") : 'Javobsiz'}
            </span>
          </div>
          <QuestionText text={q.text} tablesOnly />
          {q.image &&
            (q.correctAreas ? (
              <HotspotPicture image={q.image} point={q.selectedPoint} areas={q.correctAreas} correct={q.isCorrect} />
            ) : (
              <QuestionPicture image={q.image} />
            ))}
          {isPlacement(q.type) ? (
            <PlacementAnswer prompts={q.prompts} options={q.options} value={q.selectedOptionIds} correctIds={q.correctOptionIds} />
          ) : <ul className={own.answerOptions}>
            {q.options.map((o, i) => {
              const picked = q.selectedOptionIds.includes(o.id);
              return (
                <li key={o.id} data-correct={o.isCorrect} data-wrong={picked && !o.isCorrect}>
                  {LETTERS[i]}. {o.text}
                  {picked && ' — tanlangan'}
                  {o.isCorrect && ' ✓'}
                </li>
              );
            })}
          </ul>}
          {q.explanation && <p className={own.explanation}>{q.explanation}</p>}
        </article>
      ))}
    </div>
  );
}
