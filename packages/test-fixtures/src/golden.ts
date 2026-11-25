import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Pinned golden fixtures. These are compatibility contracts: a change that alters them
 * changes the wire format. Never edit an entry to make a failing test pass — fix the code,
 * or raise an ADR and a protocol version decision (spec 02 section 9, ADR 0001).
 */
export const GOLDENS = {
  minimal: { sha256: '7e192ec6d7d4a2eb2079dbe2391b08c3b621b6030292449af20ccd8ead928980', size: 429 },
  features: { sha256: 'da083de7a11f2730dec144687e55651f6eda93dc558338974428f30ae500ef39', size: 1218 },
} as const;

export type GoldenName = keyof typeof GOLDENS;

const GOLDEN_DIR = fileURLToPath(new URL('../golden/v1/', import.meta.url));

export const goldenPath = (name: string, ext: '.ves' | '.ir.json' = '.ves'): string => `${GOLDEN_DIR}${name}${ext}`;

export const goldenExists = (name: string): boolean => existsSync(goldenPath(name));

export function readGolden(name: GoldenName): Uint8Array {
  return new Uint8Array(readFileSync(goldenPath(name)));
}

export function readGoldenIr(name: GoldenName): string {
  return readFileSync(goldenPath(name, '.ir.json'), 'utf8');
}

export const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
