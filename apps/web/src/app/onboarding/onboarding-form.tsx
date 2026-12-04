'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import type { Option } from '@/lib/api';
import Combobox from './combobox';
import styles from './onboarding.module.css';

const COURSE_YEARS = [1, 2, 3, 4, 5, 6, 7];

type Errors = Partial<Record<'university' | 'program' | 'courseYear' | 'name' | 'form', string>>;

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
}: {
  displayName: string;
  universities: Option[];
}) {
  const router = useRouter();
  const [name, setName] = useState(displayName);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [university, setUniversity] = useState<Option | null>(null);
  const [programs, setPrograms] = useState<Option[] | null>(null);
  const [program, setProgram] = useState<Option | null>(null);
  const [courseYear, setCourseYear] = useState<number | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const complete = university !== null && program !== null && courseYear !== null;

  async function chooseUniversity(option: Option) {
    if (option.id === university?.id) return;
    setUniversity(option);
    setProgram(null);
    setPrograms(null);
    setErrors((e) => ({ ...e, university: undefined, form: undefined }));
    const res = await fetch(`/api/universities/${option.id}/programs`);
    if (res.ok) setPrograms((await res.json()) as Option[]);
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
      setErrors((e) => ({ ...e, name: "Ismni saqlab bo'lmadi" }));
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
        courseYear: courseYear ? undefined : 'Kursni tanlang',
      }));
      return;
    }
    setSaving(true);
    setErrors({});
    const res = await fetch('/api/me/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ universityId: university.id, programId: program.id, courseYear }),
    });
    if (res.ok) {
      router.replace('/');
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
              options={programs ?? []}
              value={program}
              disabled={!university || programs === null}
              onChange={(option) => {
                setProgram(option);
                setErrors((e) => ({ ...e, program: undefined }));
              }}
              error={errors.program}
            />

            <div className={styles.field} role="radiogroup" aria-labelledby="course-label">
              <span id="course-label" className={styles.label}>
                Kurs
              </span>
              <div className={styles.years}>
                {COURSE_YEARS.map((year) => (
                  <button
                    key={year}
                    type="button"
                    role="radio"
                    aria-checked={courseYear === year}
                    className={styles.year}
                    data-error={errors.courseYear ? 'true' : undefined}
                    onClick={() => {
                      setCourseYear(year);
                      setErrors((e) => ({ ...e, courseYear: undefined }));
                    }}
                  >
                    {year}
                  </button>
                ))}
              </div>
              {errors.courseYear && <p className={styles.fieldError}>{errors.courseYear}</p>}
            </div>
          </div>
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
              <Image
                className={styles.spinner}
                src="/icons/spinner-dark.svg"
                alt=""
                width={16}
                height={16}
                unoptimized
              />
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
