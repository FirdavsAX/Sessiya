"use client";

import { use, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  adminApi,
  subjectsHref,
  termLabel,
  type Program,
  type Term,
  type University,
} from "@/lib/admin";
import {
  Field,
  StatusToggle,
  Switch,
  UniversityForm,
} from "../universities-admin";
import { PageHeader } from "../../ui";
import { CreateSubject } from "../../subjects/subjects-admin";
import { Sheet } from "../../sheet";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

const COURSES = [1, 2, 3, 4, 5, 6, 7];
const SEMESTERS = [1, 2];
const byTerm = (a: Term, b: Term) =>
  a.course - b.course || a.semester - b.semester;

/** Programmes of one university and their "N-kurs M-semestr" items (D63), added one by one. */
export default function ProgramsAdmin({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [university, setUniversity] = useState<University | null>(null);
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      adminApi<University[]>("/universities"),
      adminApi<Program[]>(`/universities/${id}/programs`),
    ]).then(([unis, progs]) => {
      if (!active) return;
      if (!unis.ok || !progs.ok)
        return setLoadError(
          !unis.ok ? unis.error : (progs as { error: string }).error,
        );
      setUniversity(unis.data.find((u) => u.id === id) ?? null);
      setPrograms(progs.data);
    });
    return () => {
      active = false;
    };
  }, [id]);

  const replace = (p: Program) =>
    setPrograms((l) => l && l.map((x) => (x.id === p.id ? p : x)));

  const [editing, setEditing] = useState(false);
  const [addingProgram, setAddingProgram] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // School (D114): programmes are grades, each with one hidden term; subjects are free
  const school = university?.kind === "SCHOOL";

  async function saveUniversity(patch: Partial<University>) {
    const r = await adminApi<University>(`/universities/${id}`, "PATCH", patch);
    if (r.ok) setUniversity(r.data);
    return r;
  }

  return (
    <>
      <PageHeader
        back={{ href: "/admin/universities", label: "Universitetlar va maktablar" }}
        title={university?.name ?? "Universitet"}
        subtitle={university?.city}
        action={
          university && (
            <button
              type="button"
              className={styles.ghost}
              onClick={() => setEditing(true)}
            >
              Tahrirlash
            </button>
          )
        }
      />

      {loadError && <p className={styles.error}>{loadError}</p>}
      {programs === null && !loadError && (
        <Loading size={32} />
      )}

      {university && (
        <div className={styles.facts}>
          <div className={styles.fact}>
            <span>Turi</span>
            <span>{school ? "Maktab · fanlar bepul" : "Universitet"}</span>
          </div>
          <div className={styles.fact}>
            <span>Slug</span>
            <code>{university.slug}</code>
          </div>
          <div className={styles.fact}>
            <span>Shahar</span>
            <span>{university.city}</span>
          </div>
          <div className={styles.fact}>
            <span>{school ? "O'quvchilarga" : "Talabalarga"} ko&apos;rinadi</span>
            <Switch
              on={university.isActive}
              label="Ko'rinadi"
              onToggle={async () => {
                const r = await saveUniversity({ isActive: !university.isActive });
                setError(r.ok ? null : r.error);
              }}
            />
          </div>
          {error && <p className={styles.error}>{error}</p>}
        </div>
      )}

      {programs && (
        <>
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>{school ? "Sinflar" : "Yo'nalishlar"}</h2>
            <button
              type="button"
              className={styles.ghost}
              onClick={() => setAddingProgram(true)}
            >
              {school ? "+ Sinf" : "+ Yo'nalish"}
            </button>
          </div>
          {programs.length === 0 && (
            <p className={styles.muted}>{school ? "Hali sinf yo'q." : "Hali yo'nalish yo'q."}</p>
          )}
          {programs.map((p) => (
            <ProgramCard
              key={p.id}
              universityId={id}
              school={school}
              program={p}
              onChange={replace}
            />
          ))}
        </>
      )}

      {university && (
        <Sheet
          open={editing}
          title={school ? "Maktabni tahrirlash" : "Universitetni tahrirlash"}
          onClose={() => setEditing(false)}
        >
          <UniversityForm
            initial={{
              name: university.name,
              city: university.city,
              slug: university.slug,
            }}
            submitLabel="Saqlash"
            onSubmit={saveUniversity}
            onDone={() => setEditing(false)}
          />
        </Sheet>
      )}
      <Sheet
        open={addingProgram}
        title={school ? "Yangi sinf" : "Yangi yo'nalish"}
        onClose={() => setAddingProgram(false)}
      >
        <CreateProgram
          universityId={id}
          school={school}
          onCreated={(p) => {
            setPrograms((l) =>
              [...(l ?? []), p].sort((a, b) => a.name.localeCompare(b.name)),
            );
            setAddingProgram(false);
          }}
        />
      </Sheet>
    </>
  );
}

