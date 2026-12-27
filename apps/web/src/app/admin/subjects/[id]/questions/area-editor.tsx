"use client";

import { useRef, useState, type PointerEvent } from "react";
import Image from "next/image";
import { clampPercent, roundPercent, type Area, type ImageView } from "@/lib/hotspot";
import styles from "../../../admin.module.css";
import own from "../../../../question-picture.module.css";

/** The API takes no more (hotspot.ts) */
const MAX_AREAS = 10;
/** Smaller than this is a slip of the hand, not an area, percent */
const MIN_SIDE = 2;

type Drag = {
  kind: "draw" | "move" | "size";
  index: number;
  /** Where the pointer went down */
  x: number;
  y: number;
  start: Area;
};

/**
 * Draws the right places of a HOTSPOT question (D141): drag on the picture
 * for a new area, drag an area to move it, its corner to resize it.
 */
export function AreaEditor({
  image,
  areas,
  onChange,
}: {
  image: ImageView;
  areas: Area[];
  onChange: (areas: Area[]) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<Area["shape"]>("rect");
  const [selected, setSelected] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const current = areas[selected];

  const at = (e: PointerEvent) => {
    const r = frame.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 100,
      y: ((e.clientY - r.top) / r.height) * 100,
    };
  };
  const replace = (index: number, a: Area) =>
    onChange(areas.map((x, i) => (i === index ? a : x)));

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button > 0 || !e.isPrimary) return;
    const target = e.target as HTMLElement;
    const on = target.closest<HTMLElement>("[data-area]");
    const p = at(e);
    if (on) {
      const index = Number(on.dataset.area);
      setSelected(index);
      setDrag({ kind: target.dataset.handle ? "size" : "move", index, ...p, start: areas[index]! });
    } else {
      if (areas.length >= MAX_AREAS) return;
      const start: Area = { shape, left: p.x, top: p.y, width: 0, height: 0 };
      onChange([...areas, start]);
      setSelected(areas.length);
      setDrag({ kind: "draw", index: areas.length, ...p, start });
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: PointerEvent) {
    if (!drag) return;
    const p = at(e);
    const a = drag.start;
    if (drag.kind === "move") {
      replace(drag.index, {
        ...a,
        left: Math.min(clampPercent(a.left + p.x - drag.x), 100 - a.width),
        top: Math.min(clampPercent(a.top + p.y - drag.y), 100 - a.height),
      });
      return;
    }
    const x = clampPercent(p.x);
    const y = clampPercent(p.y);
    if (drag.kind === "size") {
      replace(drag.index, {
        ...a,
        width: Math.max(MIN_SIDE, x - a.left),
        height: Math.max(MIN_SIDE, y - a.top),
      });
      return;
    }
    replace(drag.index, {
      ...a,
      left: Math.min(x, a.left),
      top: Math.min(y, a.top),
      width: Math.abs(x - a.left),
      height: Math.abs(y - a.top),
    });
  }

  function up() {
    if (!drag) return;
    setDrag(null);
    const kept = areas
      .filter((a) => a.width >= MIN_SIDE && a.height >= MIN_SIDE)
      .map((a) => {
        const left = roundPercent(a.left);
        const top = roundPercent(a.top);
        // Never past the edge after rounding
        return {
          ...a,
          left,
          top,
          width: roundPercent(Math.min(a.width, 100 - left)),
          height: roundPercent(Math.min(a.height, 100 - top)),
        };
      });
    if (kept.length < areas.length) setSelected(Math.max(0, kept.length - 1));
    onChange(kept);
  }

  function pickShape(next: Area["shape"]) {
    setShape(next);
    if (current) replace(selected, { ...current, shape: next });
  }

  return (
    <div className={`${own.stack} ${own.editor}`}>
      <div className={own.shapes}>
        {(["rect", "ellipse"] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={styles.ghost}
            aria-pressed={(current?.shape ?? shape) === s}
            onClick={() => pickShape(s)}
          >
            {s === "rect" ? "To'rtburchak" : "Oval"}
          </button>
        ))}
        <button
          type="button"
          className={styles.ghost}
          disabled={!current}
          onClick={() => {
            onChange(areas.filter((_, i) => i !== selected));
            setSelected(Math.max(0, areas.length - 2));
          }}
        >
          Hududni o&apos;chirish
        </button>
      </div>
      <div
        ref={frame}
        className={own.frame}
        style={{ aspectRatio: image.width / image.height, width: "100%" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <Image src={image.url} width={image.width} height={image.height} alt="Savol rasmi" unoptimized loading="eager" draggable={false} />
        {areas.map((a, i) => (
          <span
            key={i}
            data-area={i}
            className={`${own.area} ${own.editable} ${a.shape === "ellipse" ? own.ellipse : ""} ${i === selected ? own.selected : ""}`}
            style={{ left: `${a.left}%`, top: `${a.top}%`, width: `${a.width}%`, height: `${a.height}%` }}
          >
            <span className={own.handle} data-handle="true" />
          </span>
        ))}
      </div>
      <p className={styles.hint}>
        {areas.length === 0
          ? "To'g'ri joyni rasm ustida bosib torting: yashil hudud chiziladi."
          : `Hududlar: ${areas.length}. Nuqta istalgan biriga tushsa, javob to'g'ri. Yana qo'shish uchun bo'sh joydan torting.`}
      </p>
    </div>
  );
}
