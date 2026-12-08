'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import type { Option } from '@/lib/api';
import Combobox from './combobox';
import { Spinner } from '../spinner';
import styles from './onboarding.module.css';

// A programme's course + semester, added by the admin (D63).
type Term = { id: string; course: number; semester: number };
type ProgramOption = Option & { terms: Term[] };

const termLabel = (t: Term) => `${t.course}-kurs ${t.semester}-semestr`;

type Errors = Partial<Record<'university' | 'program' | 'term' | 'terms' | 'name' | 'form', string>>;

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
}: {
  displayName: string;
  universities: Option[];
  redirectTo?: string;
  /** Registration (D111): the terms of use and platform rules must be accepted before the profile is saved. */
  requireTerms?: boolean;
}) {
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
  const complete = university !== null && program !== null && term !== null && termsOk;

  async function chooseUniversity(option: Option) {
    if (option.id === university?.id) return;
    setUniversity(option);
    setProgram(null);
    setTerm(null);
    setPrograms(null);
    setErrors((e) => ({ ...e, university: undefined, form: undefined }));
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
      // 400: a reserved word such as "admin" or "Sessiya" (D115)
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
        university: university ? undefined : 'Universitetni tanlang',
        program: university && !program ? "Yo'nalishni tanlang" : undefined,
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
        programTermId: term.id,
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
            <Combobox
              label="Universitet"
              placeholder="Universitet nomini qidiring"
              options={universities}
              value={university}
              onChange={chooseUniversity}
              error={errors.university}
            />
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
