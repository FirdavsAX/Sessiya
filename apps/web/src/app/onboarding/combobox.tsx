'use client';

import { useId, useState } from 'react';
import Image from 'next/image';
import type { Option } from '@/lib/api';
import styles from './onboarding.module.css';

/** An option shown greyed out with "Tez kunda" cannot be picked. */
export type ComboOption = Option & { soon?: boolean };

/** Searchable single-choice list (Figma "Dropdown"): type to filter, pick with mouse or arrows + Enter. */
export default function Combobox({
  label,
  placeholder,
  options,
  value,
  onChange,
  disabled = false,
  error,
}: {
  label: string;
  placeholder: string;
  options: ComboOption[];
  value: Option | null;
  onChange: (option: Option) => void;
  disabled?: boolean;
  error?: string;
}) {
  const id = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const open = query !== null && !disabled;
  const needle = (query ?? '').trim().toLocaleLowerCase('uz');
  const matches = needle ? options.filter((o) => o.name.toLocaleLowerCase('uz').includes(needle)) : options;

  function pick(option: ComboOption | undefined) {
    if (option && !option.soon) onChange(option);
    setQuery(null);
  }

  const icon = disabled ? '-disabled' : '';
  return (
    <div className={styles.field}>
      <label htmlFor={`${id}-input`} className={styles.label}>
        {label}
      </label>
      <div className={styles.combo}>
        <div className={styles.dropdown} data-error={error ? 'true' : undefined} data-disabled={disabled || undefined}>
          <Image src={`/icons/search${icon}.svg`} alt="" width={16} height={16} unoptimized />
          <input
            id={`${id}-input`}
            className={styles.input}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            autoComplete="off"
            placeholder={placeholder}
            disabled={disabled}
            value={query ?? value?.name ?? ''}
            onFocus={() => {
              setQuery('');
              setActive(0);
            }}
            onBlur={() => setQuery(null)}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, matches.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                pick(matches[active]);
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.currentTarget.blur();
              }
            }}
          />
          <Image src={`/icons/chevron${icon}.svg`} alt="" width={16} height={16} unoptimized />
        </div>
        {open && (
          <ul id={`${id}-list`} className={styles.list} role="listbox">
            {matches.length === 0 ? (
              <li className={styles.empty}>Hech narsa topilmadi</li>
            ) : (
              matches.map((option, i) => (
                <li
                  key={option.id}
                  role="option"
                  aria-selected={option.id === value?.id}
                  aria-disabled={option.soon || undefined}
                  data-active={i === active || undefined}
                  className={styles.option}
                  // mousedown, not click: the input's blur would close the list first.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(option);
                    (document.activeElement as HTMLElement | null)?.blur();
                  }}
                >
                  {option.name}
                  {option.soon && <span className={styles.soon}>Tez kunda</span>}
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className={styles.fieldError}>
          {error}
        </p>
      )}
    </div>
  );
}
