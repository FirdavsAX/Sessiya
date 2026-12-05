"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./admin.module.css";

/**
 * Figma "sheet": a panel over the page (bottom sheet on a phone, centred
 * dialog on a wide screen). Built on <dialog>, so Esc and focus work natively.
 */
export function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className={styles.sheetHead}>
        <h2 className={styles.cardTitle}>{title}</h2>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Yopish"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {open && children}
    </dialog>
  );
}
