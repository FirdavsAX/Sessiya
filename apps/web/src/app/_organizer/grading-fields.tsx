'use client';

import { Field } from '../admin/universities/universities-admin';
import { score, type Grading, type GradeLevel } from '@/lib/organizer';
import { Select } from '../admin/select';
import styles from '../admin/admin.module.css';
import own from './organizer.module.css';

/**
 * The grading rule as typed (D138). Points and their share are two views of
 * one value: `totalFrom` and `passFrom` say which one was typed last, the
 * other follows, also when the question count changes.
 */
export type GradingForm = {
  totalFrom: 'total' | 'question';
  total: string;
  question: string;
  passFrom: 'points' | 'percent';
  passPoints: string;
  passPercent: string;
  /** Null: no grades */
  levels: { label: string; minPercent: string }[] | null;
};

const DEFAULT_LEVELS = [
  { label: '5', minPercent: '90' },
  { label: '4', minPercent: '80' },
  { label: '3', minPercent: '70' },
  { label: '2', minPercent: '0' },
];

export const newGradingForm = (): GradingForm => ({
  totalFrom: 'total',
  total: '100',
  question: '',
  passFrom: 'percent',
  passPoints: '',
  passPercent: '70',
  levels: null,
});

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Same rounding as the backend's `pointsAt`. */
const pointsAt = (total: number, percent: number) => Math.round(total * percent) / 100;
const num = (s: string): number | null => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));

export function gradingFormOf(g: Grading): GradingForm {
  const percent = g.passPoints === null ? null : Math.round((g.passPoints / g.totalPoints) * 100);
  const wholePercent = percent !== null && pointsAt(g.totalPoints, percent) === g.passPoints;
  return {
    totalFrom: 'total',
    total: String(g.totalPoints),
    question: '',
    passFrom: g.passPoints === null || wholePercent ? 'percent' : 'points',
    passPoints: g.passPoints === null ? '' : String(g.passPoints),
    passPercent: percent === null ? '' : String(percent),
    levels: g.gradeScale?.map((l) => ({ label: l.label, minPercent: String(l.minPercent) })) ?? null,
  };
}

/** What the typed rule means for `count` questions; null where a field is empty or not a number. */
function read(f: GradingForm, count: number) {
  const typedQuestion = num(f.question);
  const total = f.totalFrom === 'total' ? num(f.total) : typedQuestion !== null && count > 0 ? round2(typedQuestion * count) : null;
  const question = f.totalFrom === 'question' ? typedQuestion : total !== null && count > 0 ? round2(total / count) : null;
  const typedPercent = num(f.passPercent);
  const typedPoints = num(f.passPoints);
  const byPercent = f.passFrom === 'percent' || f.levels !== null;
  const passPoints = byPercent ? (typedPercent !== null && total !== null ? pointsAt(total, typedPercent) : null) : typedPoints;
  const passPercent = byPercent ? typedPercent : typedPoints !== null && total ? round2((typedPoints / total) * 100) : null;
  return { total, question, passPoints, passPercent };
}

/** The rule for the API, or what is wrong with it. */
export function gradingBody(f: GradingForm, count: number): { ok: true; body: Grading } | { ok: false; error: string } {
  const { total, passPoints } = read(f, count);
  if (total === null || total <= 0 || total > 1000) return { ok: false, error: "Jami ball 0 dan katta va ko'pi bilan 1000 bo'lishi kerak" };
  if (passPoints !== null && (passPoints <= 0 || passPoints > total))
    return { ok: false, error: "O'tish bali 0 dan katta va jami balldan oshmasligi kerak" };
  let gradeScale: GradeLevel[] | null = null;
  if (f.levels) {
    gradeScale = f.levels.map((l) => ({ label: l.label.trim(), minPercent: num(l.minPercent) ?? -1 }));
    if (gradeScale.some((l) => !l.label)) return { ok: false, error: 'Har bir bahoning nomini yozing' };
    if (gradeScale.some((l) => !Number.isInteger(l.minPercent) || l.minPercent < 0 || l.minPercent > 100))
      return { ok: false, error: "Baho foizi 0 dan 100 gacha butun son bo'lishi kerak" };
    if (new Set(gradeScale.map((l) => l.label)).size < gradeScale.length || new Set(gradeScale.map((l) => l.minPercent)).size < gradeScale.length)
      return { ok: false, error: 'Ikkita bahoning nomi yoki foizi bir xil' };
    if (!gradeScale.some((l) => l.minPercent === 0)) return { ok: false, error: "Eng past baho 0% dan boshlanishi kerak" };
    gradeScale.sort((a, b) => b.minPercent - a.minPercent);
  }
  return { ok: true, body: { totalPoints: total, passPoints, gradeScale } };
}

/** Whether participants are ranked among themselves (D139); like the grading rule, set until the start. */
export function RankingField({ on, onChange, disabled = false }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <div>
      <label className={own.check}>
        <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> Qatnashchilar reytingi
      </label>
      <span className={styles.hint}>Nazorat tugagach qatnashchilar faqat shu nazorat bo&apos;yicha o&apos;rinlarni ko&apos;radi.</span>
    </div>
  );
}

