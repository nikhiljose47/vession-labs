import { existsSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { BusyError, STALE_MS, withDirLock } from '../src/foundation/lock.js';

it('refuses a second writer, takes over a dead lock and always releases', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lock-')), file = join(dir, 'write.lock');
  withDirLock(dir, () => expect(() => withDirLock(dir, () => 1, 60)).toThrow(BusyError));
  expect(() => withDirLock(dir, () => { throw new Error('boom'); })).toThrow('boom');
  expect(existsSync(file)).toBe(false);
  writeFileSync(file, ''); const old = new Date(Date.now() - STALE_MS - 1000); utimesSync(file, old, old);
  expect(withDirLock(dir, () => 2, 60)).toBe(2);
});
