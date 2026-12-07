import Image from 'next/image';
import styles from './spinner.module.css';

/**
 * The Sessiya brand spinner (public/brand). `light` is the white variant for
 * coloured buttons; `block` centres it as a page or section loading state.
 */
export function Spinner({ size = 20, light = false }: { size?: number; light?: boolean }) {
  return (
    <Image
      src={light ? '/brand/sessiya-spinner-oq.svg' : '/brand/sessiya-spinner.svg'}
      alt=""
      width={size}
      height={size}
      unoptimized
    />
  );
}

/** Loading state of a page or section: the spinner with "Yuklanmoqda…" for screen readers. */
export function Loading({ size = 48 }: { size?: number }) {
  return (
    <div className={styles.loading} role="status">
      <Spinner size={size} />
      <span className={styles.srOnly}>Yuklanmoqda…</span>
    </div>
  );
}