/** Points, pass mark and grades of an assessment; the creator's and any admin's to set until it starts (D138). */
export function GradingFields({
  form,
  onChange,
  count,
  disabled = false,
}: {
  form: GradingForm;
  onChange: (f: GradingForm) => void;
  count: number;
  disabled?: boolean;
}) {
  const now = read(form, count);
  const show = (n: number | null) => (n === null ? '' : String(n));
  const { levels } = form;

  function setLevel(i: number, change: Partial<{ label: string; minPercent: string }>) {
    const next = levels!.map((l, k) => (k === i ? { ...l, ...change } : l));
    // The pass mark moves with the grade it starts at
    const follows = change.minPercent !== undefined && levels![i]!.minPercent === form.passPercent && form.passPercent !== '';
    onChange({ ...form, levels: next, ...(follows && { passPercent: change.minPercent }) });
  }

  function toggleLevels(on: boolean) {
    if (!on) return onChange({ ...form, levels: null });
    onChange({ ...form, levels: DEFAULT_LEVELS, passFrom: 'percent', passPercent: '70' });
  }

  return (
    <fieldset className={own.grading} disabled={disabled}>
      <legend className={styles.cardTitle}>Baholash</legend>
      <div className={styles.form}>
        <Field label="Jami ball" small>
          <input
            className={styles.input}
            type="number"
            step="any"
            min={0}
            value={form.totalFrom === 'total' ? form.total : show(now.total)}
            onChange={(e) => onChange({ ...form, totalFrom: 'total', total: e.target.value })}
          />
        </Field>
        <Field label="Har savolga ball" small>
          <input
            className={styles.input}
            type="number"
            step="any"
            min={0}
            value={form.totalFrom === 'question' ? form.question : show(now.question)}
            onChange={(e) => onChange({ ...form, totalFrom: 'question', question: e.target.value })}
          />
        </Field>
      </div>
      {!levels && (
        <div className={styles.form}>
          <Field label="O'tish bali" small>
            <input
              className={styles.input}
              type="number"
              step="any"
              min={0}
              value={form.passFrom === 'points' ? form.passPoints : show(now.passPoints)}
              onChange={(e) => onChange({ ...form, passFrom: 'points', passPoints: e.target.value })}
            />
          </Field>
          <Field label="O'tish foizi" small>
            <input
              className={styles.input}
              type="number"
              step="any"
              min={0}
              value={form.passFrom === 'percent' ? form.passPercent : show(now.passPercent)}
              onChange={(e) => onChange({ ...form, passFrom: 'percent', passPercent: e.target.value })}
            />
          </Field>
        </div>
      )}
      <label className={own.check}>
        <input type="checkbox" checked={levels !== null} onChange={(e) => toggleLevels(e.target.checked)} /> Foizga qarab baho qo&apos;yish
      </label>
      {levels && (
        <>
          {levels.map((l, i) => {
            const from = num(l.minPercent);
            return (
              <div key={i} className={own.level}>
                <input
                  className={styles.input}
                  aria-label={`${i + 1}-baho nomi`}
                  maxLength={20}
                  value={l.label}
                  onChange={(e) => setLevel(i, { label: e.target.value })}
                />
                <input
                  className={styles.input}
                  aria-label={`${i + 1}-baho, foizdan`}
                  type="number"
                  min={0}
                  max={100}
                  value={l.minPercent}
                  onChange={(e) => setLevel(i, { minPercent: e.target.value })}
                />
                <span className={styles.hint}>
                  % dan{from !== null && now.total !== null && ` · ${score(pointsAt(now.total, from))} ball`}
                </span>
                {levels.length > 2 && (
                  <button
                    type="button"
                    className={own.inlineLink}
                    aria-label={`${l.label || i + 1} bahosini olib tashlash`}
                    onClick={() =>
                      onChange({
                        ...form,
                        levels: levels.filter((_, k) => k !== i),
                        ...(l.minPercent === form.passPercent && { passPercent: '' }),
                      })
                    }
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
          {levels.length < 10 && (
            <button type="button" className={own.inlineLink} onClick={() => onChange({ ...form, levels: [...levels, { label: '', minPercent: '' }] })}>
              + Baho qo&apos;shish
            </button>
          )}
          <Field label="Qaysi bahodan o'tgan hisoblanadi">
            <Select
              value={form.passPercent}
              onChange={(v) => onChange({ ...form, passFrom: 'percent', passPercent: v })}
              disabled={disabled}
              options={[
                { value: '', label: "O'tdi / o'tmadi ko'rsatilmaydi" },
                ...levels
                  .filter((l) => Number(l.minPercent) > 0)
                  .map((l) => ({ value: l.minPercent, label: `${l.label || '—'} (${l.minPercent}% dan)` })),
              ]}
            />
          </Field>
        </>
      )}
      <span className={styles.hint}>
        Jami ball savollarga teng bo&apos;linadi. O&apos;tish bali bo&apos;sh qolsa, «o&apos;tdi / o&apos;tmadi» ko&apos;rsatilmaydi. Nazorat
        boshlangach baholash qoidasi o&apos;zgarmaydi.
      </span>
    </fieldset>
  );
}
