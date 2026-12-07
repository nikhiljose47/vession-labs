/** AD16 — private failure/correction pairs (owner decision: sanitised, under local/, 90 days, never used for training automatically).
 *  A rejected reply is held until a reply to the same prompt validates. Prompts are not stored. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withDirLock } from './lock.js';

export const PAIR_RETENTION_DAYS = 90;
const FILE = 'correction-pairs.jsonl';
const MAX_TEXT = 200_000, MAX_ENTRIES = 500;
export interface PairEntry { promptSha256: string; at: string; expiresAt: string; mock: boolean; training: false; diagnostics: string[]; rejected: string; corrected?: string }

const REDACTIONS: readonly [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[credential]'],
  [/\b(sk|pk|rk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{12,}/g, '[credential]'],
  [/\b(AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g, '[credential]'],
  [/\b(bearer|api[_-]?key|password|secret|token)(["']?\s*[:= ]\s*["']?)[^\s"',}]{8,}/gi, '$1$2[credential]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/(?<![\w.])\+\d{1,3}[ -]?\d{4,5}[ -]?\d{5,6}(?![\w.])/g, '[phone]'],
  [/[A-Za-z]:\\\\?Users\\\\?[^\s"']+|\/(home|Users)\/[^\s"']+/g, '[path]'],
];
export const sanitise = (text: string): string => REDACTIONS.reduce((t, [re, to]) => t.replace(re, to), text.slice(0, MAX_TEXT));

function read(file: string, now: string): PairEntry[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as PairEntry]; } catch { return []; } }).filter((e) => e.expiresAt > now);
}

export function recordReply(intelDir: string, r: { promptSha256: string; text: string; ok: boolean; diagnostics: readonly string[]; mock: boolean }, now = new Date()): 'held' | 'paired' | 'not-stored' {
  // Its own folder and lock: the caller may already hold the store lock, which is not re-entrant.
  const dir = join(intelDir, 'pairs');
  mkdirSync(dir, { recursive: true });
  return withDirLock(dir, () => {
    const file = join(dir, FILE), entries = read(file, now.toISOString());
    let result: 'held' | 'paired' | 'not-stored' = 'not-stored';
    if (!r.ok) {
      entries.push({ promptSha256: r.promptSha256, at: now.toISOString(), expiresAt: new Date(now.getTime() + PAIR_RETENTION_DAYS * 86_400_000).toISOString(), mock: r.mock, training: false, diagnostics: r.diagnostics.slice(0, 12).map(sanitise), rejected: sanitise(r.text) });
      result = 'held';
    } else {
      for (const e of entries) if (e.promptSha256 === r.promptSha256 && e.corrected === undefined) { e.corrected = sanitise(r.text); e.mock = e.mock || r.mock; result = 'paired'; }
    }
    writeFileSync(`${file}.tmp`, entries.slice(-MAX_ENTRIES).map((e) => JSON.stringify(e) + '\n').join(''));
    renameSync(`${file}.tmp`, file); // expired entries are dropped on every write
    return result;
  });
}
