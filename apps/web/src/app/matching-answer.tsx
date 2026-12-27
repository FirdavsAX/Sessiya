'use client';

import { EMPTY_PLACE, placesOf, putOption, toAnswer } from '@/lib/placement';
import { Select } from './admin/select';
import styles from './placement-answer.module.css';

/**
 * A matching question while it can change (D142): each left side has a dropdown
 * with all the options beside it. An option another row already has says so, and
 * choosing it moves it here.
 */
export function MatchingAnswer({
  prompts,
  options,
  value,
  onChange,
  before,
}: {
  prompts: string[];
  options: { id: string; text: string }[];
  value: readonly string[];
  onChange: (selected: string[]) => void;
  /** Shadow: the answer given the last time */
  before?: readonly string[];
}) {
  const places = placesOf(value, options.length);
  const text = new Map(options.map((o) => [o.id, o.text]));

  return (
    <ol className={styles.places}>
      {places.map((id, i) => {
        const last = before?.[i];
        const choices = options.map((o) => {
          const at = places.indexOf(o.id);
          return { value: o.id, label: o.text, hint: at >= 0 && at !== i ? `Tanlangan: ${prompts[at]}` : undefined };
        });
        return (
          <li key={i} className={styles.pair}>
            <span className={styles.prompt}>{prompts[i]}</span>
            <Select
              fullText
              aria-label={prompts[i]}
              value={id === EMPTY_PLACE ? '' : id}
              options={id === EMPTY_PLACE ? choices : [...choices, { value: EMPTY_PLACE, label: 'Tanlovni olib tashlash' }]}
              onChange={(next) => onChange(toAnswer(putOption(places, i, next)))}
            />
            {last && last !== EMPTY_PLACE && <p className={styles.note}>Oldin: {text.get(last)}</p>}
          </li>
        );
      })}
    </ol>
  );
}
