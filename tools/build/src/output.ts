import { decodeLesson } from '@vession/codec';
import { hasErrors, VessionError, type Diagnostic, type IrLesson } from '@vession/protocol';

/** Where command output goes; injected so tests can capture it. */
export interface Io {
  out(text: string): void;
  err(text: string): void;
}

/** 0 success; 1 invalid lesson or content errors; 2 usage or file-system problem. */
export const ExitCode = { OK: 0, INVALID: 1, USAGE: 2 } as const;

/** Options shared by every command. */
export interface CommandOptions {
  json: boolean;
  out?: string;
  manifest?: string;
  lesson?: string;
  codec?: string;
  baseUrl?: string;
  optional?: string;
  optimize: boolean;
  reps?: string;
  profile?: string;
}

export function emit(io: Io, json: boolean, data: unknown, lines: readonly string[]): void {
  io.out(json ? `${JSON.stringify(data, null, 2)}\n` : `${lines.join('\n')}\n`);
}

export const statusOf = (diagnostics: readonly Diagnostic[]): number => (hasErrors(diagnostics) ? ExitCode.INVALID : ExitCode.OK);

/** Decode a compiled lesson, turning structural failures into a single diagnostic. */
export function decodeFile(bytes: Uint8Array): { lesson?: IrLesson; diagnostics: Diagnostic[] } {
  try {
    return decodeLesson(bytes);
  } catch (e) {
    if (!(e instanceof VessionError)) throw e;
    return { diagnostics: [{ code: e.code, severity: 'error', path: e.path, message: e.message }] };
  }
}

export const kb = (n: number): string => `${n} B`;
export const ratio = (part: number, whole: number): string => (whole === 0 ? '-' : `${((100 * part) / whole).toFixed(1)}%`);
