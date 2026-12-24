/** Problems a caller can act on. `message` always says what to do next. */
export type BenchErrorCode =
  | "invalid"      // the request does not make sense as sent
  | "not_found"    // nothing has that code or name
  | "ambiguous"    // the name matches several things; candidates are listed
  | "conflict"     // somebody changed it first
  | "too_large"
  | "unsupported"
  | "forbidden"
  | "busy";

export interface BenchErrorBody {
  code: BenchErrorCode;
  message: string;
  details?: unknown;
}

export class BenchError extends Error {
  readonly code: BenchErrorCode;
  readonly details: unknown;
  constructor(code: BenchErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "BenchError";
    this.code = code;
    this.details = details;
  }
  toBody(): BenchErrorBody {
    return this.details === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, details: this.details };
  }
}

export const HTTP_STATUS: Record<BenchErrorCode, number> = {
  invalid: 400,
  not_found: 404,
  ambiguous: 409,
  conflict: 409,
  too_large: 413,
  unsupported: 415,
  forbidden: 403,
  busy: 503
};
