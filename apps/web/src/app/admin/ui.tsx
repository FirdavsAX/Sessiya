import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './admin.module.css';
import { MIN_PAID_PRICE, parsePrice } from '@/lib/admin';

/** "Aziz Rahimov" → "AR" for the round avatars in Figma lists. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}

/** Page title, grey line under it, and the page's main button (Figma A·02, A·05, A·11). */
export function PageHeader({
  title,
  subtitle,
  back,
  action,
}: {
  title: string;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  action?: ReactNode;
}) {
  return (
    <div className={styles.header}>
      {back && (
        <Link href={back.href} className={styles.back}>
          ← {back.label}
        </Link>
      )}
      <div className={styles.headerRow}>
        <div className={styles.headerText}>
          <h1 className={styles.title}>{title}</h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}

type Tone = 'on' | 'off' | 'danger' | 'accent';

/** Small status label: green "Faol", grey "Yashirin", red "Bloklangan". */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={styles.pill} data-tone={tone}>
      {children}
    </span>
  );
}

/** One line of a Figma list: optional avatar, title, grey meta line, pill, ›. */
export function ListRow({
  href,
  avatar,
  title,
  meta,
  pill,
}: {
  href: string;
  avatar?: string;
  title: ReactNode;
  meta?: ReactNode;
  pill?: ReactNode;
}) {
  return (
    <Link href={href} className={styles.listRow}>
      {avatar !== undefined && <span className={styles.avatar}>{initials(avatar)}</span>}
      <span className={styles.listText}>
        <span className={styles.listTitle}>{title}</span>
        {meta && <span className={styles.listMeta}>{meta}</span>}
      </span>
      {pill}
      <span className={styles.chevron} aria-hidden>
        ›
      </span>
    </Link>
  );
}

/** Filter chips (Figma "Hammasi / Bloklangan / Adminlar"). */
export function Chips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className={styles.chips} role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={styles.chip}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Free or paid (D124), for any subject. Paid needs at least MIN_PAID_PRICE so'm.
 * `price` is the input text; "0" means free.
 */
export function PriceField({
  price,
  onChange,
  small,
}: {
  price: string;
  onChange: (price: string) => void;
  small?: boolean;
}) {
  const free = price === "0";
  const amount = parsePrice(price);
  const tooLow = !free && amount !== null && amount < MIN_PAID_PRICE;
  return (
    <div className={`${styles.field} ${small ? styles.small : ""}`}>
      <span className={styles.label}>Narx</span>
      <div className={styles.priceRow}>
        <Chips
          value={free ? "free" : "paid"}
          options={[
            { value: "free", label: "Bepul" },
            { value: "paid", label: "Pullik" },
          ]}
          onChange={(v) => onChange(v === "free" ? "0" : "")}
        />
        {!free && (
          <input
            className={styles.input}
            inputMode="numeric"
            aria-label="Narx (so'm)"
            placeholder={`Kamida ${MIN_PAID_PRICE} so'm`}
            value={price}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
          />
        )}
      </div>
      {tooLow && (
        <span className={styles.hint}>
          Kamida {MIN_PAID_PRICE} so&apos;m. Arzonroq bo&apos;lsa, «Bepul»ni tanlang.
        </span>
      )}
    </div>
  );
}

/** True when the price text is valid for D124: "0" (free) or at least MIN_PAID_PRICE. */
export function priceReady(price: string): boolean {
  const amount = parsePrice(price);
  return amount === 0 || (amount !== null && amount >= MIN_PAID_PRICE);
}
