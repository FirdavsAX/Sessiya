"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import styles from "./select.module.css";

const GAP = 6;
const EDGE = 12;
const MAX_HEIGHT = 340;
/** Lists longer than this get a search box. */
const SEARCH_FROM = 8;

/**
 * Keeps an open panel next to its button, above it when there is no room
 * below. The panel is a manual popover: it sits in the top layer, so a sheet
 * or a scrolling card never cuts it.
 */
function useFloating(open: boolean, close: () => void, align: "stretch" | "end") {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const t = trigger.current;
    const p = panel.current;
    if (!open || !t || !p) return;
    p.showPopover?.();
    const place = () => {
      const r = t.getBoundingClientRect();
      const height = window.visualViewport?.height ?? window.innerHeight;
      const width = document.documentElement.clientWidth;
      const below = height - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const up = below < Math.min(p.scrollHeight, 240) && above > below;
      p.style.maxHeight = `${Math.max(120, Math.min(MAX_HEIGHT, up ? above : below))}px`;
      p.style.top = up ? "auto" : `${r.bottom + GAP}px`;
      p.style.bottom = up ? `${window.innerHeight - r.top + GAP}px` : "auto";
      if (align === "stretch") p.style.width = `${Math.min(Math.max(r.width, 220), width - 2 * EDGE)}px`;
      const left = align === "stretch" ? r.left : r.right - p.offsetWidth;
      p.style.left = `${Math.max(EDGE, Math.min(left, width - p.offsetWidth - EDGE))}px`;
    };
    place();
    const outside = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!t.contains(at) && !p.contains(at)) close();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open, close, align]);
  return { trigger, panel };
}

export type SelectOption<T extends string = string> = {
  value: T;
  label: string;
  /** Second, grey line, e.g. where a subject belongs */
  hint?: string;
  /** Heading above the options that share it; keep them next to each other */
  group?: string;
};

/** The panel's dropdown: replaces the browser's <select>. A long list can be searched. */
export function Select<T extends string>({
  value,
  options,
  onChange,
  placeholder = "Tanlang",
  disabled,
  fullText = false,
  "aria-label": ariaLabel,
}: {
  value: T | "";
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Shows the whole chosen text on as many lines as it needs, and never a search box */
  fullText?: boolean;
  "aria-label"?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0);
  const close = useCallback(() => setOpen(false), []);
  const { trigger, panel } = useFloating(open, close, "stretch");

  const current = options.find((o) => o.value === value);
  const searchable = !fullText && options.length > SEARCH_FROM;
  const needle = search.trim().toLocaleLowerCase("uz");
  const shown = needle
    ? options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLocaleLowerCase("uz").includes(needle))
    : options;

  useEffect(() => {
    if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);

  function show() {
    setSearch("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function choose(o: SelectOption<T> | undefined) {
    if (!o) return;
    setOpen(false);
    trigger.current?.focus();
    if (o.value !== value) onChange(o.value);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        show();
      }
      return;
    }
    const typing = e.target instanceof HTMLInputElement;
    if (e.key === "ArrowDown") setActive((i) => Math.min(i + 1, shown.length - 1));
    else if (e.key === "ArrowUp") setActive((i) => Math.max(i - 1, 0));
    else if (e.key === "Home" && !typing) setActive(0);
    else if (e.key === "End" && !typing) setActive(shown.length - 1);
    else if (e.key === "Enter" || (e.key === " " && !typing)) choose(shown[active]);
    else if (e.key === "Escape") {
      // Only the list closes, not the sheet under it
      close();
      trigger.current?.focus();
    } else {
      if (e.key === "Tab") close();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  const activeId = open && shown.length ? `${id}-${active}` : undefined;
  return (
    <div className={styles.root} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className={`${styles.trigger} ${fullText ? styles.fullText : ""}`}
        data-filled={!!current || undefined}
        aria-label={ariaLabel && `${ariaLabel}: ${current?.label ?? placeholder}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={activeId}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
      >
        <span className={styles.value} data-empty={!current || undefined}>
          {current?.label ?? placeholder}
          {current?.hint && <span className={styles.valueHint}> · {current.hint}</span>}
        </span>
        <Arrow />
      </button>
      {open && (
        // A click inside must not reach the <label> around the field: it would press the button again
        <div ref={panel} popover="manual" className={styles.panel} onClick={(e) => e.preventDefault()}>
          {searchable && (
            <input
              ref={focusWithMouse}
              type="text"
              className={styles.search}
              placeholder="Qidirish"
              aria-label="Ro'yxatdan qidirish"
              autoComplete="off"
              aria-controls={`${id}-list`}
              aria-activedescendant={activeId}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setActive(0);
              }}
            />
          )}
          <div id={`${id}-list`} role="listbox" className={styles.list}>
            {shown.length === 0 && <p className={styles.empty}>Hech narsa topilmadi</p>}
            {shown.map((o, i) => (
              <div key={o.value} role="presentation">
                {o.group && o.group !== shown[i - 1]?.group && <div className={styles.group}>{o.group}</div>}
                <div
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={o.value === value}
                  className={styles.option}
                  data-active={i === active || undefined}
                  onPointerMove={() => i !== active && setActive(i)}
                  onClick={() => choose(o)}
                >
                  <span className={styles.optionText}>
                    {o.label}
                    {o.hint && <span className={styles.optionHint}>{o.hint}</span>}
                  </span>
                  {o.value === value && <Check />}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** On a phone the keyboard would cover the list, so the search box waits for a tap there. */
function focusWithMouse(el: HTMLInputElement | null) {
  if (el && window.matchMedia("(hover: hover)").matches) el.focus({ preventScroll: true });
}

export type MenuItem = { label: string; danger?: boolean; onSelect: () => void };

/** "⋯" button with a row's less used actions. */
export function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { trigger, panel } = useFloating(open, close, "end");
  useEffect(() => {
    if (open) panel.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [open, panel]);

  if (items.length === 0) return null;

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === "Tab") return close();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      trigger.current?.focus();
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const all = [...(panel.current?.querySelectorAll("button") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(at + step + all.length) % all.length]?.focus();
  }

  return (
    <div className={styles.menuRoot} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        className={styles.more}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden>
          <circle cx="3.5" cy="9" r="1.5" />
          <circle cx="9" cy="9" r="1.5" />
          <circle cx="14.5" cy="9" r="1.5" />
        </svg>
      </button>
      {open && (
        <div ref={panel} popover="manual" role="menu" className={styles.panel}>
          <div className={styles.list} role="presentation">
            {items.map((x) => (
              <button
                key={x.label}
                type="button"
                role="menuitem"
                className={styles.menuItem}
                data-danger={x.danger || undefined}
                onClick={() => {
                  close();
                  x.onSelect();
                }}
              >
                {x.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A file input that looks like the other buttons; the browser's own one is in English. */
export function FileButton({
  children,
  onFiles,
  ...input
}: {
  children: ReactNode;
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  webkitdirectory?: string;
}) {
  return (
    <label className={styles.file}>
      <input
        type="file"
        {...input}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M8 10.5v-8M4.8 5.5 8 2.3l3.2 3.2M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2" />
      </svg>
      {children}
    </label>
  );
}

function Arrow() {
  return (
    <svg className={styles.arrow} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

function Check() {
  return (
    <svg className={styles.checkMark} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}
