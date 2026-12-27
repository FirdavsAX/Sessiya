'use client';

import { useState } from 'react';
import { EMPTY_PLACE, placesOf, toAnswer } from '@/lib/placement';
import { Check, Close } from './attempts/[id]/icons';
import q from './attempts/[id]/question-screen.module.css';
import { OrderingAnswer } from './ordering-answer';
import styles from './placement-answer.module.css';

const LETTERS = 'ABCDEFGHIJ';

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
 * The answer of a matching or ordering question (D142). While it can change,
 * an ordering question is a list whose rows are dragged into order. Without
 * `onChange` it only shows the answer, and with `correctIds` also what was right.
 */
export function PlacementAnswer(props: Props) {
  const { prompts, options, value, onChange, before } = props;
  if (!prompts && onChange) return <OrderingAnswer options={options} value={value} onChange={onChange} before={before} />;
  return <Places {...props} />;
}

/**
 * The places in turn. In a matching question a tap on an option puts it in the
 * chosen place, or else in the first empty one; a tap on a filled place takes
 * its option back.
 */
function Places({ prompts, options, value, onChange, correctIds, before }: Props) {
  const [target, setTarget] = useState<number | null>(null);
  const places = placesOf(value, options.length);
  const text = new Map(options.map((o) => [o.id, o.text]));
  const free = options.filter((o) => !places.includes(o.id));
  const firstEmpty = places.indexOf(EMPTY_PLACE);
  const next = target !== null && places[target] === EMPTY_PLACE ? target : firstEmpty;

  function put(place: number, id: string) {
    onChange?.(toAnswer(places.map((x, i) => (i === place ? id : x))));
    setTarget(null);
  }

  return (
    <div className={styles.root}>
      <ol className={styles.places}>
        {places.map((id, i) => {
          const filled = id !== EMPTY_PLACE;
          const right = correctIds ? correctIds[i] === id : null;
          const last = before?.[i];
          const tone = right === null ? (filled ? q.optionOn : i === next && onChange ? styles.next : styles.empty) : right ? q.optionRight : q.optionWrong;
          const name = prompts?.[i] ?? `${i + 1}-o'rin`;
          return (
            <li key={i} className={prompts ? styles.pair : undefined}>
              {prompts && <span className={styles.prompt}>{prompts[i]}</span>}
              <button
                type="button"
                className={`${q.option} ${styles.place} ${tone}`}
                disabled={!onChange}
                aria-label={filled ? `${name}: ${text.get(id)}. Bosilsa olib tashlanadi` : `${name}: bo'sh`}
                aria-pressed={!filled && i === next}
                onClick={() => (filled ? put(i, EMPTY_PLACE) : setTarget(i))}
              >
                {!prompts && <span className={q.key}>{i + 1}</span>}
                <span className={q.optionText}>{filled ? text.get(id) : correctIds ? 'Javobsiz' : 'Tanlanmagan'}</span>
                {right ? <Check color="#2f7d4f" size={16} /> : right === false || (filled && onChange) ? <Close color={right === false ? '#b3261e' : undefined} size={16} /> : null}
              </button>
              {right === false && <p className={styles.note}>To&apos;g&apos;risi: {text.get(correctIds![i]!)}</p>}
              {right === null && last && last !== EMPTY_PLACE && <p className={styles.note}>Oldin: {text.get(last)}</p>}
            </li>
          );
        })}
      </ol>
      {onChange && free.length > 0 && (
        <div className={`${q.options} ${q.optionsMulti}`} role="group" aria-label="Variantlar">
          {free.map((o) => (
            <button key={o.id} type="button" className={q.option} onClick={() => put(next, o.id)}>
              <span className={q.key}>{LETTERS[options.indexOf(o)]}</span>
              <span className={q.optionText}>{o.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
