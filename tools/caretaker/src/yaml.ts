/**
 * A deliberately tiny parser for the chapter intake file (spec 07 section 2).
 *
 * Intake text is untrusted data, so this accepts a strict subset and rejects everything else
 * rather than interpreting it: `key: value` lines, `key:` followed by `- item` lines, and flow
 * lists `[a, b]`. No nesting, anchors, tags, block scalars, multiple documents, duplicate keys
 * or tabs. Values are strings, integers or booleans; nothing is evaluated.
 */
export type IntakeValue = string | number | boolean | string[];
export interface YamlResult { value: Record<string, IntakeValue>; errors: string[] }

const MAX_LINES = 500;
const MAX_LINE = 2000;
const KEY_RE = /^[A-Za-z][A-Za-z0-9]*$/;

function scalar(raw: string): string | number | boolean {
  const text = raw.trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }
  if (/^-?\d+$/.test(text) && Number.isSafeInteger(Number(text))) return Number(text);
  if (text === 'true') return true;
  if (text === 'false') return false;
  return text;
}

export function parseIntakeYaml(text: string): YamlResult {
  const value: Record<string, IntakeValue> = Object.create(null) as Record<string, IntakeValue>;
  const errors: string[] = [];
  const lines = text.replace(/^\u{FEFF}/u, '').split(/\r?\n/);
  if (lines.length > MAX_LINES) return { value, errors: [`intake has more than ${MAX_LINES} lines`] };
  let list: string[] | null = null;
  lines.forEach((line, index) => {
    const at = `line ${index + 1}`;
    if (line.length > MAX_LINE) { errors.push(`${at}: line is too long`); return; }
    if (line.includes('\t')) { errors.push(`${at}: tabs are not allowed`); return; }
    if (line.trim() === '' || line.trimStart().startsWith('#')) return;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item) {
      if (!list) { errors.push(`${at}: list item without a key`); return; }
      const parsed = scalar(item[1] ?? '');
      if (typeof parsed !== 'string') { errors.push(`${at}: list items must be text`); return; }
      list.push(parsed);
      return;
    }
    if (/^\s/.test(line)) { errors.push(`${at}: nesting is not supported`); return; }
    const colon = line.indexOf(':');
    const key = colon < 0 ? '' : line.slice(0, colon);
    if (!KEY_RE.test(key)) { errors.push(`${at}: expected "key: value"`); return; }
    if (key in value) { errors.push(`${at}: duplicate key "${key}"`); return; }
    const rest = line.slice(colon + 1).trim();
    list = null;
    if (rest === '') { list = []; value[key] = list; return; }
    if (/^[&*!|>%@`]/.test(rest)) { errors.push(`${at}: anchors, tags and block scalars are not supported`); return; }
    if (rest.startsWith('[')) {
      if (!rest.endsWith(']')) { errors.push(`${at}: unterminated list`); return; }
      const inner = rest.slice(1, -1).trim();
      value[key] = inner === '' ? [] : inner.split(',').map((part) => String(scalar(part)));
      return;
    }
    value[key] = scalar(rest);
  });
  return { value, errors };
}
