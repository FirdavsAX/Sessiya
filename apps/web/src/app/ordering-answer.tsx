'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { filledCount, moveItem, rowsOf } from '@/lib/placement';
import q from './attempts/[id]/question-screen.module.css';
import styles from './ordering-answer.module.css';

/** A pointer that moved less than this is a tap */
const SLOP = 4;
/** A drag this close to the screen's top or bottom scrolls the page; the test's buttons stay at the bottom */
const EDGE = { top: 70, bottom: 150 };
const MAX_SCROLL = 12;

/** A drag: which row, where it would land, and how far it is from its own place. */
type Drag = { from: number; to: number; dy: number; height: number };
/** The pointer (`startY` and the rows' places are measured from the list's top, `y` from the screen's). */
type Grip = { from: number; startY: number; y: number; rows: { top: number; height: number }[] };

/** Where the dragged row is now, kept inside the list. */
function follow(g: Grip, listTop: number): Drag {
  const own = g.rows[g.from]!;
  const end = g.rows[g.rows.length - 1]!;
  const dy = Math.min(Math.max(g.y - listTop - g.startY, -own.top), end.top + end.height - own.top - own.height);
  const top = own.top + dy;
  let to = g.from;
  // It takes a neighbour's place once it covers half of it
  while (to > 0 && top < g.rows[to - 1]!.top + g.rows[to - 1]!.height / 2) to--;
  while (to < g.rows.length - 1 && top + own.height > g.rows[to + 1]!.top + g.rows[to + 1]!.height / 2) to++;
  return { from: g.from, to, dy, height: own.height };
}

const Grab = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    {[3.5, 8, 12.5].flatMap((y) => [5.5, 10.5].map((x) => <circle key={`${x}:${y}`} cx={x} cy={y} r="1.4" />))}
  </svg>
);

