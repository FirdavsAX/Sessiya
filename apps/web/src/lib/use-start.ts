'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * Busy state for a button that starts something and then navigates away
 * (Practice, Qayta ishlash, Exam, Endless).
 *
 * Next.js keeps a page mounted but hidden after navigating away
 * (cacheComponents, React Activity), so its state survives. Without a reset the
 * button stayed disabled when the student came back to the page. Hiding the page
 * resets it and drops a request still in flight, so a late answer never
 * navigates the student away from where they went (same as CreateDuel).
 *
 * `begin()` returns the request's signal, or null while one is already running;
 * `fail()` frees the button after an error.
 */
export function useStart() {
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useLayoutEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
      setBusy(false);
    },
    [],
  );

  const begin = useCallback((): AbortSignal | null => {
    if (pending.current) return null;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    return ctrl.signal;
  }, []);

  const fail = useCallback(() => {
    pending.current = null;
    setBusy(false);
  }, []);

  return { busy, begin, fail };
}
