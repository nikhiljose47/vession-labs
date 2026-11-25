import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const MAX_FILE = 10_000_000;

/** Resolve `path` inside `root`, following links. Returns the real path only when it is a file inside the repository. */
export function insideFile(root: string, path: string): string | undefined {
  try {
    const real = realpathSync(isAbsolute(path) ? path : resolve(root, path));
    const rel = relative(realpathSync(root), real);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
    return lstatSync(real).isFile() ? real : undefined;
  } catch { return undefined; }
}

export function readSmallUtf8(path: string): string | undefined {
  try {
    if (lstatSync(path).size > MAX_FILE) return undefined;
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
  } catch { return undefined; }
}

/**
 * Where edits may land (AGENTS.md, spec 07 section 4). The caretaker touches only lesson sources
 * under these two directories, and never anywhere else: not shipped packages, not goldens, not
 * approved knowledge, not spec docs, not the build. A list, not a regex, so a mistake is noisy.
 */
export const EDITABLE_ROOTS: readonly string[] = ['lessons/examples', 'local/lessons'];

/** True when `real` lies strictly inside one of the editable roots. */
export function isEditableTarget(root: string, real: string): boolean {
  const rel = relative(realpathSync(root), real).split(sep).join('/');
  return EDITABLE_ROOTS.some((base) => rel === base || rel.startsWith(`${base}/`));
}
