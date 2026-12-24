'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/admin';
import {
  api,
  ASSESSMENT_STATUS_LABEL,
  fromLocalInput,
  toLocalInput,
  type Assessment,
  type AssessmentStatus,
  type AssessmentWithIdentityCode,
  type Page,
  type UsableCollection,
} from '@/lib/organizer';
import { Sheet } from '../admin/sheet';
import { Field } from '../admin/universities/universities-admin';
import { Chips, ListRow, PageHeader, Pill } from '../admin/ui';
import { Loading } from '../spinner';
import { GradingFields, RankingField, gradingBody, newGradingForm } from './grading-fields';
import styles from '../admin/admin.module.css';

type Filter = 'ALL' | AssessmentStatus;

export const assessmentTone = (s: AssessmentStatus) =>
  s === 'IN_PROGRESS' ? 'on' : s === 'PUBLISHED' || s === 'DRAFT' ? 'accent' : s === 'CANCELLED' ? 'danger' : 'off';

/** Where a newly made identity code waits for the detail page, which shows it once (it is never sent again). */
export const identityCodeKey = (assessmentId: string) => `sessiya:identity-code:${assessmentId}`;

/** "20-dekabr, 09:00 – 11:00" or with both dates when they differ. */
export function windowText(startsAt: string, endsAt: string): string {
  const a = formatDate(startsAt, true);
  const b = formatDate(endsAt, true);
  const [ad, at] = a.split(', ');
  const [bd, bt] = b.split(', ');
  return ad === bd ? `${ad}, ${at} – ${bt}` : `${a} – ${b}`;
}

/**
 * Assessments of the caller (D132): an Authorized Teacher sees their own,
 * an admin every one. "Yangi nazorat" makes a draft from a published
 * ASSESSMENT collection and opens it.
 */
