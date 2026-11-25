import { createHash } from 'node:crypto';
import { readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { MAX_SOURCE_BYTES } from '@vession/authoring';
import { MAGIC } from '@vession/codec';
import { LIMITS } from '@vession/protocol';

/** A problem with the command line or the file system, not with lesson content (exit 2). */
export class UsageError extends Error {}

/** Lesson content that cannot be read as a lesson at all (exit 1), with a protocol error code. */
export class ContentError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch (e) {
    throw new UsageError(`cannot read ${path}: ${(e as NodeJS.ErrnoException).code ?? 'error'}`);
  }
}

function readBytes(path: string): Uint8Array {
  try {
    return new Uint8Array(readFileSync(path));
  } catch (e) {
    throw new UsageError(`cannot read ${path}: ${(e as NodeJS.ErrnoException).code ?? 'error'}`);
  }
}

/** True if the file starts with the `.ves` magic. Content decides, not the extension. */
export function isCompiledLesson(path: string): boolean {
  const head = readBytes(path).subarray(0, MAGIC.length);
  return head.length === MAGIC.length && head.every((b, i) => b === MAGIC[i]);
}

/** Read a compiled lesson, refusing oversized input before reading it (spec 02 section 7). */
export function readLessonBytes(path: string): Uint8Array {
  if (sizeOf(path) > LIMITS.maxRawLessonBytes) {
    throw new ContentError('LIMIT_EXCEEDED', `${path} exceeds the ${LIMITS.maxRawLessonBytes}-byte canonical lesson limit`);
  }
  return readBytes(path);
}

/** Read authoring source as strict UTF-8, refusing oversized input before reading it (spec 03). */
export function readSourceText(path: string): string {
  if (sizeOf(path) > MAX_SOURCE_BYTES) {
    throw new ContentError('LIMIT_EXCEEDED', `${path} exceeds the ${MAX_SOURCE_BYTES}-byte source limit`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(readBytes(path));
  } catch (e) {
    if (e instanceof UsageError) throw e;
    throw new ContentError('SCHEMA_INVALID', `${path} is not valid UTF-8`);
  }
}

/**
 * Write via a temporary file in the same directory, then rename (spec 03 section 2 step 5),
 * so a reader never sees a partial lesson and a failed write never replaces a good one.
 */
export function writeFileAtomic(path: string, bytes: Uint8Array): void {
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  try {
    writeFileSync(tmp, bytes);
    renameSync(tmp, path);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* nothing to clean up */ }
    throw new UsageError(`cannot write ${path}: ${(e as NodeJS.ErrnoException).code ?? 'error'}`);
  }
}
