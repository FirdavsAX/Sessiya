'use client';

import { EMPTY_PLACE, placesOf } from '@/lib/placement';
import { Check, Close } from './attempts/[id]/icons';
import q from './attempts/[id]/question-screen.module.css';
import { MatchingAnswer } from './matching-answer';
import { OrderingAnswer } from './ordering-answer';
import styles from './placement-answer.module.css';

type Props = {
  /** Matching: the left sides. Without them the places are numbered (ordering) */
  prompts?: string[];
  options: { id: string; text: string }[];
  value: readonly string[];
  onChange?: (selected: string[]) => void;
  /** Shown only once the student may see them */
  correctIds?: readonly string[] | null;
  /** Shadow: the answer given the last time */
  before?: readonly string[];
};

/**
 * The answer of a matching or ordering question (D142). While it can change, a
 * matching question has a dropdown in each row and an ordering question is a
 * list whose rows are dragged into order. Without `onChange` it only shows the
 * answer, and with `correctIds` also what was right.
 */
export function PlacementAnswer({ onChange, ...props }: Props) {
  const { prompts, options, value, before } = props;
  if (!onChange) return <Places {...props} />;
  if (prompts) return <MatchingAnswer prompts={prompts} options={options} value={value} onChange={onChange} before={before} />;
  return <OrderingAnswer options={options} value={value} onChange={onChange} before={before} />;
}

/** The given answer, place by place. */
function Places({ prompts, options, value, correctIds, before }: Omit<Props, 'onChange'>) {
  const text = new Map(options.map((o) => [o.id, o.text]));
  return (
    <ol className={styles.places}>
      {placesOf(value, options.length).map((id, i) => {
        const filled = id !== EMPTY_PLACE;
        const right = correctIds ? correctIds[i] === id : null;
        const last = before?.[i];
        const tone = right === null ? (filled ? q.optionOn : styles.empty) : right ? q.optionRight : q.optionWrong;
        const name = prompts?.[i] ?? `${i + 1}-o'rin`;
        return (
          <li key={i} className={prompts ? styles.pair : undefined}>
            {prompts && <span className={styles.prompt}>{prompts[i]}</span>}
            <button
              type="button"
              className={`${q.option} ${styles.place} ${tone}`}
              disabled
              aria-label={filled ? `${name}: ${text.get(id)}` : `${name}: bo'sh`}
            >
              {!prompts && <span className={q.key}>{i + 1}</span>}
              <span className={q.optionText}>{filled ? text.get(id) : correctIds ? 'Javobsiz' : 'Tanlanmagan'}</span>
              {right ? <Check color="#2f7d4f" size={16} /> : right === false ? <Close color="#b3261e" size={16} /> : null}
            </button>
            {right === false && <p className={styles.note}>To&apos;g&apos;risi: {text.get(correctIds![i]!)}</p>}
            {right === null && last && last !== EMPTY_PLACE && <p className={styles.note}>Oldin: {text.get(last)}</p>}
          </li>
        );
      })}
    </ol>
  );
}