const Arrow = ({ down = false }: { down?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={down ? 'M8 3v10M4 9l4 4 4-4' : 'M8 13V3M4 7l4-4 4 4'} />
  </svg>
);

/**
 * An ordering question as one list the student sorts (D142). A finger drags a
 * row by its handle, so the page still scrolls over the text; a mouse drags it
 * by any part. A tap on a row offers one-step arrows, and the arrow keys do the
 * same. The list never comes already solved, so it is an answer only after the
 * first move.
 */
export function OrderingAnswer({
  options,
  value,
  onChange,
  before,
}: {
  options: { id: string; text: string }[];
  value: readonly string[];
  onChange: (selected: string[]) => void;
  /** Shadow: the answer given the last time */
  before?: readonly string[];
}) {
  const rows = rowsOf(
    value,
    options.map((o) => o.id),
  );
  const text = new Map(options.map((o) => [o.id, o.text]));
  const touched = filledCount(value) === options.length;

  const list = useRef<HTMLOListElement>(null);
  const grip = useRef<Grip | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [said, setSaid] = useState('');

  // Rows slide from where they were on the screen to their new place
  const tops = useRef<Map<string, number> | null>(null);
  const items = () => [...list.current!.children] as HTMLElement[];
  useLayoutEffect(() => {
    const old = tops.current;
    tops.current = null;
    if (!old || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const el of items()) {
      const by = (old.get(el.dataset.id!) ?? 0) - el.getBoundingClientRect().top;
      if (Math.abs(by) > 0.5) el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
    }
  });

  function slide() {
    tops.current = new Map(items().map((el) => [el.dataset.id!, el.getBoundingClientRect().top]));
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= rows.length || from === to) return;
    slide();
    setSaid(`${text.get(rows[from]!)}: ${to + 1}-o'rin`);
    onChange(moveItem(rows, from, to));
  }

  function down(e: PointerEvent<HTMLOListElement>) {
    if (e.button > 0 || !e.isPrimary) return;
    const target = e.target as HTMLElement;
    if (target.closest(`.${styles.step}`) || (e.pointerType !== 'mouse' && !target.closest(`.${styles.handle}`))) return;
    const el = target.closest('li');
    if (!el) return;
    grip.current = {
      from: rows.indexOf(el.dataset.id!),
      startY: e.clientY - list.current!.getBoundingClientRect().top,
      y: e.clientY,
      rows: items().map((x) => ({ top: x.offsetTop, height: x.offsetHeight })),
    };
  }
  function moved(e: PointerEvent<HTMLOListElement>) {
    const g = grip.current;
    if (!g) return;
    // The mouse button was let go outside, before the drag began
    if (e.buttons === 0) return stop();
    if (!drag && Math.abs(e.clientY - g.y) < SLOP) return;
    g.y = e.clientY;
    if (!drag) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setActive(null);
    }
    setDrag(follow(g, list.current!.getBoundingClientRect().top));
  }
  function up() {
    const g = grip.current;
    if (g && drag) {
      slide();
      move(g.from, drag.to);
    }
    stop();
  }
  function stop() {
    grip.current = null;
    setDrag(null);
  }

  // A long list scrolls while a row is held near the edge of the screen
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    let frame = requestAnimationFrame(function tick() {
      const g = grip.current;
      if (!g) return;
      const box = list.current!.getBoundingClientRect();
      const bottom = window.innerHeight - EDGE.bottom;
      const over = g.y < EDGE.top && box.top < EDGE.top ? g.y - EDGE.top : g.y > bottom && box.bottom > bottom ? g.y - bottom : 0;
      if (over !== 0) {
        window.scrollBy(0, Math.max(-MAX_SCROLL, Math.min(MAX_SCROLL, over / 5)));
        setDrag(follow(g, list.current!.getBoundingClientRect().top));
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  function key(e: KeyboardEvent, place: number) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!by || drag) return;
    e.preventDefault();
    move(place, place + by);
  }

  // While a row is dragged the others already show the place they would get
  const preview = drag ? moveItem(rows, drag.from, drag.to) : rows;

  return (
    <div className={styles.root}>
      <ol
        ref={list}
        style={drag ? ({ '--held': `${drag.height}px` } as CSSProperties) : undefined}
        className={`${styles.list} ${drag ? styles.sorting : ''}`}
        onPointerDown={down}
        onPointerMove={moved}
        onPointerUp={up}
        onPointerCancel={stop}
      >
        {rows.map((id, i) => {
          const held = drag?.from === i;
          const place = preview.indexOf(id);
          const last = before?.indexOf(id) ?? -1;
          const y = held ? `${drag.dy}px` : drag && place !== i ? `calc((var(--held) + var(--gap)) * ${place - i})` : null;
          return (
            <li
              key={id}
              data-id={id}
              className={`${styles.row} ${held ? styles.held : ''} ${active === id ? styles.active : ''}`}
              style={y ? { transform: `translateY(${y})` } : undefined}
            >
              <button
                type="button"
                className={styles.main}
                aria-expanded={active === id}
                aria-label={`${place + 1}-o'rin: ${text.get(id)}. Strelkalar bilan ko'chiriladi`}
                onClick={() => setActive(active === id ? null : id)}
                onKeyDown={(e) => key(e, i)}
              >
                <span className={`${q.key} ${touched || drag ? styles.placed : ''}`}>{place + 1}</span>
                <span className={q.optionText}>
                  {text.get(id)}
                  {last >= 0 && <small className={styles.before}>Oldin: {last + 1}-o&apos;rinda</small>}
                </span>
              </button>
              {active === id && (
                <>
                  <button type="button" className={styles.step} aria-label="Bir qator yuqoriga" disabled={i === 0} onClick={() => move(i, i - 1)}>
                    <Arrow />
                  </button>
                  <button type="button" className={styles.step} aria-label="Bir qator pastga" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
                    <Arrow down />
                  </button>
                </>
              )}
              <span className={styles.handle} aria-hidden>
                <Grab />
              </span>
            </li>
          );
        })}
      </ol>
      {!touched && <p className={styles.note}>Hali javob berilmagan: qatorlar aralash turibdi. Birinchi ko&apos;chirishdan keyin javob hisobga olinadi.</p>}
      <p className={styles.said} aria-live="polite">
        {said}
      </p>
    </div>
  );
}