export default function AssessmentsList({ base }: { base: string }) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [page, setPage] = useState<{ key: Filter; data: Page<Assessment> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let active = true;
    void api<Page<Assessment>>(`/assessments${filter === 'ALL' ? '' : `?status=${filter}`}`).then((r) => {
      if (!active) return;
      if (r.ok) {
        setPage({ key: filter, data: r.data });
        setError(null);
      } else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [filter]);

  const list = page?.key === filter ? page.data : null;

  return (
    <>
      <PageHeader
        title="Nazoratlar"
        subtitle="To'plam asosidagi imtihon tadbirlari: vaqt oynasi, kirish havolasi va kodlari, natijalar."
        action={
          <button type="button" className={styles.button} onClick={() => setCreating(true)}>
            + Yangi nazorat
          </button>
        }
      />
      <Chips
        value={filter}
        options={[
          { value: 'ALL', label: 'Hammasi' },
          { value: 'DRAFT', label: 'Qoralama' },
          { value: 'PUBLISHED', label: 'Rejalashtirilgan' },
          { value: 'IN_PROGRESS', label: 'Ketmoqda' },
          { value: 'COMPLETED', label: 'Tugagan' },
          { value: 'CANCELLED', label: 'Bekor qilingan' },
        ]}
        onChange={setFilter}
      />
      {error && <p className={styles.error}>{error}</p>}
      {!list && !error && <Loading size={32} />}
      {list &&
        (list.items.length === 0 ? (
          <p className={styles.muted}>{filter === 'ALL' ? "Hali nazorat yo'q." : "Bu holatda nazorat yo'q."}</p>
        ) : (
          <div className={styles.listRows}>
            {list.items.map((a) => (
              <ListRow
                key={a.id}
                href={`${base}/assessments/${a.id}`}
                title={a.title}
                meta={[
                  a.subject.name,
                  // An admin sees everyone's assessments
                  base === '/admin' && a.createdBy.displayName,
                  windowText(a.startsAt, a.endsAt),
                  `${a.questionCount} savol · ${a.durationMinutes} daqiqa`,
                  a.rankingEnabled && 'reytingli',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                pill={<Pill tone={assessmentTone(a.status)}>{ASSESSMENT_STATUS_LABEL[a.status]}</Pill>}
              />
            ))}
          </div>
        ))}

      <Sheet open={creating} title="Yangi nazorat" onClose={() => setCreating(false)}>
        <CreateAssessment base={base} />
      </Sheet>
    </>
  );
}

/** Default window: starts at the next full hour tomorrow, lasts two hours. */
function defaultWindow(): { startsAt: string; endsAt: string } {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 2 * 3600_000);
  return { startsAt: toLocalInput(start.toISOString()), endsAt: toLocalInput(end.toISOString()) };
}

function CreateAssessment({ base }: { base: string }) {
  const router = useRouter();
  const [collections, setCollections] = useState<UsableCollection[] | null>(null);
  const [collectionId, setCollectionId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [form, setForm] = useState(() => ({ questionCount: '20', durationMinutes: '40', ...defaultWindow() }));
  const [grading, setGrading] = useState(newGradingForm);
  const [rankingEnabled, setRankingEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api<UsableCollection[]>('/assessments/collections').then((r) => {
      if (!active) return;
      if (r.ok) setCollections(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  const collection = collections?.find((c) => c.id === collectionId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const startsAt = fromLocalInput(form.startsAt);
    const endsAt = fromLocalInput(form.endsAt);
    if (!startsAt || !endsAt) return setError('Boshlanish va tugash vaqtini kiriting');
    const rule = gradingBody(grading, Number(form.questionCount));
    if (!rule.ok) return setError(rule.error);
    setBusy(true);
    setError(null);
    const r = await api<AssessmentWithIdentityCode>('/assessments', 'POST', {
      collectionId,
      title: title.trim(),
      description: description.trim() || null,
      questionCount: Number(form.questionCount),
      durationMinutes: Number(form.durationMinutes),
      startsAt,
      endsAt,
      ...rule.body,
      rankingEnabled,
    });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    // The identity code comes back only now; the detail page shows it once from here
    try {
      sessionStorage.setItem(identityCodeKey(r.data.id), r.data.identityCode);
    } catch {}
    router.push(`${base}/assessments/${r.data.id}`);
  }

  if (collections && collections.length === 0) {
    return (
      <div className={styles.sheetForm}>
        <p className={styles.notice}>
          Nazorat uchun nashr qilingan, «Nazorat» maqsadli to&apos;plam kerak. Avval to&apos;plam tuzing va nashr qiling. Fanda nazorat
          o&apos;tkazish huquqini admin beradi.
        </p>
      </div>
    );
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <Field label="To'plam">
        <select
          className={styles.input}
          value={collectionId}
          onChange={(e) => {
            setCollectionId(e.target.value);
            const c = collections?.find((x) => x.id === e.target.value);
            if (c && Number(form.questionCount) > c.liveQuestionCount)
              setForm((f) => ({ ...f, questionCount: String(c.liveQuestionCount) }));
          }}
        >
          <option value="">{collections ? 'Tanlang' : 'Yuklanmoqda…'}</option>
          {collections?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title} — {c.subject.name} · {c.liveQuestionCount} savol
            </option>
          ))}
        </select>
      </Field>
      <Field label="Nomi">
        <input
          className={styles.input}
          maxLength={200}
          placeholder="Oraliq nazorat"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label="Tavsif (ixtiyoriy)">
        <textarea
          className={styles.textarea}
          maxLength={2000}
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <ScheduleFields form={form} onChange={setForm} max={collection?.liveQuestionCount} />
      <GradingFields form={grading} onChange={setGrading} count={Number(form.questionCount)} />
      <RankingField on={rankingEnabled} onChange={setRankingEnabled} />
      <button type="submit" className={styles.button} disabled={busy || !collectionId || !title.trim()}>
        {busy ? 'Yaratilmoqda…' : 'Qoralama yaratish'}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

export type ScheduleForm = { questionCount: string; durationMinutes: string; startsAt: string; endsAt: string };

/** Question count, length and window. `locked` fields cannot change (a running assessment, D132). */
export function ScheduleFields({
  form,
  onChange,
  max,
  locked = {},
}: {
  form: ScheduleForm;
  onChange: (f: ScheduleForm) => void;
  max?: number;
  locked?: Partial<Record<keyof ScheduleForm, boolean>>;
}) {
  const set = (k: keyof ScheduleForm) => (e: { target: { value: string } }) => onChange({ ...form, [k]: e.target.value });
  return (
    <>
      <div className={styles.form}>
        <Field label={max ? `Savollar soni (1–${max})` : 'Savollar soni'} small>
          <input
            className={styles.input}
            type="number"
            min={1}
            max={max ?? 500}
            value={form.questionCount}
            onChange={set('questionCount')}
            disabled={locked.questionCount}
          />
        </Field>
        <Field label="Davomiyligi (daqiqa)" small>
          <input
            className={styles.input}
            type="number"
            min={1}
            max={1440}
            value={form.durationMinutes}
            onChange={set('durationMinutes')}
            disabled={locked.durationMinutes}
          />
        </Field>
      </div>
      <div className={styles.form}>
        <Field label="Boshlanishi" small>
          <input
            className={styles.input}
            type="datetime-local"
            value={form.startsAt}
            onChange={set('startsAt')}
            disabled={locked.startsAt}
          />
        </Field>
        <Field label="Tugashi" small>
          <input className={styles.input} type="datetime-local" value={form.endsAt} onChange={set('endsAt')} disabled={locked.endsAt} />
        </Field>
      </div>
      <span className={styles.hint}>
        Har bir qatnashchi to&apos;plamdan tasodifiy savollar oladi. Kech kirgan qatnashchi faqat tugash vaqtigacha qolgan vaqtni oladi.
      </span>
    </>
  );
}
