'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/admin';
import {
  ANSWER_VISIBILITY_LABEL,
  api,
  ASSESSMENT_STATUS_LABEL,
  ATTEMPT_STATUS_LABEL,
  fromLocalInput,
  percent,
  RESULT_VISIBILITY_LABEL,
  score,
  toLocalInput,
  verdict,
  type AnswerVisibility,
  type Assessment,
  type AssessmentReport,
  type AssessmentWithIdentityCode,
  type ResultVisibility,
} from '@/lib/organizer';
import { isPlacement } from '@/lib/placement';
import { MarkedPicture, QuestionPicture } from '../question-picture';
import { QuestionText } from '../question-text';
import { questionLine } from '@/lib/question-text';
import { Sheet } from '../admin/sheet';
import { Field } from '../admin/universities/universities-admin';
import { PageHeader, Pill } from '../admin/ui';
import { Loading } from '../spinner';
import { assessmentTone, identityCodeKey, ScheduleFields, windowText, type ScheduleForm } from './assessments-list';
import { Confirm } from './collection-editor';
import { GradingFields, RankingField, gradingBody, gradingFormOf } from './grading-fields';
import styles from '../admin/admin.module.css';
import own from './organizer.module.css';

type Dialog = 'edit' | 'publish' | 'cancel' | 'delete' | 'renewAccess' | 'renewIdentity' | null;

/**
 * One assessment for its organiser (D132, D133, D135): settings and window,
 * publishing, the access link and code to share, the participant identity code
 * (shown once, renewable), who joined and their results, and when
 * participants see their result and the key. The backend decides what may
 * change in each status; the form only greys out what it would refuse.
 */