function CreateProgram({
  universityId,
  school,
  onCreated,
}: {
  universityId: string;
  school: boolean;
  onCreated: (p: Program) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await adminApi<Program>(
      `/universities/${universityId}/programs`,
      "POST",
      { name },
    );
    if (!r.ok) return setError(r.error);
    onCreated(r.data);
    setName("");
    setError(null);
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <div className={styles.sheetForm}>
        <Field label="Nomi">
          <input
            className={styles.input}
            value={name}
            maxLength={200}
            placeholder={school ? "Masalan: 8-sinf" : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {school && (
          <p className={styles.muted}>Sinf yaratilishi bilan unga fan qo&apos;shish mumkin.</p>
        )}
        <button type="submit" className={styles.button} disabled={!name.trim()}>
          Qo&apos;shish
        </button>
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

function ProgramCard({
  universityId,
  school,
  program: p,
  onChange,
}: {
  universityId: string;
  school: boolean;
  program: Program;
  onChange: (p: Program) => void;
}) {
  const [rename, setRename] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(patch: Partial<Pick<Program, "name" | "isActive">>) {
    const r = await adminApi<Program>(`/programs/${p.id}`, "PATCH", patch);
    if (!r.ok) return setError(r.error);
    onChange(r.data);
    setRename(null);
    setError(null);
  }

  const setTerm = (t: Term) =>
    onChange({
      ...p,
      terms: [...p.terms.filter((x) => x.id !== t.id), t].sort(byTerm),
    });

  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        {rename === null ? (
          <h2 className={styles.cardTitle}>{p.name}</h2>
        ) : (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void save({ name: rename });
            }}
          >
            <input
              className={styles.input}
              aria-label={school ? "Sinf nomi" : "Yo'nalish nomi"}
              value={rename}
              onChange={(e) => setRename(e.target.value)}
            />
            <button type="submit" className={styles.button}>
              Saqlash
            </button>
            <button
              type="button"
              className={styles.ghost}
              onClick={() => setRename(null)}
            >
              Bekor qilish
            </button>
          </form>
        )}
        <div className={styles.actions}>
          {rename === null && (
            <button
              type="button"
              className={styles.ghost}
              onClick={() => setRename(p.name)}
            >
              Tahrirlash
            </button>
          )}
          <StatusToggle
            active={p.isActive}
            onToggle={() => save({ isActive: !p.isActive })}
          />
        </div>
      </div>
      {error && <p className={styles.error}>{error}</p>}

      {p.terms.length === 0 && !school ? (
        <p className={styles.muted}>
          Kurs va semestr qo&apos;shilmagan: talabalarga &quot;Tez kunda&quot;
          bo&apos;lib ko&apos;rinadi.
        </p>
      ) : (
        <div className={styles.rows}>
          {p.terms.map((t) => (
            <TermRow
              key={t.id}
              term={t}
              school={school}
              gradeName={p.name}
              subjects={subjectsHref({
                university: universityId,
                program: p.id,
                term: t.id,
              })}
              onChange={setTerm}
            />
          ))}
        </div>
      )}
      {!school && <AddTerm programId={p.id} taken={p.terms} onCreated={setTerm} />}
    </section>
  );
}

