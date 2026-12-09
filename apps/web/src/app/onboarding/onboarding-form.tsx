'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import type { Institution, InstitutionKind, Option } from '@/lib/api';
import Combobox from './combobox';
import { Spinner } from '../spinner';
import styles from './onboarding.module.css';

// A programme's course + semester, added by the admin (D63).
type Term = { id: string; course: number; semester: number };
type ProgramOption = Option & { terms: Term[] };

const termLabel = (t: Term) => `${t.course}-kurs ${t.semester}-semestr`;

type Errors = Partial<Record<'university' | 'program' | 'term' | 'terms' | 'name' | 'form', string>>;

/**
 * Who the user is (D121, D128): a university student, a school pupil or a
 * teacher. Pupils pick school → grade; a teacher picks only the university or school.
 */
type Who = InstitutionKind | 'TEACHER';
const KINDS: { kind: Who; title: string; hint: string }[] = [
  { kind: 'UNIVERSITY', title: 'Talabaman', hint: 'Universitet, yo\'nalish, kurs' },
  { kind: 'SCHOOL', title: "Maktab o'quvchisiman", hint: 'Maktab va sinf' },
  { kind: 'TEACHER', title: "O'qituvchiman", hint: 'Faqat universitet yoki maktab' },
];
const PLACE_KINDS: { kind: InstitutionKind; title: string }[] = [
  { kind: 'UNIVERSITY', title: 'Universitet' },
  { kind: 'SCHOOL', title: 'Maktab' },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

export default function OnboardingForm({
  displayName,
  universities,
  redirectTo = '/',
  requireTerms = false,
  teacher = false,
}: {
  displayName: string;
  universities: Institution[];
  redirectTo?: string;
  /** The user is already a teacher (D128): only the university or school is edited. */
  teacher?: boolean;
  /** Registration (D111): the terms of use and platform rules must be accepted before the profile is saved. */
  requireTerms?: boolean;
}) {
  // The choice shows only once an admin has added a school (D121)
  const hasSchools = universities.some((u) => u.kind === 'SCHOOL');
  // Registering as a teacher is offered only on the first profile (D128)
  const kinds = KINDS.filter((k) => (k.kind === 'TEACHER' ? requireTerms : hasSchools));
  const [who, setWho] = useState<Who>(teacher ? 'TEACHER' : 'UNIVERSITY');
  const [placeKind, setPlaceKind] = useState<InstitutionKind>('UNIVERSITY');
  const isTeacher = who === 'TEACHER';
  const kind: InstitutionKind = isTeacher ? placeKind : who;
  const isSchool = kind === 'SCHOOL';
  const institutions = universities
    .filter((u) => u.kind === kind)
    .map((u) => (isSchool ? { id: u.id, name: `${u.name} · ${u.city}` } : { id: u.id, name: u.name }));
  const router = useRouter();
  const [name, setName] = useState(displayName);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [university, setUniversity] = useState<Option | null>(null);
  const [programs, setPrograms] = useState<ProgramOption[] | null>(null);
  const [program, setProgram] = useState<ProgramOption | null>(null);
  const [term, setTerm] = useState<Term | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const termsOk = !requireTerms || accepted;
  const complete = university !== null && (isTeacher || (program !== null && term !== null)) && termsOk;

  function reset() {
    setUniversity(null);
    setPrograms(null);
    setProgram(null);
    setTerm(null);
    setErrors((e) => ({ ...e, university: undefined, program: undefined, term: undefined, form: undefined }));
  }

  function chooseWho(next: Who) {
    if (next === who) return;
    setWho(next);
    reset();
  }

  function choosePlaceKind(next: InstitutionKind) {
    if (next === placeKind) return;
    setPlaceKind(next);
    reset();
  }

  async function chooseUniversity(option: Option) {
    if (option.id === university?.id) return;
    setUniversity(option);
    setProgram(null);
    setTerm(null);
    setPrograms(null);
    setErrors((e) => ({ ...e, university: undefined, form: undefined }));
    if (isTeacher) return;
    const res = await fetch(`/api/universities/${option.id}/programs`);
    if (res.ok) setPrograms((await res.json()) as ProgramOption[]);
    else setErrors((e) => ({ ...e, form: "Yo'nalishlarni yuklab bo'lmadi. Qayta urinib ko'ring." }));
  }

  async function saveName() {
    const next = nameDraft?.trim() ?? '';
    if (!next || next === name) {
      setNameDraft(null);
      return;
    }
    const res = await fetch('/api/me', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: next }),
    });
    if (res.ok) {
      setName(next);
      setNameDraft(null);
      setErrors((e) => ({ ...e, name: undefined }));
    } else {
      // 400: a reserved word such as "admin" or "Asosan" (D115)
      const message = res.status === 400 ? "Bu ismni tanlab bo'lmaydi" : "Ismni saqlab bo'lmadi";
      setErrors((e) => ({ ...e, name: message }));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!complete) {
      setErrors((e) => ({
        ...e,
        university: university ? undefined : isSchool ? 'Maktabni tanlang' : 'Universitetni tanlang',
        program: university && !program ? (isSchool ? 'Sinfni tanlang' : "Yo'nalishni tanlang") : undefined,
        term: program && !term ? 'Kurs va semestrni tanlang' : undefined,
        terms: termsOk ? undefined : 'Davom etish uchun shartlarga rozilik bildiring',
      }));
      return;
    }
    setSaving(true);
    setErrors({});
    const res = await fetch('/api/me/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        universityId: university.id,
        ...(isTeacher ? {} : { programTermId: term!.id }),
        ...(isTeacher && !teacher ? { asTeacher: true } : {}),
        ...(requireTerms ? { acceptTerms: true } : {}),
      }),
    });
    if (res.ok) {
      router.replace(redirectTo);
      router.refresh();
      return;
    }
    setSaving(false);
    setErrors({ form: "Saqlab bo'lmadi. Qayta urinib ko'ring." });
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <div className={styles.content}>
        <div className={styles.header}>
          <h1 className={styles.title}>Profilingizni to&apos;ldiring</h1>
          <p className={styles.subtitle}>Buni keyinroq profilingizda o&apos;zgartirishingiz mumkin.</p>
        </div>

        <fieldset className={styles.fieldset} disabled={saving}>
          <div className={styles.profile}>
            <div className={styles.avatar} aria-hidden="true">
              {initials(name)}
            </div>
            {nameDraft === null ? (
              <div className={styles.nameRow}>
                <span className={styles.name}>{name}</span>
                <button
                  type="button"
                  className={styles.edit}
                  aria-label="Ismni o'zgartirish"
                  onClick={() => setNameDraft(name)}
                >
                  <Image src="/icons/pencil.svg" alt="" width={16} height={16} unoptimized />
                </button>
              </div>
            ) : (
              <input
                className={styles.nameInput}
                aria-label="Ism"
                value={nameDraft}
                maxLength={100}
                autoFocus
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setNameDraft(null);
                  }
                }}
              />
            )}
          </div>
          {errors.name && <p className={styles.fieldError}>{errors.name}</p>}

          <div className={styles.fields}>
            {!teacher && kinds.length > 1 && (
              <div className={styles.field} role="radiogroup" aria-labelledby="kind-label">
                <span id="kind-label" className={styles.label}>
                  Kimsiz?
                </span>
                <div className={styles.kinds}>
                  {kinds.map((k) => (
                    <button
                      key={k.kind}
                      type="button"
                      role="radio"
                      aria-checked={who === k.kind}
                      className={styles.kind}
                      onClick={() => chooseWho(k.kind)}
                    >
                      <span className={styles.kindTitle}>{k.title}</span>
                      <span className={styles.kindHint}>{k.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {isTeacher && hasSchools && (
              <div className={styles.field} role="radiogroup" aria-labelledby="place-label">
                <span id="place-label" className={styles.label}>
                  Qayerda dars berasiz?
                </span>
                <div className={styles.grades}>
                  {PLACE_KINDS.map((k) => (
                    <button
                      key={k.kind}
                      type="button"
                      role="radio"
                      aria-checked={placeKind === k.kind}
                      className={styles.year}
                      onClick={() => choosePlaceKind(k.kind)}
                    >
                      {k.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <Combobox
              key={kind}
              label={isSchool ? 'Maktab' : 'Universitet'}
              placeholder={isSchool ? 'Maktab nomini yoki shaharni qidiring' : 'Universitet nomini qidiring'}
              options={institutions}
              value={university}
              onChange={chooseUniversity}
              error={errors.university}
            />
            {isTeacher ? null : isSchool ? (
              <div className={styles.field} role="radiogroup" aria-labelledby="grade-label">
                <span id="grade-label" className={styles.label}>
                  Sinf
                </span>
                {programs === null || programs.length === 0 ? (
                  <p className={styles.placeholder}>
                    {university === null
                      ? 'Avval maktabni tanlang'
                      : programs === null
                        ? 'Yuklanmoqda…'
                        : "Bu maktabga hali sinf qo'shilmagan"}
                  </p>
                ) : (
                  <div className={styles.grades}>
                    {programs.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        role="radio"
                        aria-checked={program?.id === g.id}
                        disabled={g.terms.length === 0}
                        className={styles.year}
                        data-error={errors.program ? 'true' : undefined}
                        onClick={() => {
                          // A grade has one hidden term (D119): choosing the grade chooses it
                          setProgram(g);
                          setTerm(g.terms[0] ?? null);
                          setErrors((e) => ({ ...e, program: undefined, term: undefined }));
                        }}
                      >
                        {g.name}
                      </button>
                    ))}
                  </div>
                )}
                {errors.program && <p className={styles.fieldError}>{errors.program}</p>}
              </div>
            ) : (
              <>
            <Combobox
              label="Yo'nalish"
              placeholder={university ? "Yo'nalish nomini qidiring" : 'Avval universitetni tanlang'}
              options={(programs ?? []).map((p) => ({ ...p, soon: p.terms.length === 0 }))}
              value={program}
              disabled={!university || programs === null}
              onChange={(option) => {
                if (option.id !== program?.id) setTerm(null);
                setProgram(programs?.find((p) => p.id === option.id) ?? null);
                setErrors((e) => ({ ...e, program: undefined }));
              }}
              error={errors.program}
            />
            <div className={styles.field} role="radiogroup" aria-labelledby="term-label">
              <span id="term-label" className={styles.label}>
                Kurs va semestr
              </span>
              {program === null || program.terms.length === 0 ? (
                <p className={styles.placeholder}>
                  {program === null ? "Avval yo'nalishni tanlang" : "Bu yo'nalishga hali kurs qo'shilmagan"}
                </p>
              ) : (
                <div className={styles.terms}>
                  {program.terms.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={term?.id === t.id}
                      className={styles.year}
                      data-error={errors.term ? 'true' : undefined}
                      onClick={() => {
                        setTerm(t);
                        setErrors((e) => ({ ...e, term: undefined }));
                      }}
                    >
                      {termLabel(t)}
                    </button>
                  ))}
                </div>
              )}
              {errors.term && <p className={styles.fieldError}>{errors.term}</p>}
            </div>
              </>
            )}
          </div>

          {requireTerms && (
            <div className={styles.field}>
              <label className={styles.consent} data-error={errors.terms ? 'true' : undefined}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={accepted}
                  aria-invalid={errors.terms ? true : undefined}
                  aria-describedby={errors.terms ? 'terms-error' : undefined}
                  onChange={(e) => {
                    setAccepted(e.target.checked);
                    setErrors((er) => ({ ...er, terms: undefined }));
                  }}
                />
                <span>
                  {/* New tab: the form keeps what the student has picked. */}
                  <Link href="/shartlar" target="_blank" className={styles.consentLink}>
                    Foydalanish shartlari
                  </Link>{' '}
                  va{' '}
                  <Link href="/qoidalar" target="_blank" className={styles.consentLink}>
                    Platforma qoidalari
                  </Link>{' '}
                  bilan tanishdim va ularga roziman
                </span>
              </label>
              {errors.terms && (
                <p id="terms-error" className={styles.fieldError}>
                  {errors.terms}
                </p>
              )}
            </div>
          )}
        </fieldset>

        {errors.form && (
          <p className={styles.formError} role="alert">
            {errors.form}
          </p>
        )}
      </div>

      <div className={styles.footer}>
        <button
          type="submit"
          className={styles.submit}
          data-inactive={!complete && !saving ? 'true' : undefined}
          aria-busy={saving}
        >
          {saving ? (
            <>
              <Spinner size={20} light />
              Saqlanmoqda…
            </>
          ) : (
            'Davom etish'
          )}
        </button>
      </div>
    </form>
  );
}