export default function AssessmentDetail({ base, id }: { base: string; id: string }) {
  const router = useRouter();
  const [a, setA] = useState<Assessment | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [identityCode, setIdentityCode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api<Assessment>(`/assessments/${id}`).then((r) => {
      if (!active) return;
      if (!r.ok) return setLoadError(r.error);
      setA(r.data);
      // A code made on the list page waits here to be shown once
      try {
        const code = sessionStorage.getItem(identityCodeKey(id));
        if (code) {
          setIdentityCode(code);
          sessionStorage.removeItem(identityCodeKey(id));
        }
      } catch {}
    });
    return () => {
      active = false;
    };
  }, [id]);

  async function run(path: string, method: string, body?: unknown): Promise<Assessment | null> {
    if (busy) return null;
    setBusy(true);
    setError(null);
    const r = await api<Assessment | AssessmentWithIdentityCode>(`/assessments/${id}${path}`, method, body);
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    if ('identityCode' in r.data) setIdentityCode(r.data.identityCode);
    setA(r.data);
    setDialog(null);
    return r.data;
  }

  async function remove() {
    setBusy(true);
    const r = await api(`/assessments/${id}`, 'DELETE');
    setBusy(false);
    if (!r.ok) return setError(r.error);
    router.replace(`${base}/assessments`);
  }

  if (loadError) {
    return (
      <>
        <PageHeader title="Nazorat" back={{ href: `${base}/assessments`, label: 'Nazoratlar' }} />
        <p className={styles.error}>{loadError}</p>
      </>
    );
  }
  if (!a) return <Loading size={32} />;

  const draft = a.status === 'DRAFT';
  const over = a.status === 'COMPLETED' || a.status === 'CANCELLED';
  const running = a.status === 'IN_PROGRESS';

  return (
    <>
      <PageHeader
        title={a.title}
        back={{ href: `${base}/assessments`, label: 'Nazoratlar' }}
        subtitle={[a.subject.name, windowText(a.startsAt, a.endsAt)].join(' · ')}
        action={<Pill tone={assessmentTone(a.status)}>{ASSESSMENT_STATUS_LABEL[a.status]}</Pill>}
      />

      {identityCode && (
        <section className={own.once}>
          <p className={own.onceLabel}>Qatnashchi identity code</p>
          <p className={own.bigCode}>{identityCode}</p>
          <p className={styles.muted}>
            Kod faqat hozir ko&apos;rinadi: bazada faqat uning izi saqlanadi. Nusxa olib, qatnashchilarga bering. Yo&apos;qotsangiz,
            yangisini yarating (eskisi ishlamay qoladi).
          </p>
          <div className={styles.cardButtons}>
            <CopyButton text={identityCode} label="Nusxa olish" />
            <button type="button" className={styles.ghostWide} onClick={() => setIdentityCode(null)}>
              Saqladim, yopish
            </button>
          </div>
        </section>
      )}

      {!draft && !over && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Kirish</h2>
          <p className={styles.muted}>
            Talaba havolani ochadi yoki kirish kodini kiritadi, Telegram orqali kiradi va siz bergan identity code&apos;ni yozadi.
          </p>
          <div className={styles.facts}>
            <div className={styles.fact}>
              <span>Havola</span>
              <span className={own.link}>{a.accessLink}</span>
            </div>
            <div className={styles.fact}>
              <span>Kirish kodi</span>
              <span className={styles.code}>{a.accessCode}</span>
            </div>
            <div className={styles.fact}>
              <span>Identity code</span>
              <span className={styles.code}>••••-{a.identityCodeHint}</span>
            </div>
          </div>
          <div className={styles.cardButtons}>
            <CopyButton text={a.accessLink} label="Havolani nusxalash" />
            <CopyButton text={a.accessCode} label="Kodni nusxalash" />
          </div>
          <div className={styles.cardButtons}>
            <button type="button" className={styles.ghost} disabled={busy} onClick={() => setDialog('renewAccess')}>
              Havola va kodni yangilash
            </button>
            <button type="button" className={styles.ghost} disabled={busy} onClick={() => setDialog('renewIdentity')}>
              Yangi identity code
            </button>
          </div>
        </section>
      )}

      {draft && (
        <p className={styles.notice}>
          Qoralama talabalarga ko&apos;rinmaydi. Nashr qilingach havola, kirish kodi va identity code ishlaydi; savollar puli
          to&apos;plamdan muzlatiladi. Identity code oxiri: <span className={styles.code}>{a.identityCodeHint}</span>
          {' · '}
          <button type="button" className={own.inlineLink} disabled={busy} onClick={() => setDialog('renewIdentity')}>
            yangisini yaratish
          </button>
        </p>
      )}

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Sozlamalar</h2>
          {!over && (
            <button type="button" className={styles.ghost} onClick={() => setDialog('edit')}>
              Tahrirlash
            </button>
          )}
        </div>
        <div className={styles.facts}>
          {base === '/admin' && (
            <div className={styles.fact}>
              <span>Yaratgan</span>
              <span>{a.createdBy.displayName}</span>
            </div>
          )}
          <div className={styles.fact}>
            <span>To&apos;plam</span>
            <span>{a.collection.title}</span>
          </div>
          <div className={styles.fact}>
            <span>Savollar</span>
            <span>
              {a.questionCount} ta{a.poolSize !== null && ` (puldan: ${a.poolSize})`}
            </span>
          </div>
          <div className={styles.fact}>
            <span>Jami ball</span>
            <span>
              {score(a.totalPoints)} (har savol {score(a.totalPoints / a.questionCount)})
            </span>
          </div>
          <div className={styles.fact}>
            <span>O&apos;tish bali</span>
            <span>
              {a.passPoints === null ? 'Belgilanmagan' : `${score(a.passPoints)} (${percent((a.passPoints / a.totalPoints) * 100)})`}
            </span>
          </div>
          {a.gradeScale && (
            <div className={styles.fact}>
              <span>Baholar</span>
              <span>{a.gradeScale.map((l) => `${l.label}: ${l.minPercent}% dan`).join(' · ')}</span>
            </div>
          )}
          <div className={styles.fact}>
            <span>Reyting</span>
            <span>{a.rankingEnabled ? 'Yoqilgan' : "O'chiq"}</span>
          </div>
          <div className={styles.fact}>
            <span>Davomiyligi</span>
            <span>{a.durationMinutes} daqiqa</span>
          </div>
          <div className={styles.fact}>
            <span>Boshlanishi</span>
            <span>{formatDate(a.startsAt, true)}</span>
          </div>
          <div className={styles.fact}>
            <span>Tugashi</span>
            <span>{formatDate(a.endsAt, true)}</span>
          </div>
          {a.description && (
            <div className={styles.fact}>
              <span>Tavsif</span>
              <span>{a.description}</span>
            </div>
          )}
        </div>
      </section>

      {error && <p className={styles.error}>{error}</p>}

      <div className={styles.cardButtons}>
        {draft && (
          <button type="button" className={styles.button} disabled={busy} onClick={() => setDialog('publish')}>
            Nashr qilish
          </button>
        )}
        {(a.status === 'PUBLISHED' || running) && (
          <button type="button" className={styles.ghostWide} disabled={busy} onClick={() => setDialog('cancel')}>
            Bekor qilish
          </button>
        )}
        {draft && (
          <button type="button" className={styles.dangerText} disabled={busy} onClick={() => setDialog('delete')}>
            O&apos;chirish
          </button>
        )}
      </div>

      {!draft && <Report base={base} id={id} live={running} />}

      <Sheet open={dialog === 'edit'} title="Nazorat sozlamalari" onClose={() => setDialog(null)}>
        {dialog === 'edit' && <EditForm a={a} busy={busy} error={error} onSave={(body) => run('', 'PATCH', body)} />}
      </Sheet>
      <Sheet open={dialog === 'publish'} title="Nashr qilish" onClose={() => setDialog(null)}>
        <Confirm
          text="Nashrdan keyin to'plamni almashtirib bo'lmaydi: uning hozirgi savollari nazorat puliga muzlatiladi. Havola va kodlar ishlay boshlaydi."
          button="Nashr qilish"
          busy={busy}
          error={error}
          onConfirm={() => void run('/publish', 'POST')}
        />
      </Sheet>
      <Sheet open={dialog === 'cancel'} title="Bekor qilish" onClose={() => setDialog(null)}>
        <Confirm
          text={
            running
              ? "Nazorat hozir ketmoqda. Bekor qilinsa, kirish darhol yopiladi va qatnashchilar javob bera olmaydi. Buni qaytarib bo'lmaydi."
              : "Kirish yopiladi va nazorat o'tkazilmaydi. Buni qaytarib bo'lmaydi."
          }
          button="Nazoratni bekor qilish"
          danger
          busy={busy}
          error={error}
          onConfirm={() => void run('/cancel', 'POST')}
        />
      </Sheet>
      <Sheet open={dialog === 'delete'} title="O'chirish" onClose={() => setDialog(null)}>
        <Confirm text="Qoralama butunlay o'chiriladi." button="O'chirish" danger busy={busy} error={error} onConfirm={remove} />
      </Sheet>
      <Sheet open={dialog === 'renewAccess'} title="Havola va kodni yangilash" onClose={() => setDialog(null)}>
        <Confirm
          text="Yangi havola va kirish kodi yaratiladi, eskilari darhol ishlamay qoladi. Allaqachon qo'shilgan qatnashchilar ta'sirlanmaydi."
          button="Yangilash"
          busy={busy}
          error={error}
          onConfirm={() => void run('/access-code', 'POST')}
        />
      </Sheet>
      <Sheet open={dialog === 'renewIdentity'} title="Yangi identity code" onClose={() => setDialog(null)}>
        <Confirm
          text="Yangi identity code yaratiladi va bir marta ko'rsatiladi. Eski kod darhol ishlamay qoladi; allaqachon qo'shilganlar ta'sirlanmaydi."
          button="Yaratish"
          busy={busy}
          error={error}
          onConfirm={() => void run('/identity-code', 'POST')}
        />
      </Sheet>
    </>
  );
}

