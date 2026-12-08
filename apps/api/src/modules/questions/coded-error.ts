import type { HttpException } from "@nestjs/common";

type HttpExceptionClass = new (body?: string | object) => HttpException;

/**
 * Nest's usual `{ statusCode, message, error }` body plus a stable `code` the
 * Savolchi desktop app reacts to (D126), e.g. `SUBMISSION_NOT_PENDING`.
 */
export function withCode(
  Exception: HttpExceptionClass,
  message: string,
  code: string,
): HttpException {
  const body = new Exception(message).getResponse() as Record<string, unknown>;
  return new Exception({ ...body, code });
}