function TermRow({
  term: t,
  school,
  gradeName,
  subjects,
  onChange,
}: {
  term: Term;
  /** School grade (D111): the term is hidden, so no label, edit or switch of its own */
  school: boolean;
  gradeName: string;
  subjects: string;
  onChange: (t: Term) => void;
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<{ course: number; semester: number } | null>(
    null,
  );
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(patch: Partial<Omit<Term, "id">>) {
    const r = await adminApi<Term>(`/terms/${t.id}`, "PATCH", patch);
    if (!r.ok)
      return setError(
        r.status === 409 ? "Bu kurs va semestr allaqachon bor" : r.error,
      );
    onChange(r.data);
    setEdit(null);
    setError(null);
  }

  if (edit) {
    return (
      <form
        className={styles.row}
        onSubmit={(e) => {
          e.preventDefault();
          void save(edit);
        }}
      >
        <TermSelects value={edit} onChange={setEdit} />
        <button type="submit" className={styles.ghost}>
          Saqlash
        </button>
        <button
          type="button"
          className={styles.ghost}
          onClick={() => {
            setEdit(null);
            setError(null);
          }}
        >
          Bekor
        </button>
        {error && <span className={styles.error}>{error}</span>}
      </form>
    );
  }

  return (
    <div className={styles.row} data-inactive={!t.isActive || undefined}>
      <span className={styles.rowTitle}>{school ? "Fanlar · bepul" : termLabel(t)}</span>
      <Link href={subjects} className={styles.subjectsLink}>
        Fanlar ({t.subjectCount})
      </Link>
      <div className={styles.rowActions}>
        <button
          type="button"
          className={styles.addSmall}
          onClick={() => setAdding(true)}
        >
          + Fan qo&apos;shish
        </button>
        {!school && (
          <>
            <button
              type="button"
              className={styles.ghost}
              aria-label={`${termLabel(t)}ni tahrirlash`}
              onClick={() => setEdit({ course: t.course, semester: t.semester })}
            >
              ✎
            </button>
            <StatusToggle
              active={t.isActive}
              onToggle={() => save({ isActive: !t.isActive })}
            />
          </>
        )}
      </div>
      {error && <span className={styles.error}>{error}</span>}
      <Sheet
        open={adding}
        title={`Yangi fan · ${school ? gradeName : termLabel(t)}`}
        onClose={() => setAdding(false)}
      >
        <CreateSubject
          termId={t.id}
          inSheet
          free={school}
          onCreated={(created) => {
            onChange({ ...t, subjectCount: t.subjectCount + 1 });
            setAdding(false);
            router.push(`/admin/subjects/${created.id}`);
          }}
        />
      </Sheet>
    </div>
  );
}

function TermSelects({
  value,
  onChange,
}: {
  value: { course: number; semester: number };
  onChange: (v: { course: number; semester: number }) => void;
}) {
  return (
    <>
      <select
        className={styles.input}
        aria-label="Kurs"
        value={value.course}
        onChange={(e) => onChange({ ...value, course: Number(e.target.value) })}
      >
        {COURSES.map((c) => (
          <option key={c} value={c}>
            {c}-kurs
          </option>
        ))}
      </select>
      <select
        className={styles.input}
        aria-label="Semestr"
        value={value.semester}
        onChange={(e) =>
          onChange({ ...value, semester: Number(e.target.value) })
        }
      >
        {SEMESTERS.map((x) => (
          <option key={x} value={x}>
            {x}-semestr
          </option>
        ))}
      </select>
    </>
  );
}

/** One button; the sheet offers only the course+semester pairs not added yet. */
function AddTerm({
  programId,
  taken,
  onCreated,
}: {
  programId: string;
  taken: Term[];
  onCreated: (t: Term) => void;
}) {
  const free = COURSES.flatMap((course) =>
    SEMESTERS.map((semester) => ({ course, semester })),
  ).filter(
    (v) => !taken.some((t) => t.course === v.course && t.semester === v.semester),
  );
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function start() {
    const first = free[0];
    setValue(first ? `${first.course}-${first.semester}` : "");
    setError(null);
    setOpen(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const [course, semester] = value.split("-").map(Number);
    const r = await adminApi<Term>(`/programs/${programId}/terms`, "POST", {
      course,
      semester,
    });
    if (!r.ok) return setError(r.error);
    onCreated(r.data);
    setOpen(false);
  }

  if (free.length === 0) return null;
  return (
    <>
      <button type="button" className={styles.addLink} onClick={start}>
        + Kurs va semestr qo&apos;shish
      </button>
      <Sheet
        open={open}
        title="Kurs va semestr qo'shish"
        onClose={() => setOpen(false)}
      >
        <form className={styles.sheetForm} onSubmit={submit}>
          <Field label="Kurs va semestr">
            <select
              className={styles.input}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            >
              {free.map((v) => (
                <option key={`${v.course}-${v.semester}`} value={`${v.course}-${v.semester}`}>
                  {v.course}-kurs {v.semester}-semestr
                </option>
              ))}
            </select>
          </Field>
          <button type="submit" className={styles.button}>
            Qo&apos;shish
          </button>
          {error && <p className={styles.error}>{error}</p>}
        </form>
      </Sheet>
    </>
  );
}