function EditForm({
  a,
  busy,
  error,
  onSave,
}: {
  a: Assessment;
  busy: boolean;
  error: string | null;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const [title, setTitle] = useState(a.title);
  const [description, setDescription] = useState(a.description ?? '');
  const [form, setForm] = useState<ScheduleForm>({
    questionCount: String(a.questionCount),
    durationMinutes: String(a.durationMinutes),
    startsAt: toLocalInput(a.startsAt),
    endsAt: toLocalInput(a.endsAt),
  });
  const [grading, setGrading] = useState(() => gradingFormOf(a));
  const [rankingEnabled, setRankingEnabled] = useState(a.rankingEnabled);
  const [problem, setProblem] = useState<string | null>(null);
  const running = a.status === 'IN_PROGRESS';

  function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    const body: Record<string, unknown> = { title: title.trim(), description: description.trim() || null };
    const endsAt = fromLocalInput(form.endsAt);
    if (endsAt && form.endsAt !== toLocalInput(a.endsAt)) body.endsAt = endsAt;
    if (!running) {
      const rule = gradingBody(grading, Number(form.questionCount));
      if (!rule.ok) return setProblem(rule.error);
      Object.assign(body, rule.body);
      if (rankingEnabled !== a.rankingEnabled) body.rankingEnabled = rankingEnabled;
      if (Number(form.questionCount) !== a.questionCount) body.questionCount = Number(form.questionCount);
      if (Number(form.durationMinutes) !== a.durationMinutes) body.durationMinutes = Number(form.durationMinutes);
      const startsAt = fromLocalInput(form.startsAt);
      if (startsAt && form.startsAt !== toLocalInput(a.startsAt)) body.startsAt = startsAt;
    }
    onSave(body);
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
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <ScheduleFields
        form={form}
        onChange={setForm}
        max={a.poolSize ?? undefined}
        locked={running ? { questionCount: true, durationMinutes: true, startsAt: true } : {}}
      />
      <GradingFields form={grading} onChange={setGrading} count={Number(form.questionCount)} disabled={running} />
      <RankingField on={rankingEnabled} onChange={setRankingEnabled} disabled={running} />
      {running && <p className={styles.notice}>Nazorat ketmoqda: faqat nom, tavsif va keyinroq tugash vaqtini o&apos;zgartirish mumkin.</p>}
      <button type="submit" className={styles.button} disabled={busy || !title.trim()}>
        Saqlash
      </button>
      {(problem ?? error) && <p className={styles.error}>{problem ?? error}</p>}
    </form>
  );
}

