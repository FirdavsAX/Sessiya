'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { adminApi, slugify, type University } from '@/lib/admin';
import styles from '../admin.module.css';

type Draft = { name: string; city: string; slug: string };
const EMPTY: Draft = { name: '', city: '', slug: '' };

export default function UniversitiesAdmin() {
  const [list, setList] = useState<University[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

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

  const replace = (u: University) => setList((l) => l && l.map((x) => (x.id === u.id ? u : x)));

  return (
    <>
      <div className={styles.header}>
        <h1 className={styles.title}>Universitetlar</h1>
        <p className={styles.muted}>
          Yangi universitet talabalarga ko&apos;rinmaydi. Yo&apos;nalish va semestrlarni qo&apos;shib, keyin
          &quot;Faol&quot; qiling.
        </p>
      </div>

      <CreateUniversity onCreated={(u) => setList((l) => [...(l ?? []), u].sort((a, b) => a.name.localeCompare(b.name)))} />

      {loadError && <p className={styles.error}>{loadError}</p>}
      {list === null && !loadError && <p className={styles.muted}>Yuklanmoqda…</p>}
      {list?.length === 0 && <p className={styles.muted}>Hali universitet yo&apos;q.</p>}
      {list && list.length > 0 && (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Nomi</th>
              <th className={styles.optional}>Shahar</th>
              <th className={styles.optional}>Slug</th>
              <th>Holat</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((u) => (
              <UniversityRow key={u.id} university={u} onChange={replace} />
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function CreateUniversity({ onCreated }: { onCreated: (u: University) => void }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi<University>('/universities', 'POST', draft);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onCreated(r.data);
    setDraft(EMPTY);
    setSlugTouched(false);
    setError(null);
  }

  const ready = draft.name.trim() && draft.city.trim() && draft.slug;
  return (
    <form className={styles.card} onSubmit={submit}>
      <h2 className={styles.cardTitle}>Yangi universitet</h2>
      <div className={styles.form}>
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
          Qo&apos;shish
        </button>
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

function UniversityRow({ university: u, onChange }: { university: University; onChange: (u: University) => void }) {
  const [edit, setEdit] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(patch: Partial<University>) {
    const r = await adminApi<University>(`/universities/${u.id}`, 'PATCH', patch);
    if (!r.ok) return setError(r.error);
    onChange(r.data);
    setEdit(null);
    setError(null);
  }

  if (edit) {
    return (
      <tr>
        <td colSpan={5}>
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void save(edit);
            }}
          >
            <Field label="Nomi">
              <input className={styles.input} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label="Shahar">
              <input className={styles.input} value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} />
            </Field>
            <Field label="Slug">
              <input
                className={styles.input}
                value={edit.slug}
                onChange={(e) => setEdit({ ...edit, slug: e.target.value.toLowerCase() })}
              />
            </Field>
            <button type="submit" className={styles.button}>
              Saqlash
            </button>
            <button type="button" className={styles.ghost} onClick={() => setEdit(null)}>
              Bekor qilish
            </button>
          </form>
          {error && <p className={styles.error}>{error}</p>}
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>
        <Link href={`/admin/universities/${u.id}`}>{u.name}</Link>
        {error && <p className={styles.error}>{error}</p>}
      </td>
      <td className={styles.optional}>{u.city}</td>
      <td className={styles.optional}>{u.slug}</td>
      <td>
        <StatusToggle active={u.isActive} onToggle={() => save({ isActive: !u.isActive })} />
      </td>
      <td>
        <div className={styles.actions}>
          <button type="button" className={styles.ghost} onClick={() => setEdit({ name: u.name, city: u.city, slug: u.slug })}>
            Tahrirlash
          </button>
        </div>
      </td>
    </tr>
  );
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
