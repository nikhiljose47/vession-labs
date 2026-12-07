/** I14 — one writer at a time across processes (standalone Studio and embedded Console share one folder). Local tooling only.
 *  Held only around a synchronous request, so a lock older than STALE_MS belongs to a process that died. */
import { closeSync, mkdirSync, openSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

export const STALE_MS = 15_000;
export class BusyError extends Error {}

export function withDirLock<T>(dir: string, run: () => T, waitMs = 5000): T {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'write.lock'), end = Date.now() + waitMs, pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try { closeSync(openSync(path, 'wx')); break; }
    catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST' && code !== 'EPERM') throw e; // EPERM: Windows, while another process is deleting the file
      try { if (Date.now() - statSync(path).mtimeMs > STALE_MS) { unlinkSync(path); continue; } } catch { /* released meanwhile */ }
      if (Date.now() > end) throw new BusyError('the store is busy; try again');
      Atomics.wait(pause, 0, 0, 20);
    }
  }
  try { return run(); } finally { try { unlinkSync(path); } catch { /* already removed as stale */ } }
}