/** Copies to the clipboard and says so for a moment. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={styles.ghostWide}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {}
      }}
    >
      {done ? 'Nusxalandi' : label}
    </button>
  );
}

/**
 * Who joined and how they did (D135): counts, averages, every participant
 * with a link to their answers, and each question's performance. Refreshes
 * every 30 seconds while the assessment runs.
 */
function Report({ base, id, live }: { base: string; id: string; live: boolean }) {
  const [report, setReport] = useState<AssessmentReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api<AssessmentReport>(`/assessments/${id}/report`);
    if (r.ok) {
      setReport(r.data);
      setError(null);
    } else setError(r.error);
  }, [id]);

  useEffect(() => {
    let active = true;
    const tick = () => {
      if (active) void load();
    };
    tick();
    if (!live) return () => void (active = false);
    const t = setInterval(tick, 30_000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [load, live]);

  async function saveVisibility(body: { resultVisibility?: ResultVisibility; answerVisibility?: AnswerVisibility }) {
    setBusy(true);
    const r = await api(`/assessments/${id}/result-settings`, 'PATCH', body);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await load();
  }

  if (!report) return error ? <p className={styles.error}>{error}</p> : <Loading size={32} />;
  const { counts } = report;
  const ranked = report.assessment.rankingEnabled;
  // Best place first; those without a result stay last, in the order they joined
  const rows = ranked ? [...report.participants].sort((x, y) => (x.position ?? Infinity) - (y.position ?? Infinity) || 0) : report.participants;

  return (
    <>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Natijalar qachon ko&apos;rinadi</h2>
        <div className={styles.form}>
          <Field label="Ball va natija">
            <select
              className={styles.input}
              value={report.assessment.resultVisibility}
              disabled={busy}
              onChange={(e) => saveVisibility({ resultVisibility: e.target.value as ResultVisibility })}
            >
              {Object.entries(RESULT_VISIBILITY_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To'g'ri javoblar">
            <select
              className={styles.input}
              value={report.assessment.answerVisibility}
              disabled={busy || report.assessment.resultVisibility === 'HIDDEN'}
              onChange={(e) => saveVisibility({ answerVisibility: e.target.value as AnswerVisibility })}
            >
              {Object.entries(ANSWER_VISIBILITY_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <span className={styles.hint}>To&apos;g&apos;ri javoblar faqat natija ko&apos;rinsa va nazorat tugagandan keyin ochiladi.</span>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>Qatnashchilar · {counts.participants}</h2>
          <button type="button" className={styles.ghost} onClick={() => void load()}>
            Yangilash
          </button>
        </div>
        <div className={styles.stats}>
          <span>
            Topshirgan <strong>{counts.submitted}</strong>
          </span>
          <span>
            Vaqti tugagan <strong>{counts.expired}</strong>
          </span>
          <span>
            Ishlamoqda <strong>{counts.inProgress}</strong>
          </span>
          <span>
            Boshlamagan <strong>{counts.notStarted}</strong>
          </span>
        </div>
        {report.averagePercent !== null && (
          <div className={styles.stats}>
            {counts.passed !== null && (
              <span>
                O&apos;tgan <strong>{counts.passed}</strong>
              </span>
            )}
            <span>
              O&apos;rtacha <strong>{percent(report.averagePercent)}</strong>
              {report.averageScore !== null && ` (${score(report.averageScore)} ball)`}
            </span>
            <span>
              Eng yuqori <strong>{percent(report.highestPercent ?? 0)}</strong>
            </span>
            <span>
              Eng past <strong>{percent(report.lowestPercent ?? 0)}</strong>
            </span>
          </div>
        )}
        {error && <p className={styles.error}>{error}</p>}
        {report.participants.length === 0 ? (
          <p className={styles.muted}>Hali hech kim qo&apos;shilmagan.</p>
        ) : (
          <div className={own.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  {ranked && <th>O&apos;rin</th>}
                  <th>Qatnashchi</th>
                  <th>Holat</th>
                  <th>Natija</th>
                  <th>Tugatgan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.user.id}>
                    {ranked && <td>{p.position ?? '—'}</td>}
                    <td>
                      {p.status === 'NOT_STARTED' ? (
                        p.user.displayName
                      ) : (
                        <Link href={`${base}/assessments/${id}/results/${p.user.id}`}>{p.user.displayName}</Link>
                      )}
                    </td>
                    <td>{ATTEMPT_STATUS_LABEL[p.status]}</td>
                    <td>{p.result ? [`${score(p.result.score)} / ${score(p.result.maxScore)}`, percent(p.result.scorePercent), verdict(p.result)].filter(Boolean).join(' · ') : '—'}</td>
                    <td>{p.finishedAt ? formatDate(p.finishedAt, true) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {report.questions.some((q) => q.served > 0) && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Savollar kesimida</h2>
          <div className={styles.rows}>
            {report.questions
              .filter((q) => q.served > 0)
              .map((q) => (
                <div key={q.questionId} className={styles.row}>
                  <span className={`${styles.rowTitle} ${styles.grow}`}>
                    {q.poolPosition !== null && <span className={styles.number}>{q.poolPosition}.</span>} {questionLine(q.text)}
                    <span className={`${styles.listMeta} ${own.meta}`}>
                      {[
                        `${q.served} ta qatnashchiga tushgan`,
                        `to'g'ri ${q.correct}`,
                        `noto'g'ri ${q.incorrect}`,
                        `javobsiz ${q.unanswered}`,
                        `to'g'ri foizi ${percent(q.correctPercent)}`,
                      ].join(' · ')}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={styles.ghost}
                    onClick={() => setOpenQuestion(openQuestion === q.questionId ? null : q.questionId)}
                  >
                    {openQuestion === q.questionId ? 'Yopish' : q.correctAreas ? 'Rasm' : 'Variantlar'}
                  </button>
                  {openQuestion === q.questionId && <QuestionText text={q.text} tablesOnly />}
                  {openQuestion === q.questionId && q.image && (
                    <div style={{ flexBasis: '100%' }}>
                      {q.correctAreas ? <MarkedPicture image={q.image} areas={q.correctAreas} points={q.points} /> : <QuestionPicture image={q.image} />}
                    </div>
                  )}
                  {openQuestion === q.questionId && q.options.length > 0 && (
                    <ul className={styles.options} style={{ flexBasis: '100%' }}>
                      {q.options.map((o) => (
                        <li key={o.id} data-correct={o.isCorrect || undefined}>
                          {o.isCorrect ? '✓ ' : ''}
                          {o.prompt && `${o.prompt} ↔ `}
                          {o.text} — {o.picked} ta {isPlacement(q.type) ? "to'g'ri joylagan" : 'tanlagan'}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
          </div>
        </section>
      )}
    </>
  );
}
