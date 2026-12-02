/**
 * `DERIVATION` is an authoring-only construct (ADR 0060): a worked derivation shown one row at a
 * time, aligned on its relation sign. It lowers to one ordinary `formula` object holding a single
 * `aligned` block, plus a `SET_TEXT` per later row. Rows not yet shown are written as `\phantom{...}`,
 * so the table has its final height and column widths from the first frame and nothing jumps.
 * No opcode, object type, capability beyond `math`, or runtime state is involved: a seek replays the
 * same events, so every step is a pure function of the tick.
 */
import type { SourceEvent } from './source.js';

/** Hard bounds: the lesson data is untrusted. */
export const DERIVATION_LIMITS = Object.freeze({ rows: 12, partChars: 160, totalChars: 1200 });

/** Relation signs a row may use between its two sides. Fixed TeX tokens, never author-supplied markup. */
export const DERIVATION_RELATIONS: Readonly<Record<string, string>> = Object.freeze({
  '=': '=', '<': '<', '>': '>', '<=': '\\le', '>=': '\\ge', '~': '\\approx', '=>': '\\Rightarrow', '<=>': '\\Leftrightarrow',
});

/** TeX the row structure owns: authors supply the two sides only, so these may not appear inside them. */
const FORBIDDEN = /&|\\\\|\\(?:begin|end|phantom|hphantom|vphantom|href|url|html[A-Za-z]*|def|gdef|edef|xdef|let|newcommand|renewcommand|providecommand|input|include|verb|write|catcode|csname|expandafter|aligned|align)\b/;

export interface DerivationRefusal { message: string }

/** The rows as `[lhs, relationToken, rhs]`, validated; or the reason the construct was refused. */
function parseRows(rows: unknown): { rows: [string, string, string][] } | DerivationRefusal {
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > DERIVATION_LIMITS.rows) {
    return { message: `a derivation needs 2 to ${DERIVATION_LIMITS.rows} rows` };
  }
  const out: [string, string, string][] = [];
  let total = 0;
  for (const [i, row] of rows.entries()) {
    if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3) || row.some((part) => typeof part !== 'string')) {
      return { message: `row ${i + 1} must be [left, right] or [left, relation, right], all strings` };
    }
    const [left, relOrRight, maybeRight] = row as string[];
    const relation = row.length === 3 ? relOrRight! : '=';
    const right = row.length === 3 ? maybeRight! : relOrRight!;
    const token = Object.hasOwn(DERIVATION_RELATIONS, relation) ? DERIVATION_RELATIONS[relation]! : undefined;
    if (token === undefined) return { message: `row ${i + 1}: relation "${relation}" is not one of ${Object.keys(DERIVATION_RELATIONS).join(' ')}` };
    for (const part of [left!, right]) {
      if (part.length > DERIVATION_LIMITS.partChars) return { message: `row ${i + 1}: a side is ${part.length} characters; the limit is ${DERIVATION_LIMITS.partChars}` };
      if (FORBIDDEN.test(part)) return { message: `row ${i + 1}: a side may not contain a row break, an alignment marker, a phantom, a macro definition or an include` };
      total += part.length;
    }
    if (right.trim() === '') return { message: `row ${i + 1}: the right-hand side is empty` };
    out.push([left!, token, right]);
  }
  if (total > DERIVATION_LIMITS.totalChars) return { message: `the derivation is ${total} characters; the limit is ${DERIVATION_LIMITS.totalChars}` };
  return { rows: out };
}

/** The TeX source showing the first `shown` rows, with the rest invisible but still taking their space. */
export function derivationSource(rows: readonly [string, string, string][], shown: number): string {
  const lines = rows.map(([left, relation, right], i) => {
    if (i < shown) return `${left} &${relation} ${right}`;
    return `\\phantom{${left || 'x'}} &\\phantom{${relation} ${right}}`;
  });
  return `\\begin{aligned}\n${lines.join(' \\\\\n')}\n\\end{aligned}`;
}

/**
 * Expand one `DERIVATION` source event. `tick` shows row 1 (the object is added then); `at[i]` is the
 * tick row i+2 appears. The caller sorts the result into the scene by tick.
 */
export function expandDerivation(e: SourceEvent): { events: SourceEvent[] } | DerivationRefusal {
  const id = e['id'];
  const at = e['at'];
  const parsed = parseRows(e['rows']);
  if ('message' in parsed) return parsed;
  if (typeof id !== 'string') return { message: 'id must be a string' };
  if (!Array.isArray(at) || at.length !== parsed.rows.length - 1) return { message: `"at" needs ${parsed.rows.length - 1} ticks, one for each row after the first` };
  let previous = e.tick;
  for (const t of at) {
    if (typeof t !== 'number' || !Number.isInteger(t) || t <= previous) return { message: '"at" ticks must be whole numbers, increasing, and after the derivation\'s own tick' };
    previous = t;
  }
  const region = typeof e['region'] === 'number' ? e['region'] : 3;
  const order = typeof e['order'] === 'number' ? e['order'] : 0;
  const events: SourceEvent[] = [
    { tick: e.tick, op: 'ADD', id, kind: 'formula', geom: [region, order, derivationSource(parsed.rows, 1)], style: {} },
    ...(at as number[]).map((tick, i): SourceEvent => ({ tick, op: 'SET_TEXT', id, text: derivationSource(parsed.rows, i + 2) })),
  ];
  return { events };
}
