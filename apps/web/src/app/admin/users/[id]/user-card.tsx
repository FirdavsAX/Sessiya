"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  adminApi,
  formatDate,
  formatPrice,
  ROLE_LABEL,
  termLabel,
  type AdminActionType,
  type CardAccess,
  type CardPurchase,
  type JournalRow,
  type SubjectOption,
  type UserCard,
} from "@/lib/admin";
import TeacherSubjects from "../../savolchi/teacher-subjects";
import DesktopAccessBlock from "./desktop-access";
import { Field } from "../../universities/universities-admin";
import { Sheet } from "../../sheet";
import { initials, Pill } from "../../ui";
import styles from "../../admin.module.css";
import { Loading } from "../../../spinner";

const ACTION_LABEL: Record<AdminActionType, string> = {
  GRANT_ACCESS: "Kirish berildi",
  REVOKE_ACCESS: "Kirish yopildi",
  REFUND: "Qaytarish",
  CREATE_CODES: "Kodlar yaratildi",
  REVOKE_CODES: "Kodlar bekor qilindi",
  EXTEND_CODE: "Kod muddati o'zgardi",
  ASSIGN_CODES: "Kodlar agentga berildi",
  UNASSIGN_CODES: "Kodlar agentdan qaytarildi",
  CANCEL_SALE: "Sotuv bekor qilindi",
  RECORD_HANDOVER: "Agentdan pul qabul qilindi",
  REVERSE_HANDOVER: "Pul qabul qilish bekor qilindi",
  ASSIGN_AGENT_SUBJECT: "Agentga savol fani berildi",
  UNASSIGN_AGENT_SUBJECT: "Agentdan savol fani olindi",
  ASSIGN_TEACHER_SUBJECT: "O'qituvchiga fan berildi",
  UNASSIGN_TEACHER_SUBJECT: "O'qituvchidan fan olindi",
  PUBLISH_SUBMISSION: "O'qituvchi savollari nashr qilindi",
  REJECT_SUBMISSION: "O'qituvchi savollari rad etildi",
  ISSUE_DESKTOP_CODE: "Savolchi o'rnatish kodi berildi",
  REVOKE_DESKTOP_CODE: "Savolchi o'rnatish kodi bekor qilindi",
  REVOKE_DESKTOP_ACTIVATION: "Savolchi kompyuteri bekor qilindi",
  CHANGE_ROLE: "Rol o'zgardi",
  BLOCK_USER: "Bloklandi",
  UNBLOCK_USER: "Blokdan chiqarildi",
  DELETE_USER: "Akkaunt o'chirildi",
};

type Dialog =
  | { kind: "grant"; subjectId?: string }
  | { kind: "refund"; purchase: CardPurchase }
  | { kind: "revoke"; access: CardAccess }
  | { kind: "block" | "unblock" | "delete" }
  | null;

