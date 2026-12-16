import { ForbiddenException, NotFoundException, type HttpException } from "@nestjs/common";
import { withCode } from "../questions/coded-error.js";

/**
 * The answer of a permission check. A denial says how the API answers:
 * 404 hides rows the caller may not know about (another teacher's
 * collection or assessment), 403 carries a stable `code`.
 */
export type Decision =
  | { ok: true }
  | { ok: false; status: 404; message: string }
  | { ok: false; status: 403; code: string; message: string };

export const allow: Decision = { ok: true };
export const notFound = (message: string): Decision => ({ ok: false, status: 404, message });
export const forbid = (code: string, message: string): Decision => ({ ok: false, status: 403, code, message });

export function toException(d: Exclude<Decision, { ok: true }>): HttpException {
  return d.status === 404 ? new NotFoundException(d.message) : withCode(ForbiddenException, d.message, d.code);
}

/** Throws the denial's HTTP error; does nothing when allowed. */
export function assertAllowed(d: Decision): void {
  if (!d.ok) throw toException(d);
}
