'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/admin';
import {
  api,
  COLLECTION_STATUS_LABEL,
  PURPOSE_LABEL,
  type Collection,
  type CollectionDetail,
  type CollectionPurpose,
  type CollectionStatus,
  type CollectionSubject,
  type Page,
} from '@/lib/organizer';
import { Sheet } from '../admin/sheet';
import { Field } from '../admin/universities/universities-admin';
import { Chips, ListRow, PageHeader, Pill } from '../admin/ui';
import { Loading } from '../spinner';
import styles from '../admin/admin.module.css';

type Filter = 'ALL' | CollectionStatus;

export const statusTone = (s: CollectionStatus) => (s === 'PUBLISHED' ? 'on' : s === 'DRAFT' ? 'accent' : 'off');

/**
 * Collections of the caller (D130): a teacher sees the ones they made, an
 * admin every one. Filter by status, search by title; "Yangi to'plam" makes a
 * draft and opens it.
 */
export default function CollectionsList({ base }: { base: string }) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<{ key: string; data: Page<Collection> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const key = `${filter}|${query}`;
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (filter !== 'ALL') params.set('status', filter);
    if (query) params.set('q', query);
    void api<Page<Collection>>(`/collections?${params}`).then((r) => {
      if (!active) return;
      if (r.ok) {
        setPage({ key, data: r.data });
        setError(null);
      } else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [filter, query, key]);

  const list = page?.key === key ? page.data : null;

  return (
    <>
      <PageHeader
        title="To'plamlar"
        subtitle="Fan savollaridan tuzilgan tartiblangan guruhlar: tayyorgarlik yoki nazorat uchun."
        action={
          <button type="button" className={styles.button} onClick={() => setCreating(true)}>
            + Yangi to&apos;plam
          </button>
        }
      />

      <form
        className={styles.searchRow}
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
        }}
      >
        <input className={styles.input} placeholder="Nomi bo'yicha qidirish" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className={styles.ghost}>
          Qidirish
        </button>
      </form>

      <Chips
        value={filter}
        options={[
          { value: 'ALL', label: 'Hammasi' },
          { value: 'DRAFT', label: 'Qoralama' },
          { value: 'PUBLISHED', label: 'Nashr qilingan' },
          { value: 'ARCHIVED', label: 'Arxiv' },
        ]}
        onChange={setFilter}
      />

      {error && <p className={styles.error}>{error}</p>}
      {!list && !error && <Loading size={32} />}
      {list &&
        (list.items.length === 0 ? (
          <p className={styles.muted}>
            {query || filter !== 'ALL' ? "Mos to'plam topilmadi." : "Hali to'plam yo'q. Birinchisini yarating."}
          </p>
        ) : (
          <div className={styles.listRows}>
            {list.items.map((c) => (
              <ListRow
                key={c.id}
                href={`${base}/collections/${c.id}`}
                title={c.title}
                meta={[
                  c.subject.name,
                  `${c.questionCount} savol`,
                  c.purposes.map((p) => PURPOSE_LABEL[p]).join(' + '),
                  formatDate(c.updatedAt),
                ].join(' · ')}
                pill={<Pill tone={statusTone(c.status)}>{COLLECTION_STATUS_LABEL[c.status]}</Pill>}
              />
            ))}
          </div>
        ))}
      {list && list.total > list.items.length && (
        <p className={styles.muted}>
          Birinchi {list.items.length} ta ko&apos;rsatildi (jami {list.total}). Qidiruvdan foydalaning.
        </p>
      )}

      <Sheet open={creating} title="Yangi to'plam" onClose={() => setCreating(false)}>
        <CreateCollection base={base} />
      </Sheet>
    </>
  );
}

/** Subject, title, description and purpose; the draft then opens for adding questions. */
function CreateCollection({ base }: { base: string }) {
  const router = useRouter();
  const [subjects, setSubjects] = useState<CollectionSubject[] | null>(null);
  const [subjectId, setSubjectId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [purposes, setPurposes] = useState<CollectionPurpose[]>(['PREPARATION']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api<CollectionSubject[]>('/collections/subjects').then((r) => {
      if (!active) return;
      if (r.ok) {
        setSubjects(r.data);
        if (r.data.length === 1) setSubjectId(r.data[0]!.id);
      } else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api<CollectionDetail>('/collections', 'POST', {
      subjectId,
      title: title.trim(),
      description: description.trim() || null,
      purposes,
    });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    router.push(`${base}/collections/${r.data.id}`);
  }

  if (subjects && subjects.length === 0) {
    return (
      <div className={styles.sheetForm}>
        <p className={styles.notice}>Sizga hali fan biriktirilmagan. To&apos;plam tuzish uchun admin sizga fan biriktirishi kerak.</p>
      </div>
    );
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <Field label="Fan">
        <select className={styles.input} value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
          <option value="">{subjects ? 'Tanlang' : 'Yuklanmoqda…'}</option>
          {subjects?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.place}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Nomi">
        <input
          className={styles.input}
          maxLength={200}
          placeholder="Yakuniy nazorat savollari"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label="Tavsif (ixtiyoriy)">
        <textarea
          className={styles.textarea}
          maxLength={2000}
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <PurposePicker value={purposes} onChange={setPurposes} />
      <button type="submit" className={styles.button} disabled={busy || !subjectId || !title.trim() || purposes.length === 0}>
        {busy ? 'Yaratilmoqda…' : 'Yaratish'}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

/** Preparation, assessment or both (D130: at least one). */
export function PurposePicker({
  value,
  onChange,
  disabled,
}: {
  value: CollectionPurpose[];
  onChange: (v: CollectionPurpose[]) => void;
  disabled?: boolean;
}) {
  const choice = value.length === 2 ? 'BOTH' : (value[0] ?? 'PREPARATION');
  return (
    <div className={styles.field}>
      <span className={styles.label}>Maqsadi</span>
      <div className={styles.chips} role="group" aria-label="Maqsadi">
        {(
          [
            { value: 'PREPARATION', label: 'Tayyorgarlik' },
            { value: 'ASSESSMENT', label: 'Nazorat' },
            { value: 'BOTH', label: 'Ikkalasi' },
          ] as const
        ).map((o) => (
          <button
            key={o.value}
            type="button"
            className={styles.chip}
            aria-pressed={o.value === choice}
            disabled={disabled}
            onClick={() => onChange(o.value === 'BOTH' ? ['PREPARATION', 'ASSESSMENT'] : [o.value])}
          >
            {o.label}
          </button>
        ))}
      </div>
      <span className={styles.hint}>Nazorat (Assessment) faqat «Nazorat» maqsadli, nashr qilingan to&apos;plamdan tuziladi.</span>
    </div>
  );
}