/** Figma A·12–A·14: who the user is, their subjects with grant / revoke / refund, and the journal. */
export default function UserCardAdmin({
  id,
  meId,
  isSuperAdmin,
}: {
  id: string;
  meId: string;
  isSuperAdmin: boolean;
}) {
  const [card, setCard] = useState<UserCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const load = useCallback(async () => {
    const r = await adminApi<UserCard>(`/users/${id}`);
    if (r.ok) setCard(r.data);
    else setError(r.error);
  }, [id]);

  useEffect(() => {
    let active = true;
    void adminApi<UserCard>(`/users/${id}`).then((r) => {
      if (!active) return;
      if (r.ok) setCard(r.data);
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, [id]);

  const done = () => {
    setDialog(null);
    void load();
  };

  if (!card) {
    return error ? <p className={styles.error}>{error}</p> : <Loading size={32} />;
  }

  const deleted = card.status === "DELETED";
  // Same limits as the API (D67): not yourself, not the super admin, an admin only by the super admin.
  const canManage =
    !deleted && card.id !== meId && card.role !== "SUPER_ADMIN" && (card.role !== "ADMIN" || isSuperAdmin);
  const p = card.profile;

  return (
    <>
      <div className={styles.header}>
        <Link href="/admin/users" className={styles.back}>
          ← Foydalanuvchilar
        </Link>
        <div className={styles.headerRow}>
          <div className={styles.headerText}>
            <h1 className={styles.title}>{card.displayName}</h1>
            {card.telegramUsername && <p className={styles.subtitle}>@{card.telegramUsername}</p>}
          </div>
          {canManage && (
            <button
              type="button"
              className={styles.dangerText}
              onClick={() => setDialog({ kind: card.status === "BLOCKED" ? "unblock" : "block" })}
            >
              {card.status === "BLOCKED" ? "Blokdan chiqarish" : "Bloklash"}
            </button>
          )}
        </div>
      </div>

      <div className={styles.facts}>
        <div className={styles.person}>
          <span className={styles.avatarLarge}>{initials(card.displayName)}</span>
          <div>
            <div className={styles.listTitle}>{card.displayName}</div>
            <div className={styles.listMeta}>
              {p
                ? !p.programTerm
                  ? `${p.university.name} · o'qituvchi`
                  : p.university.kind === "SCHOOL"
                  ? `${p.university.name} · ${p.programTerm.program.name} · o'quvchi`
                  : `${p.university.name} · ${p.programTerm.program.name} · ${termLabel(p.programTerm)}`
                : "Profil to'ldirilmagan"}
            </div>
          </div>
        </div>
        <div className={styles.fact}>
          <span>Holat</span>
          {card.status === "ACTIVE" ? (
            <Pill tone="on">Faol</Pill>
          ) : card.status === "BLOCKED" ? (
            <Pill tone="danger">Bloklangan</Pill>
          ) : (
            <Pill tone="off">O&apos;chirilgan</Pill>
          )}
        </div>
        <div className={styles.fact}>
          <span>Rol</span>
          <span>{ROLE_LABEL[card.role]}</span>
        </div>
        {card.telegramId && (
          <div className={styles.fact}>
            <span>Telegram ID</span>
            <code>{card.telegramId}</code>
          </div>
        )}
        <div className={styles.fact}>
          <span>Ro&apos;yxatdan o&apos;tgan</span>
          <span>{formatDate(card.createdAt)}</span>
        </div>
        <div className={styles.fact}>
          <span>Oxirgi kirish</span>
          <span>{card.lastLoginAt ? formatDate(card.lastLoginAt, true) : "—"}</span>
        </div>
      </div>

      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Test ishlash huquqi</h2>
        {!deleted && (
          <button type="button" className={styles.ghost} onClick={() => setDialog({ kind: "grant" })}>
            + Kirish berish
          </button>
        )}
      </div>
      <p className={styles.muted}>
        Sotib olingan, kod bilan ochilgan yoki admin bergan fanlar. Faqat test ishlash uchun: Savolchi ilovasiga
        ta&apos;sir qilmaydi.
      </p>
      <AccessList card={card} onAction={setDialog} />

      {/* Savolchi (D126–D128): a separate right, never opened by a purchase */}
      {card.role === "TEACHER" && (
        <>
          <h2 className={styles.sectionTitle}>Savolchi: savol yozadigan fanlar</h2>
          <TeacherSubjects userId={card.id} universityId={p?.university.id} canAdd={!deleted} />
        </>
      )}

      {/* D127, D128: TEACHER by any admin; ADMIN and the super admin (their own code) only by the super admin */}
      {!deleted &&
        (card.role === "TEACHER" ||
          ((card.role === "ADMIN" || card.role === "SUPER_ADMIN") && isSuperAdmin)) && (
          <>
            <h2 className={styles.sectionTitle}>Savolchi: o&apos;rnatish kodi va kompyuterlar</h2>
            <DesktopAccessBlock userId={card.id} />
          </>
        )}

      <h2 className={styles.sectionTitle}>Amallar tarixi</h2>
      <Journal card={card} />

      {canManage && (
        <div className={styles.dangerZone}>
          <RoleButton card={card} isSuperAdmin={isSuperAdmin} onDone={done} />
          <button type="button" className={styles.dangerText} onClick={() => setDialog({ kind: "delete" })}>
            Akkauntni o&apos;chirish
          </button>
        </div>
      )}

      <Sheet open={dialog?.kind === "grant"} title="Kirish berish" onClose={() => setDialog(null)}>
        <GrantForm userId={card.id} preset={dialog?.kind === "grant" ? dialog.subjectId : undefined} onDone={done} />
      </Sheet>
      <Sheet open={dialog?.kind === "refund"} title="Xaridni qaytarish" onClose={() => setDialog(null)}>
        {dialog?.kind === "refund" && <RefundForm purchase={dialog.purchase} onCancel={() => setDialog(null)} onDone={done} />}
      </Sheet>
      <Sheet open={dialog?.kind === "revoke"} title="Kirishni yopish" onClose={() => setDialog(null)}>
        {dialog?.kind === "revoke" && (
          <NoteForm
            text={`"${dialog.access.subject.name}" fani yopiladi. Xarid qaytarilmaydi; pulni qaytarish uchun "Qaytarish" ni bosing.`}
            button="Kirishni yopish"
            path={`/users/${card.id}/access/${dialog.access.subject.id}/revoke`}
            onDone={done}
          />
        )}
      </Sheet>
      <Sheet open={dialog?.kind === "block"} title="Bloklash" onClose={() => setDialog(null)}>
        <NoteForm
          text="Foydalanuvchi barcha qurilmalardan darhol chiqariladi va qayta kira olmaydi. Xaridlari saqlanadi."
          button="Bloklash"
          danger
          path={`/users/${card.id}/block`}
          onDone={done}
        />
      </Sheet>
      <Sheet open={dialog?.kind === "unblock"} title="Blokdan chiqarish" onClose={() => setDialog(null)}>
        <NoteForm text="Foydalanuvchi yana kira oladi." button="Blokdan chiqarish" path={`/users/${card.id}/unblock`} onDone={done} />
      </Sheet>
      <Sheet open={dialog?.kind === "delete"} title="Akkauntni o'chirish" onClose={() => setDialog(null)}>
        <NoteForm
          text="Ism, username, rasm va Telegram ID o'chiriladi, sessiyalar yopiladi. Xaridlar va natijalar hisobot uchun qoladi. Buni ortga qaytarib bo'lmaydi; shu Telegram bilan kirsa, yangi akkaunt ochiladi."
          button="O'chirish"
          danger
          path={`/users/${card.id}/delete`}
          onDone={done}
        />
      </Sheet>
    </>
  );
}

/** One card per subject: open, closed or refunded, with how it was opened. */
function AccessList({ card, onAction }: { card: UserCard; onAction: (d: Dialog) => void }) {
  if (card.subjectAccess.length === 0 && card.purchases.length === 0) {
    return <p className={styles.muted}>Hali fan ochilmagan.</p>;
  }
  const byId = new Map(card.purchases.map((x) => [x.id, x]));
  const current = new Set(card.subjectAccess.map((a) => a.purchaseId));
  // Refunded purchases that no access row points at any more still get a card (A·12 "Qaytarilgan").
  const oldRefunds = card.purchases.filter((x) => x.status === "REFUNDED" && !current.has(x.id));

  return (
    <>
      {card.subjectAccess.map((a) => {
        const purchase = a.purchaseId ? byId.get(a.purchaseId) : undefined;
        const open = !a.revokedAt;
        const refunded = purchase?.status === "REFUNDED";
        return (
          <section key={a.id} className={styles.card}>
            <div className={styles.cardHead}>
              <h3 className={styles.cardTitle}>{a.subject.name}</h3>
              {open ? (
                <Pill tone="on">Faol</Pill>
              ) : refunded ? (
                <Pill tone="danger">Qaytarilgan</Pill>
              ) : (
                <Pill tone="off">Yopilgan</Pill>
              )}
            </div>
            <p className={styles.muted}>{purchase ? purchaseLine(purchase) : formatDate(a.grantedAt)}</p>
            {!open && !refunded && <p className={styles.muted}>Yopilgan: {formatDate(a.revokedAt!)}</p>}
            <SubjectGone subject={a.subject} />
            <div className={styles.cardButtons}>
              {open ? (
                <button type="button" className={styles.ghost} onClick={() => onAction({ kind: "revoke", access: a })}>
                  Kirishni yopish
                </button>
              ) : (
                card.status !== "DELETED" &&
                !a.subject.archivedAt && (
                  <button
                    type="button"
                    className={styles.ghost}
                    onClick={() => onAction({ kind: "grant", subjectId: a.subject.id })}
                  >
                    Qayta ochish
                  </button>
                )
              )}
              {purchase && purchase.status === "PAID" && purchase.source === "MANUAL" && (
                <button type="button" className={styles.ghost} onClick={() => onAction({ kind: "refund", purchase })}>
                  Qaytarish
                </button>
              )}
            </div>
          </section>
        );
      })}
      {oldRefunds.map((x) => (
        <section key={x.id} className={styles.card}>
          <div className={styles.cardHead}>
            <h3 className={styles.cardTitle}>{x.subject.name}</h3>
            <Pill tone="danger">Qaytarilgan</Pill>
          </div>
          <p className={styles.muted}>{purchaseLine(x)}</p>
          <SubjectGone subject={x.subject} />
        </section>
      ))}
    </>
  );
}

/**
 * A subject archived or deleted after it was opened: the student cannot use it,
 * and it cannot be opened again. Its history stays on the card.
 */
function SubjectGone({ subject }: { subject: CardAccess["subject"] }) {
  if (subject.deletedAt) return <p className={styles.muted}>Fan o&apos;chirilgan</p>;
  if (subject.archivedAt) return <p className={styles.muted}>Fan arxivda</p>;
  return null;
}

function purchaseLine(x: CardPurchase): string {
  if (x.status === "REFUNDED") {
    return [`Qaytarildi ${formatDate(x.refundedAt!)}`, formatPrice(x.amount), x.refundReason && `"${x.refundReason}"`]
      .filter(Boolean)
      .join(" · ");
  }
  const how = x.source === "MANUAL" ? "Qo'lda xarid" : "Faollashtirish kodi";
  return [how, formatPrice(x.amount), x.note && `"${x.note}"`, formatDate(x.paidAt)].filter(Boolean).join(" · ");
}

function Journal({ card }: { card: UserCard }) {
  if (card.journal.length === 0) return <p className={styles.muted}>Hali amal yo&apos;q.</p>;
  const names = new Map<string, string>();
  for (const x of card.purchases) names.set(x.subject.id, x.subject.name);
  for (const a of card.subjectAccess) names.set(a.subject.id, a.subject.name);
  const what = (j: JournalRow) => {
    const subject = j.details?.subjectId && names.get(j.details.subjectId);
    if (j.action === "CHANGE_ROLE" && j.details?.to) return `Rol: ${ROLE_LABEL[j.details.to]}`;
    return subject ? `${ACTION_LABEL[j.action]} · ${subject}` : ACTION_LABEL[j.action];
  };
  return (
    <div className={styles.listRows}>
      {card.journal.map((j) => (
        <div key={j.id} className={styles.journalRow}>
          <span className={styles.listTitle}>{what(j)}</span>
          <span className={styles.listMeta}>
            {[j.admin?.displayName, formatDate(j.createdAt, true), j.note && `"${j.note}"`].filter(Boolean).join(" · ")}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Role changes the API allows (D67, D104, D126); taking admin away is the super admin's. */
type ManagedRole = "STUDENT" | "AGENT" | "TEACHER" | "ADMIN";
const ROLE_ACTIONS: Record<ManagedRole, { to: ManagedRole; label: string }[]> = {
  STUDENT: [
    { to: "AGENT", label: "Agent qilish" },
    { to: "TEACHER", label: "O'qituvchi qilish" },
    { to: "ADMIN", label: "Admin qilish" },
  ],
  AGENT: [
    { to: "STUDENT", label: "Agentlikdan olish" },
    { to: "ADMIN", label: "Admin qilish" },
  ],
  TEACHER: [
    { to: "STUDENT", label: "O'qituvchilikdan olish" },
    { to: "ADMIN", label: "Admin qilish" },
  ],
  ADMIN: [{ to: "STUDENT", label: "Adminlikdan olish" }],
};

function RoleButton({ card, isSuperAdmin, onDone }: { card: UserCard; isSuperAdmin: boolean; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  if (card.role === "SUPER_ADMIN" || (card.role === "ADMIN" && !isSuperAdmin)) return null;
  return (
    <div>
      <div className={styles.roleButtons}>
        {ROLE_ACTIONS[card.role].map(({ to, label }) => (
          <button
            key={to}
            type="button"
            className={styles.ghost}
            onClick={async () => {
              const r = await adminApi(`/users/${card.id}/role`, "PATCH", { role: to });
              if (!r.ok) return setError(r.error);
              onDone();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </div>
  );
}

/** A13: subject, amount (the price unless changed, 0 = free), comment. */
function GrantForm({ userId, preset, onDone }: { userId: string; preset?: string; onDone: () => void }) {
  const [subjects, setSubjects] = useState<SubjectOption[] | null>(null);
  const [subjectId, setSubjectId] = useState(preset ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void adminApi<SubjectOption[]>("/subjects").then((r) => {
      if (!active) return;
      // School subjects are free: no codes or grants (D120)
      if (r.ok) setSubjects(r.data.filter((s) => !s.isFree));
      else setError(r.error);
    });
    return () => {
      active = false;
    };
  }, []);

  const subject = subjects?.find((s) => s.id === subjectId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi(`/users/${userId}/access`, "POST", {
      subjectId,
      ...(amount !== "" && { amount: Number(amount) }),
      ...(note.trim() && { note: note.trim() }),
    });
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? "Bu fan foydalanuvchida allaqachon ochiq" : r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <Field label="Fan">
        <select className={styles.input} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
          <option value="">{subjects ? "Tanlang" : "Yuklanmoqda…"}</option>
          {subjects?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.place}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Summa, so'm">
        <input
          className={styles.input}
          inputMode="numeric"
          placeholder={subject ? String(subject.priceAmount) : ""}
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
        />
        <span className={styles.hint}>Bo&apos;sh qolsa fan narxi yoziladi. 0 = bepul.</span>
      </Field>
      <Field label="Izoh">
        <input className={styles.input} maxLength={500} placeholder="Naqd to'ladi" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className={styles.notice}>Xarid yozuvi va kirish bitta amalda ochiladi. Amal jurnalga yoziladi.</p>
      <button type="submit" className={styles.button} disabled={!subjectId || busy}>
        Kirish berish
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

/** A14: the purchase, a reason, and the warning that refunds are whole. */
function RefundForm({ purchase, onCancel, onDone }: { purchase: CardPurchase; onCancel: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi(`/purchases/${purchase.id}/refund`, "POST", { reason: reason.trim() });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <div className={styles.facts}>
        <div className={styles.fact}>
          <span>Fan</span>
          <span>{purchase.subject.name}</span>
        </div>
        <div className={styles.fact}>
          <span>Manba</span>
          <span>{purchase.source === "MANUAL" ? "Qo'lda xarid" : "Faollashtirish kodi"}</span>
        </div>
        <div className={styles.fact}>
          <span>Summa</span>
          <span>{formatPrice(purchase.amount)}</span>
        </div>
      </div>
      <Field label="Sabab">
        <input className={styles.input} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <p className={styles.noticeDanger}>Kirish darhol yopiladi. Xarid to&apos;liq qaytariladi, qisman qaytarish yo&apos;q.</p>
      <div className={styles.cardButtons}>
        <button type="button" className={styles.ghostWide} onClick={onCancel}>
          Bekor qilish
        </button>
        <button type="submit" className={styles.button} disabled={!reason.trim() || busy}>
          Qaytarish
        </button>
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

/** Confirm with an optional comment for the journal. */
function NoteForm({
  text,
  button,
  path,
  danger,
  onDone,
}: {
  text: string;
  button: string;
  path: string;
  danger?: boolean;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await adminApi(path, "POST", note.trim() ? { note: note.trim() } : {});
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone();
  }

  return (
    <form className={styles.sheetForm} onSubmit={submit}>
      <p className={danger ? styles.noticeDanger : styles.notice}>{text}</p>
      <Field label="Izoh (ixtiyoriy)">
        <input className={styles.input} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button type="submit" className={danger ? styles.buttonDanger : styles.button} disabled={busy}>
        {button}
      </button>
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}
