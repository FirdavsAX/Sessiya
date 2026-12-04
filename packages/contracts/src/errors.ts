/** Shape of every error response from the API. */
export interface ApiError {
  statusCode: number;
  /** Stable machine-readable code, e.g. "SESSION_EXPIRED". */
  code: string;
  message: string;
  details?: unknown;
}
