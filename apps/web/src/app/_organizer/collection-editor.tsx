'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/admin';
import {
  api,
  COLLECTION_STATUS_LABEL,
  PURPOSE_LABEL,
  type AddableQuestion,
  type CollectionDetail,
  type CollectionPurpose,
  type Page,
} from '@/lib/organizer';
import { TYPE_LABEL } from '@/lib/hotspot';
import { QuestionPicture } from '../question-picture';
import { QuestionText } from '../question-text';
import { questionLine } from '@/lib/question-text';
import { Sheet } from '../admin/sheet';
import { Field } from '../admin/universities/universities-admin';
import { PageHeader, Pill } from '../admin/ui';
import { Loading } from '../spinner';
import { PurposePicker, statusTone } from './collections-list';
import styles from '../admin/admin.module.css';
import own from './organizer.module.css';

type Dialog = 'edit' | 'add' | 'publish' | 'archive' | 'delete' | null;

/**
 * One collection (D130): its details, the ordered question list (add, remove,
 * move up/down) and its lifecycle: publish, archive, restore, delete a draft
 * that was never published. Every change goes to the API, which answers with
 * the whole collection; the screen shows that answer.
 */
export default function CollectionEditor({ base, id }: { base: string; id: string }) {
  const router = useRouter();
  const [c, setC] = useState<CollectionDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);

  useEffect(() => {
    let active = true;
    void api<CollectionDetail>(`/collections/${id}`).then((r) => {
      if (!active) return;
      if (r.ok) setC(r.data);
      else setLoadError(r.error);
    });
    return () => {
      active = false;
    };
  }, [id]);

  /** Runs one change; the answer (the whole collection) replaces the screen's copy. */
  async function run(path: string, method: string, body?: unknown): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    const r = await api<CollectionDetail>(`/collections/${id}${path}`, method, body);
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    setC(r.data);
    return true;
  }

  async function move(index: number, delta: -1 | 1) {
    if (!c) return;
    const ids = c.questions.map((x) => x.question.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to]!, ids[index]!];
    await run('/questions/order', 'PUT', { questionIds: ids });
  }

  async function remove() {
    setBusy(true);
    const r = await api(`/collections/${id}`, 'DELETE');
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.replace(`${base}/collections`);
  }

  if (loadError) {
    return (
      <>
        <PageHeader title="To'plam" back={{ href: `${base}/collections`, label: "To'plamlar" }} />
        <p className={styles.error}>{loadError}</p>
      </>
    );
  }
  if (!c) return <Loading size={32} />;

  const draft = c.status === 'DRAFT';
  const archived = c.status === 'ARCHIVED';
  // Questions are added, removed and moved in a draft or a published collection (D130); never in the archive
  const editable = !archived;
  const stale = c.questions.filter((x) => x.question.status !== 'PUBLISHED');

  return (
    <>
      <PageHeader
        title={c.title}
        back={{ href: `${base}/collections`, label: "To'plamlar" }}
        subtitle={[c.subject.name, c.purposes.map((p) => PURPOSE_LABEL[p]).join(' + '), `${c.questionCount} savol`].join(' · ')}
        action={<Pill tone={statusTone(c.status)}>{COLLECTION_STATUS_LABEL[c.status]}</Pill>}
      />

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Ma&apos;lumotlar</h2>
          {editable && (
            <button type="button" className={styles.ghost} onClick={() => setDialog('edit')}>
              Tahrirlash
            </button>
          )}
        </div>
        <div className={styles.facts}>
          <div className={styles.fact}>
            <span>Tavsif</span>
            <span>{c.description ?? '—'}</span>
          </div>
          <div className={styles.fact}>
            <span>Muallif</span>
            <span>{c.createdBy.displayName}</span>
          </div>
          <div className={styles.fact}>
            <span>Yaratilgan</span>
            <span>{formatDate(c.createdAt, true)}</span>
          </div>
          {c.publishedAt && (
            <div className={styles.fact}>
              <span>Nashr qilingan</span>
              <span>{formatDate(c.publishedAt, true)}</span>
            </div>
          )}
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Savollar · {c.questions.length}</h2>
          {editable && (
            <button type="button" className={styles.ghost} onClick={() => setDialog('add')} disabled={busy}>
              + Savol qo&apos;shish
            </button>
          )}
        </div>
        {stale.length > 0 && (
          <p className={styles.noticeDanger}>
            {stale.length} ta savol admin tomonidan arxivlangan. {draft ? 'Nashr qilishdan oldin ularni olib tashlang.' : ''}
          </p>
        )}
        {c.questions.length === 0 ? (
          <p className={styles.muted}>Hali savol yo&apos;q. «Savol qo&apos;shish» orqali fan savollaridan tanlang.</p>
        ) : (
          <div className={styles.rows}>
            {c.questions.map((x, i) => (
              <div key={x.question.id} className={styles.row} data-inactive={x.question.status !== 'PUBLISHED' || undefined}>
                <span className={`${styles.rowTitle} ${styles.grow}`}>
                  <span className={styles.number}>{x.position}.</span> {questionLine(x.question.text)}
                  <span className={`${styles.listMeta} ${own.meta}`}>
                    {[
                      `№ ${x.question.number}`,
                      TYPE_LABEL[x.question.type],
                      x.question.status !== 'PUBLISHED' && 'Arxivlangan',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {editable && (
                  <span className={styles.rowActions}>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label="Yuqoriga"
                      disabled={busy || i === 0}
                      onClick={() => move(i, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label="Pastga"
                      disabled={busy || i === c.questions.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label="Olib tashlash"
                      // A published collection keeps at least one question (D130)
                      disabled={busy || (!draft && c.questions.length === 1)}
                      onClick={() => run(`/questions/${x.question.id}`, 'DELETE')}
                    >
                      ×
                    </button>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {error && <p className={styles.error}>{error}</p>}

      <div className={styles.cardButtons}>
        {draft && (
          <button type="button" className={styles.button} disabled={busy || c.questions.length === 0} onClick={() => setDialog('publish')}>
            Nashr qilish
          </button>
        )}
        {!archived && (
          <button type="button" className={styles.ghostWide} disabled={busy} onClick={() => setDialog('archive')}>
            Arxivlash
          </button>
        )}
        {archived && (
          <button type="button" className={styles.ghostWide} disabled={busy} onClick={() => run('/restore', 'POST')}>
            Arxivdan tiklash
          </button>
        )}
        {draft && !c.publishedAt && (
          <button type="button" className={styles.dangerText} disabled={busy} onClick={() => setDialog('delete')}>
            O&apos;chirish
          </button>
        )}
      </div>

      <Sheet open={dialog === 'edit'} title="To'plamni tahrirlash" onClose={() => setDialog(null)}>
        {dialog === 'edit' && (
          <EditForm
            c={c}
            onSave={async (body) => {
              if (await run('', 'PATCH', body)) setDialog(null);
            }}
            busy={busy}
          />
        )}
      </Sheet>
      <Sheet open={dialog === 'add'} title="Savol qo'shish" onClose={() => setDialog(null)}>
        {dialog === 'add' && (
          <QuestionPicker
            subjectId={c.subject.id}
            taken={new Set(c.questions.map((x) => x.question.id))}
            onAdd={async (questionIds) => {
              if (await run('/questions', 'POST', { questionIds })) setDialog(null);
            }}
            busy={busy}
          />
        )}
      </Sheet>
      <Sheet open={dialog === 'publish'} title="Nashr qilish" onClose={() => setDialog(null)}>
        <Confirm
          text={`${c.questions.length} ta savol bilan nashr qilinadi. Nashrdan keyin ham savol qo'shish va tartibni o'zgartirish mumkin; nazoratlar nashr paytidagi savollarni oladi.`}
          button="Nashr qilish"
          busy={busy}
          error={error}
          onConfirm={async () => {
            if (await run('/publish', 'POST')) setDialog(null);
          }}
        />
      </Sheet>
      <Sheet open={dialog === 'archive'} title="Arxivlash" onClose={() => setDialog(null)}>
        <Confirm
          text="Arxivdagi to'plam o'zgartirilmaydi va yangi nazoratlarda ishlatilmaydi. Tiklansa qoralama bo'ladi va qayta nashr qilish kerak."
          button="Arxivlash"
          busy={busy}
          error={error}
          onConfirm={async () => {
            if (await run('/archive', 'POST')) setDialog(null);
          }}
        />
      </Sheet>
      <Sheet open={dialog === 'delete'} title="O'chirish" onClose={() => setDialog(null)}>
        <Confirm
          text="Qoralama butunlay o'chiriladi. Savollar fanda qoladi."
          button="O'chirish"
          danger
          busy={busy}
          error={error}
          onConfirm={remove}
        />
      </Sheet>
    </>
  );
}

function EditForm({
  c,
  onSave,
  busy,
}: {
  c: CollectionDetail;
  onSave: (body: { title: string; description: string | null; purposes: CollectionPurpose[] }) => void;
  busy: boolean;
}) {
  const [title, setTitle] = useState(c.title);
  const [description, setDescription] = useState(c.description ?? '');
  const [purposes, setPurposes] = useState<CollectionPurpose[]>(c.purposes);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSave({ title: title.trim(), description: description.trim() || null, purposes });
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <Field label="Nomi">
        <input className={styles.input} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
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
      <button type="submit" className={styles.button} disabled={busy || !title.trim() || purposes.length === 0}>
        Saqlash
      </button>
    </form>
  );
}

/** Published questions of the subject, searchable by text or number; ticked ones are added in that order. */
function QuestionPicker({
  subjectId,
  taken,
  onAdd,
  busy,
}: {
  subjectId: string;
  taken: Set<string>;
  onAdd: (ids: string[]) => void;
  busy: boolean;
}) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [page, setPage] = useState<{ key: string; data: Page<AddableQuestion> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const key = `${query}|${pageNo}`;
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(pageNo) });
    if (query) params.set('q', query);
    void api<Page<AddableQuestion>>(`/collections/subjects/${subjectId}/questions?${params}`).then((r) => {
      if (!active) return;
      if (r.ok) setPage({ key, data: r.data });
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [subjectId, query, pageNo, key]);

  const list = page?.key === key ? page.data : null;
  const pages = list ? Math.max(1, Math.ceil(list.total / list.pageSize)) : 1;

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  return (
    <div className={styles.sheetForm}>
      <form
        className={styles.searchRow}
        onSubmit={(e) => {
          e.preventDefault();
          setPageNo(1);
          setQuery(q.trim());
        }}
      >
        <input className={styles.input} placeholder="Matn yoki savol raqami" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className={styles.ghost}>
          Qidirish
        </button>
      </form>
      {error && <p className={styles.error}>{error}</p>}
      {!list && !error && <Loading size={28} />}
      {list && list.items.length === 0 && <p className={styles.muted}>Nashr qilingan savol topilmadi.</p>}
      {list && list.items.length > 0 && (
        <div className={styles.rows}>
          {list.items.map((x) => {
            const inside = taken.has(x.id);
            const on = picked.includes(x.id);
            return (
              <div key={x.id} className={styles.row} data-inactive={inside || undefined}>
                <label
                  className={`${styles.rowTitle} ${styles.grow}`}
                  style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: inside ? 'default' : 'pointer' }}
                >
                  <input type="checkbox" checked={inside || on} disabled={inside} onChange={() => toggle(x.id)} style={{ marginTop: 3 }} />
                  <span>
                    <span className={styles.number}>№ {x.number}.</span> {questionLine(x.text)}
                    <span className={`${styles.listMeta} ${own.meta}`}>
                      {inside ? "To'plamda bor" : TYPE_LABEL[x.type]}
                      {on && ` · ${picked.indexOf(x.id) + 1}-bo'lib qo'shiladi`}
                    </span>
                  </span>
                </label>
                <button type="button" className={styles.ghost} onClick={() => setOpen(open === x.id ? null : x.id)}>
                  {open === x.id ? 'Yopish' : x.type === 'HOTSPOT' ? 'Rasm' : 'Variantlar'}
                </button>
                {open === x.id && <QuestionText text={x.text} tablesOnly />}
                {open === x.id && x.image && (
                  <div style={{ flexBasis: '100%' }}>
                    <QuestionPicture image={x.image} />
                  </div>
                )}
                {open === x.id && x.prompts && (
                  <p className={`${styles.muted} ${styles.options}`} style={{ flexBasis: '100%' }}>
                    Moslanadi: {x.prompts.join(' · ')}
                  </p>
                )}
                {open === x.id && x.options.length > 0 && (
                  <ul className={styles.options} style={{ flexBasis: '100%' }}>
                    {x.options.map((o) => (
                      <li key={o.id}>{o.text}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
      {list && pages > 1 && (
        <div className={styles.cardButtons}>
          <button type="button" className={styles.ghost} disabled={pageNo <= 1} onClick={() => setPageNo(pageNo - 1)}>
            ← Oldingi
          </button>
          <span className={styles.muted}>
            {pageNo} / {pages}
          </span>
          <button type="button" className={styles.ghost} disabled={pageNo >= pages} onClick={() => setPageNo(pageNo + 1)}>
            Keyingi →
          </button>
        </div>
      )}
      <button type="button" className={styles.button} disabled={busy || picked.length === 0} onClick={() => onAdd(picked)}>
        {picked.length ? `${picked.length} ta savolni qo'shish` : 'Savollarni belgilang'}
      </button>
    </div>
  );
}

/** A short confirmation inside a sheet. */
export function Confirm({
  text,
  button,
  danger,
  busy,
  error,
  onConfirm,
}: {
  text: string;
  button: string;
  danger?: boolean;
  busy: boolean;
  error?: string | null;
  onConfirm: () => void;
}) {
  return (
    <div className={styles.sheetForm}>
      <p className={danger ? styles.noticeDanger : styles.notice}>{text}</p>
      <button type="button" className={danger ? styles.buttonDanger : styles.button} disabled={busy} onClick={onConfirm}>
        {button}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </div>
  );
}
