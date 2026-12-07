'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { adminApi, slugify, type University } from '@/lib/admin';
import { Sheet } from '../sheet';
import { ListRow, PageHeader, Pill } from '../ui';
import styles from '../admin.module.css';
import { Loading } from '../../spinner';

export type Draft = { name: string; city: string; slug: string };
const EMPTY: Draft = { name: '', city: '', slug: '' };

/** Figma A·02: list of universities; a new one is added in a sheet. */
export default function UniversitiesAdmin() {
  const router = useRouter();
  const [list, setList] = useState<University[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let active = true;
    void adminApi<University[]>('/universities').then((r) => {
      if (!active) return;
      if (r.ok) setList(r.data);
      else setLoadError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Universitetlar"
        subtitle="Talabalar onboarding'da faqat faol universitetlarni ko'radi."
        action={
          <button type="button" className={styles.button} onClick={() => setAdding(true)}>
            + Universitet qo&apos;shish
          </button>
        }
      />

      {loadError && <p className={styles.error}>{loadError}</p>}
      {list === null && !loadError && <Loading size={32} />}
      {list?.length === 0 && <p className={styles.muted}>Hali universitet yo&apos;q.</p>}
      {list && list.length > 0 && (
        <div className={styles.listRows}>
          {list.map((u) => (
            <ListRow
              key={u.id}
              href={`/admin/universities/${u.id}`}
              avatar={u.name}
              title={u.name}
              meta={u.city}
              pill={u.isActive ? <Pill tone="on">Faol</Pill> : <Pill tone="off">Yashirin</Pill>}
            />
          ))}
        </div>
      )}

      <Sheet open={adding} title="Yangi universitet" onClose={() => setAdding(false)}>
        <UniversityForm
          submitLabel="Qo'shish"
          onSubmit={(draft) => adminApi<University>('/universities', 'POST', draft)}
          onDone={(u) => {
            setAdding(false);
            router.push(`/admin/universities/${u.id}`);
          }}
        />
      </Sheet>
    </>
  );
}

/** Name, city and slug; the slug follows the name until edited by hand. */
export function UniversityForm({
  initial,
  submitLabel,
  onSubmit,
  onDone,
}: {
  initial?: Draft;
  submitLabel: string;
  onSubmit: (d: Draft) => Promise<{ ok: true; data: University } | { ok: false; error: string }>;
  onDone: (u: University) => void;
}) {
  const [draft, setDraft] = useState<Draft>(initial ?? EMPTY);
  const [slugTouched, setSlugTouched] = useState(!!initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await onSubmit(draft);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(r.data);
  }

  const ready = draft.name.trim() && draft.city.trim() && draft.slug;
  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <Field label="Nomi">
        <input
          className={styles.input}
          value={draft.name}
          maxLength={200}
          onChange={(e) => {
            const name = e.target.value;
            setDraft((d) => ({ ...d, name, slug: slugTouched ? d.slug : slugify(name) }));
          }}
        />
      </Field>
      <Field label="Shahar">
        <input
          className={styles.input}
          value={draft.city}
          maxLength={100}
          onChange={(e) => setDraft((d) => ({ ...d, city: e.target.value }))}
        />
      </Field>
      <Field label="Slug (havola uchun)">
        <input
          className={styles.input}
          value={draft.slug}
          maxLength={60}
          onChange={(e) => {
            setSlugTouched(true);
            setDraft((d) => ({ ...d, slug: e.target.value.toLowerCase() }));
          }}
        />
      </Field>
      <button type="submit" className={styles.button} disabled={!ready || busy}>
        {submitLabel}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

/** Figma on/off switch (A·03 "Talabalarga ko'rinadi"). */
export function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={styles.switch} onClick={onToggle} />;
}

export function StatusToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={styles.status}
      aria-pressed={active}
      title={active ? "Talabalarga ko'rinadi. Bosilsa yashiriladi" : "Talabalarga ko'rinmaydi. Bosilsa faol bo'ladi"}
      onClick={onToggle}
    >
      {active ? 'Faol' : 'Nofaol'}
    </button>
  );
}

export function Field({ label, small, children }: { label: string; small?: boolean; children: React.ReactNode }) {
  return (
    <label className={`${styles.field} ${small ? styles.small : ''}`}>
      <span className={styles.label}>{label}</span>
      {children}
    </label>
  );
}
