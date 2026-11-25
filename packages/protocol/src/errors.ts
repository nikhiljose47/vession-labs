export type ErrorCode =
  | 'SCHEMA_INVALID' | 'REFERENCE_INVALID' | 'LIMIT_EXCEEDED'
  | 'UNSUPPORTED_VERSION' | 'UNSUPPORTED_CAPABILITY' | 'INTEGRITY_MISMATCH'
  | 'DECOMPRESSION_FAILED' | 'ASSET_MISSING' | 'SEMANTIC_INVALID';

export interface Diagnostic {
  code: ErrorCode;
  severity: 'error' | 'warning';
  /** JSON-pointer-style location, e.g. `/scenes/0/events/3/fields/4/2`, or `@offset` for raw bytes. */
  path: string;
  /** Safe to show a user; never contains secrets or private source text. */
  message: string;
}

/** A failure with a stable code, a location, and optionally every diagnostic that caused it. */
export class VessionError extends Error {
  readonly diagnostics: readonly Diagnostic[];

  constructor(
    public readonly code: ErrorCode,
    public readonly path: string,
    message: string,
    diagnostics: readonly Diagnostic[] = [],
  ) {
    super(message);
    this.name = 'VessionError';
    this.diagnostics = diagnostics;
  }
}
