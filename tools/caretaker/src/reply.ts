import { parseStrictJson } from '@vession/authoring';

/** The structured part of a model reply (spec 07 section 5), normalised and bounded. */
export interface ModelReply {
  plan: string[];
  assumptions: string[];
  lessonChanges: string[];
  reusableChanges: string[];
  risks: string[];
  validationTests: string[];
  objectiveCoverage: { objective: string; scenes: string[] }[];
  /** The authoring source the model proposes; unvalidated until compiled. */
  lessonSource: unknown;
}

export const MAX_REPLY_CHARS = 4_000_000;
const MAX_ITEMS = 100;
const MAX_ITEM_CHARS = 2000;
const KEYS = ['plan', 'assumptions', 'lessonChanges', 'reusableChanges', 'risks', 'validationTests', 'objectiveCoverage', 'lessonSource'] as const;

/** A bare JSON object, or the first fenced json block. Anything else is refused, not guessed at. */
export function extractJson(text: string): string | undefined {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return trimmed;
  const fenced = /```(?:json)?\s*\n([\s\S]*?)\n```/i.exec(trimmed);
  return fenced?.[1]?.trim().startsWith('{') ? fenced[1].trim() : undefined;
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

function strings(value: unknown, key: string, errors: string[]): string[] {
  const items = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(items) || items.length > MAX_ITEMS || items.some((s) => typeof s !== 'string' || s.length > MAX_ITEM_CHARS)) {
    errors.push(`${key} must be text or a list of at most ${MAX_ITEMS} short text entries`);
    return [];
  }
  return items as string[];
}

/**
 * Parse and validate an untrusted reply. Returns every problem found so a repair round can fix
 * them all at once. Nothing in the reply is executed, evaluated or followed.
 */
export function parseReply(text: string): { reply?: ModelReply; errors: string[] } {
  if (text.length > MAX_REPLY_CHARS) return { errors: ['the reply is too large'] };
  const json = extractJson(text);
  if (!json) return { errors: ['the reply must be one JSON object, bare or in a ```json block'] };
  const parsed = parseStrictJson(json);
  if (parsed.diagnostics.length > 0) return { errors: parsed.diagnostics.map((d) => `JSON ${d.path || '(root)'}: ${d.message}`) };
  const value = parsed.value;
  if (!isObj(value)) return { errors: ['the reply must be a JSON object'] };
  const errors: string[] = [];
  for (const key of Object.keys(value)) if (!(KEYS as readonly string[]).includes(key)) errors.push(`unknown key "${key}"`);
  for (const key of KEYS) if (!(key in value)) errors.push(`missing key "${key}"`);

  const coverage: { objective: string; scenes: string[] }[] = [];
  const raw = value['objectiveCoverage'];
  if (Array.isArray(raw) && raw.length <= MAX_ITEMS) {
    raw.forEach((entry: unknown, i) => {
      if (!isObj(entry) || typeof entry['objective'] !== 'string') { errors.push(`objectiveCoverage/${i} must have text "objective" and a "scenes" list`); return; }
      coverage.push({ objective: entry['objective'].slice(0, MAX_ITEM_CHARS), scenes: strings(entry['scenes'] ?? [], `objectiveCoverage/${i}/scenes`, errors) });
    });
  } else if ('objectiveCoverage' in value) errors.push('objectiveCoverage must be a list');

  const reply: ModelReply = {
    plan: strings(value['plan'] ?? [], 'plan', errors), assumptions: strings(value['assumptions'] ?? [], 'assumptions', errors),
    lessonChanges: strings(value['lessonChanges'] ?? [], 'lessonChanges', errors),
    reusableChanges: strings(value['reusableChanges'] ?? [], 'reusableChanges', errors),
    risks: strings(value['risks'] ?? [], 'risks', errors), validationTests: strings(value['validationTests'] ?? [], 'validationTests', errors),
    objectiveCoverage: coverage, lessonSource: value['lessonSource'],
  };
  if (!isObj(reply.lessonSource)) errors.push('lessonSource must be the lesson source object');
  return errors.length > 0 ? { errors } : { reply, errors };
}
