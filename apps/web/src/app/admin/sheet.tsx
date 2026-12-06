"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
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

  // With cacheComponents, navigating away keeps this page mounted but hidden
  // (React Activity). A modal <dialog> left open stays in the top layer and
  // makes the whole document inert, so every page stops responding. Close it
  // when the page is hidden or unmounted; onClose resets the parent's state.
  useLayoutEffect(() => {
    const d = ref.current;
    return () => {
      if (d?.open) d.close();
    };
  }, []);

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
