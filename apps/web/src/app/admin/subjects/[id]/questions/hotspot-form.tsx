"use client";

import { useState, type FormEvent } from "react";
import { adminApi, adminUpload, type AdminQuestion, type UploadedImage } from "@/lib/admin";
import type { Area } from "@/lib/hotspot";
import { Field } from "../../../universities/universities-admin";
import styles from "../../../admin.module.css";
import own from "../../../../question-picture.module.css";
import { AreaEditor } from "./area-editor";

/**
 * Makes a HOTSPOT question (D141) or fixes one: text, picture and the green
 * areas. A fix publishes a copy with the same number (D53).
 */
export function HotspotForm({
  subjectId,
  question,
  onCancel,
  onDone,
}: {
  subjectId?: string;
  question?: AdminQuestion;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState(question?.text ?? "");
  const [explanation, setExplanation] = useState(question?.explanation ?? "");
  const [image, setImage] = useState<UploadedImage | null>(question?.image ?? null);
  const [areas, setAreas] = useState<Area[]>(question?.areas ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    const r = await adminUpload<UploadedImage>("/images", form);
    setBusy(false);
    if (!r.ok)
      return setError(
        r.status === 503
          ? "Rasm ombori (R2) hali sozlanmagan"
          : r.status === 400 || r.status === 413
            ? "Rasm JPG, PNG yoki WebP bo'lsin, ko'pi bilan 10 MB"
            : r.error,
      );
    setImage(r.data);
    // The old places mean nothing on another picture
    setAreas([]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!image) return setError("Rasmni yuklang");
    if (areas.length === 0) return setError("To'g'ri joyni rasm ustida chizing");
    setBusy(true);
    const r = await adminApi<AdminQuestion>(
      question ? `/questions/${question.id}/fix` : `/subjects/${subjectId}/questions/hotspot`,
      "POST",
      { text, explanation: explanation.trim() || null, imageId: image.id, areas },
    );
    setBusy(false);
    if (r.ok) return onDone();
    setError(
      r.status !== 409
        ? r.error
        : question
          ? "Savolni kimdir hozirgina tuzatdi. Sahifani yangilang"
          : "Shu rasm va shu matnli savol fanda bor",
    );
  }

  return (
    <form className={own.stack} onSubmit={(e) => void submit(e)}>
      <Field label="Savol matni">
        <textarea className={styles.textarea} value={text} maxLength={5000} required onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field label={image ? "Boshqa rasm" : "Rasm"}>
        <input
          className={styles.input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </Field>
      {image && <AreaEditor image={image} areas={areas} onChange={setAreas} />}
      <Field label="Izoh (ixtiyoriy)">
        <textarea className={styles.textarea} value={explanation} maxLength={5000} onChange={(e) => setExplanation(e.target.value)} />
      </Field>
      <p className={styles.hint}>
        {question
          ? `Saqlanganda yangi nusxa #${question.position} raqami bilan nashr qilinadi, eskisi arxivga o'tadi. Tugatilgan urinishlar o'zgarmaydi.`
          : "Saqlanganda savol darhol nashr qilinadi."}
      </p>
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button className={styles.button} disabled={busy}>
          {busy ? "Kuting…" : question ? "Saqlash" : "Nashr qilish"}
        </button>
        <button type="button" className={styles.ghost} onClick={onCancel}>
          Bekor qilish
        </button>
      </div>
    </form>
  );
}
