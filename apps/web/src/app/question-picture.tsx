'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import Image from 'next/image';
import { clampPercent, roundPercent, type Area, type ImageView, type Point } from '@/lib/hotspot';
import styles from './question-picture.module.css';

/** Loads the pictures of the next questions ahead, so they are there when the student gets to them. */
export function usePreload(images: (ImageView | null | undefined)[]) {
  const urls = images.flatMap((i) => i?.url ?? []).join('\n');
  useEffect(() => {
    for (const url of urls.split('\n')) if (url) new window.Image().src = url;
  }, [urls]);
}

/** The picture in its own proportions; whatever lies on it is placed in percent. Offers a reload when it did not load. */
function Frame({ image, children, className = '' }: { image: ImageView; children?: ReactNode; className?: string }) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const ratio = image.width / image.height;
  return (
    <div className={`${styles.frame} ${className}`} style={{ aspectRatio: ratio, width: `min(100%, calc(62vh * ${ratio}))` }}>
      {failed ? (
        <div className={styles.failed}>
          <p>Rasm yuklanmadi.</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setTries((n) => n + 1);
            }}
          >
            Qayta yuklash
          </button>
        </div>
      ) : (
        <>
          <Image
            key={tries}
            src={image.url}
            width={image.width}
            height={image.height}
            alt="Savol rasmi"
            unoptimized
            loading="eager"
            draggable={false}
            onError={() => setFailed(true)}
          />
          {children}
        </>
      )}
    </div>
  );
}

/** A question's picture; a tap opens it over the whole screen. */
export function QuestionPicture({ image }: { image: ImageView }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <Frame image={image}>
        <button type="button" className={styles.open} aria-label="Rasmni kattalashtirish" onClick={() => dialog.current?.showModal()} />
      </Frame>
      <dialog ref={dialog} className={styles.full} onClick={() => dialog.current?.close()}>
        <Image src={image.url} width={image.width} height={image.height} alt="Savol rasmi, kattalashtirilgan" unoptimized />
        <button type="button" className={styles.closeFull}>
          Yopish
        </button>
      </dialog>
    </>
  );
}

const box = (a: Area) => ({ left: `${a.left}%`, top: `${a.top}%`, width: `${a.width}%`, height: `${a.height}%` });
const at = (p: Point) => ({ left: `${p.x}%`, top: `${p.y}%` });
const inPicture = (p: Point) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100;

/** The areas as green shapes on the picture. */
function Areas({ areas }: { areas: readonly Area[] }) {
  return areas.map((a, i) => <span key={i} className={`${styles.area} ${a.shape === 'ellipse' ? styles.ellipse : ''}`} style={box(a)} />);
}

/** The areas with every given point: an organiser sees where the participants went wrong. */
export function MarkedPicture({ image, areas, points }: { image: ImageView; areas: readonly Area[]; points: readonly Point[] }) {
  return (
    <Frame image={image}>
      <Areas areas={areas} />
      {points.map((p, i) => (
        <span key={i} className={styles.point} style={at(p)} />
      ))}
    </Frame>
  );
}

const LOUPE = 124;
const ZOOM = 2.2;

/** What is under the marker, enlarged beside it: a finger covers the place itself. */
function Loupe({ image, point, width, height }: { image: ImageView; point: Point; width: number; height: number }) {
  const x = (point.x / 100) * width;
  const y = (point.y / 100) * height;
  return (
    <span
      className={styles.loupe}
      style={{
        left: Math.min(Math.max(x - LOUPE / 2, 0), width - LOUPE),
        top: y > LOUPE + 26 ? y - LOUPE - 26 : y + 34,
        backgroundImage: `url("${image.url}")`,
        backgroundSize: `${width * ZOOM}px ${height * ZOOM}px`,
        backgroundPosition: `${LOUPE / 2 - x * ZOOM}px ${LOUPE / 2 - y * ZOOM}px`,
      }}
    />
  );
}

/**
 * A HOTSPOT question (D141): the student drags the "Javob" marker onto the
 * picture, or taps the place. The small ring is the exact point. A finger that
 * scrolls the page over the picture never moves the marker. Dragging it off
 * the picture takes the answer back. Without `onChange` it only shows an answer.
 */
export function HotspotPicture({
  image,
  point,
  onChange,
  areas,
  correct,
  before,
}: {
  image: ImageView;
  point: Point | null;
  onChange?: (point: Point | null) => void;
  /** Shown only once the student may see them */
  areas?: readonly Area[] | null;
  /** Colours the marker; left out while the answer is not checked */
  correct?: boolean;
  /** Shadow: where the marker was the last time */
  before?: Point | null;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ point: Point; width: number; height: number } | null>(null);
  // A touch on the picture itself: a tap if it ends where it began
  const tap = useRef(false);
  const shown = drag ? drag.point : point;

  const place = (e: PointerEvent) => {
    const r = root.current!.querySelector(`.${styles.frame}`)!.getBoundingClientRect();
    return {
      point: { x: roundPercent(((e.clientX - r.left) / r.width) * 100), y: roundPercent(((e.clientY - r.top) / r.height) * 100) },
      width: r.width,
      height: r.height,
    };
  };

  function down(e: PointerEvent<HTMLDivElement>) {
    if (!onChange || e.button > 0 || !e.isPrimary) return;
    const target = e.target as HTMLElement;
    const marker = target.closest(`.${styles.marker}`);
    // The reload button is on the picture too
    if (!marker && (!target.closest(`.${styles.canvas}`) || target.closest('button'))) return;
    if (!marker && e.pointerType === 'touch') {
      tap.current = true;
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(place(e));
  }
  function move(e: PointerEvent) {
    if (drag) setDrag(place(e));
  }
  function up(e: PointerEvent) {
    if (!drag && !tap.current) return;
    const p = place(e).point;
    tap.current = false;
    setDrag(null);
    if (inPicture(p)) onChange?.(p);
    else if (point) onChange?.(null);
  }
  function cancel() {
    tap.current = false;
    setDrag(null);
  }
  function key(e: KeyboardEvent) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], Enter: [0, 0] }[e.key];
    if (!step || !onChange || (e.key === 'Enter' && point)) return;
    e.preventDefault();
    const p = point ?? { x: 50, y: 50 };
    onChange({ x: clampPercent(p.x + step[0]!), y: clampPercent(p.y + step[1]!) });
    // The marker in the tray gives way to the one on the picture
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`.${styles.marker}`)?.focus());
  }

  const tone = correct === undefined ? '' : correct ? styles.right : styles.wrong;
  const marker = (extra: object) => (
    <button
      type="button"
      className={`${styles.marker} ${tone}`}
      aria-label="Javob belgisi, strelkalar bilan ham suriladi"
      disabled={!onChange}
      onKeyDown={key}
      {...extra}
    />
  );

  return (
    <div ref={root} className={styles.hotspot} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
      {onChange && (
        <div className={styles.tray}>
          {!shown && marker({})}
          <p>{shown ? "Joyni o'zgartirish uchun belgini suring yoki rasmga bosing." : 'Belgini rasmdagi kerakli joyga suring yoki rasmga bosing.'}</p>
        </div>
      )}
      <Frame image={image} className={onChange ? styles.canvas : ''}>
        {areas && <Areas areas={areas} />}
        {before && <span className={styles.before} style={at(before)} />}
        {shown && marker({ style: at(shown) })}
        {drag && inPicture(drag.point) && <Loupe image={image} {...drag} />}
      </Frame>
    </div>
  );
}
