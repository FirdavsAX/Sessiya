import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { AssessmentStatus, Prisma } from "../../generated/prisma/client.js";
import type { Env } from "../../config/env.js";
import { CODE_ALPHABET } from "../access/activation-code.js";

type Db = Prisma.TransactionClient;

const randomPart = (length: number): string =>
  Array.from({ length }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

/** Uppercase letters and digits only: what a participant types, with any case, spaces or dashes. */
const compact = (input: string): string => input.toUpperCase().replace(/[^0-9A-Z]/g, "");

const isShape = (s: string): boolean => s.length === 8 && [...s].every((c) => CODE_ALPHABET.includes(c));

/** The access code participants type, e.g. 7K2M-9QXA (31^8 ≈ 8.5·10^11 variants). Open, unique. */
export function newAccessCode(): string {
  return `${randomPart(4)}-${randomPart(4)}`;
}

/** The stored form of a typed access code, or null when it cannot be one. */
export function normalizeAccessCode(input: string): string | null {
  const s = compact(input);
  return isShape(s) ? `${s.slice(0, 4)}-${s.slice(4)}` : null;
}

/** The secret part of the shareable link (16 random bytes, base64url). Unique. */
export function newAccessToken(): string {
  return randomBytes(16).toString("base64url");
}

/** The participant identity code, e.g. 4FQX-82NK. Only its HMAC and last 4 characters are stored. */
export function newIdentityCode(): string {
  return `${randomPart(4)}-${randomPart(4)}`;
}

/** HMAC-SHA256 (hex) of the normalised identity code. */
export function hashIdentityCode(pepper: string, code: string): string {
  return createHmac("sha256", pepper).update(compact(code)).digest("hex");
}

/** Last 4 characters, shown to the organiser so they can tell which code is current. */
export const identityCodeHint = (code: string): string => compact(code).slice(-4);

/** Whether a typed identity code matches the stored hash (constant-time compare). */
export function verifyIdentityCode(pepper: string, input: string, hash: string): boolean {
  if (!isShape(compact(input))) return false;
  const a = Buffer.from(hashIdentityCode(pepper, input), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Only for development and tests: a fixed key, so local codes work without setup. */
const DEV_PEPPER = "dev-only-assessment-code-pepper-not-secret";

/** The key for identity code hashes, or null in production when ASSESSMENT_CODE_PEPPER is not set. */
export function assessmentCodePepper(env: Env): string | null {
  return env.ASSESSMENT_CODE_PEPPER ?? (env.NODE_ENV === "production" ? null : DEV_PEPPER);
}

/** The shareable link: the site's address when WEB_URL is set, otherwise a path on the same site. */
export function accessLink(webUrl: string | undefined, token: string): string {
  return `${(webUrl ?? "").replace(/\/+$/, "")}/assessments/join/${token}`;
}

/**
 * The status as the clock has it: a published assessment is IN_PROGRESS from
 * `startsAt` and COMPLETED from `endsAt`. DRAFT and CANCELLED never change by
 * themselves. Check access with this, not with the stored column, which is
 * only brought up to date when assessments are read or changed.
 */
export function effectiveAssessmentStatus(
  a: { status: AssessmentStatus; startsAt: Date; endsAt: Date },
  now = new Date(),
): AssessmentStatus {
  if (a.status === "DRAFT" || a.status === "CANCELLED") return a.status;
  if (now >= a.endsAt) return "COMPLETED";
  if (now >= a.startsAt) return "IN_PROGRESS";
  return "PUBLISHED";
}

/**
 * Writes the clock's status (see effectiveAssessmentStatus) to published and
 * running assessments whose time has come; only `id` when given. One statement,
 * so lists can filter on the column.
 */
export async function syncAssessmentStatuses(db: Db, now = new Date(), id?: string): Promise<void> {
  await db.$executeRaw`
    UPDATE assessments
    SET status = (CASE WHEN ends_at <= ${now} THEN 'COMPLETED' ELSE 'IN_PROGRESS' END)::"AssessmentStatus",
        updated_at = ${now}
    WHERE status IN ('PUBLISHED', 'IN_PROGRESS')
      AND (${id ?? null}::uuid IS NULL OR id = ${id ?? null}::uuid)
      AND ((status = 'PUBLISHED' AND starts_at <= ${now}) OR ends_at <= ${now})`;
}

/**
 * A question was fixed (D53): published assessments that have not started yet
 * take the new version in the same place. Started ones keep the version their
 * attempts may already show.
 */
export async function moveNotStartedAssessments(db: Db, oldId: string, newId: string, now = new Date()): Promise<void> {
  await db.$executeRaw`
    UPDATE assessment_questions aq SET question_id = ${newId}::uuid
    FROM assessments a
    WHERE aq.assessment_id = a.id AND aq.question_id = ${oldId}::uuid
      AND a.status = 'PUBLISHED' AND a.starts_at > ${now}`;
}
