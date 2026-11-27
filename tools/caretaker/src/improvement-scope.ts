import { parseStrictJson } from '@vession/authoring';
import { hashQuality } from './quality-contract.js';

export interface ImprovementScope { lessonId: string; issueId: string; sourceSha256: string; pointers: string[]; }
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
export function parseImprovementScope(text: string): ImprovementScope {
  const parsed = parseStrictJson(text); const v = parsed.value;
  if (parsed.diagnostics.some(d => d.severity === 'error') || !obj(v) ||
      Object.keys(v).some(k => !['lessonId', 'issueId', 'sourceSha256', 'pointers'].includes(k)) ||
      typeof v['lessonId'] !== 'string' || typeof v['issueId'] !== 'string' ||
      typeof v['sourceSha256'] !== 'string' || !/^[a-f0-9]{64}$/.test(v['sourceSha256']) ||
      !Array.isArray(v['pointers']) || v['pointers'].length > 500 ||
      v['pointers'].some(p => typeof p !== 'string' || !/^\/(scenes|narration|questions|assets|simulations)(\/|$)/.test(p) || p.length > 300)) {
    throw new Error('Invalid bounded improvement scope');
  }
  return v as unknown as ImprovementScope;
}
/** Reject every change outside the selected scope, bound to the exact original source bytes. */
export function checkImprovementScope(originalText: string, candidate: unknown, scope: ImprovementScope): string[] {
  if (hashQuality(originalText) !== scope.sourceSha256) return ['Original source changed since assessment; reassess before improving'];
  const original = parseStrictJson(originalText).value;
  const errors: string[] = [];
  let budget = 200_000;
  const visit = (a: unknown, b: unknown, path: string): void => {
    if (--budget < 0) throw new Error('Scope comparison exceeds work budget');
    if (scope.pointers.some(p => path === p || path.startsWith(`${p}/`))) return;
    if (a === b) return;
    if ((obj(a) && obj(b)) || (Array.isArray(a) && Array.isArray(b))) {
      const aa = a as Record<string, unknown>; const bb = b as Record<string, unknown>;
      const keys = new Set([...Object.keys(aa), ...Object.keys(bb)]);
      for (const key of keys) visit(aa[key], bb[key], `${path}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`);
    } else if (errors.length < 20) errors.push(`Change outside authorized scope: ${path || '/'}`);
  };
  visit(original, candidate, '');
  if (obj(original) && obj(candidate) && Array.isArray(original['narration']) && Array.isArray(candidate['narration'])) {
    for (const before of original['narration']) {
      if (!obj(before)) continue;
      const after = candidate['narration'].find((v: unknown) => obj(v) && v['id'] === before['id']);
      if (obj(after) && before['text'] !== after['text'] && before['audio'] !== null && before['audio'] !== undefined && after['audio'] !== null && after['audio'] !== undefined) {
        errors.push(`Changed narration ${String(before['id'])} must clear its stale audio reference before regeneration`);
      }
    }
  }
  return errors;
}
