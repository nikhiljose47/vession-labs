import { hasLoneSurrogate, type Diagnostic } from '@vession/protocol';

/** Source size cap before normalization (spec 03 section 2 step 1). */
export const MAX_SOURCE_BYTES = 10_000_000;
/** Deep enough for any lesson (geometry and 16-level expressions), shallow enough to stop abuse. */
export const MAX_JSON_DEPTH = 128;

/** Keys that could reach an object prototype if later merged or assigned. Always rejected. */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface JsonParseResult {
  value?: unknown;
  diagnostics: Diagnostic[];
}

/** UTF-8 byte length of a string, without allocating the encoded bytes. */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

const escapePointer = (key: string): string => key.replace(/~/g, '~0').replace(/\//g, '~1');

class SyntaxFailure extends Error {
  constructor(readonly offset: number, message: string) { super(message); }
}

/**
 * Strict, bounded JSON (RFC 8259) for untrusted authoring source.
 *
 * Unlike JSON.parse it rejects duplicate keys (reporting every one), prototype-polluting
 * keys, lone surrogates and integers outside the safe range, and it enforces size and depth
 * caps. Syntax errors stop parsing and report line and column.
 */
export function parseStrictJson(text: string): JsonParseResult {
  if (text.length > MAX_SOURCE_BYTES || utf8Length(text) > MAX_SOURCE_BYTES) {
    return { diagnostics: [{ code: 'LIMIT_EXCEEDED', severity: 'error', path: '', message: `source exceeds ${MAX_SOURCE_BYTES} bytes` }] };
  }
  const parser = new Parser(text);
  try {
    const value = parser.document();
    return parser.diagnostics.length > 0 ? { diagnostics: parser.diagnostics } : { value, diagnostics: [] };
  } catch (e) {
    if (!(e instanceof SyntaxFailure)) throw e;
    const { line, column } = lineColumn(text, e.offset);
    return {
      diagnostics: [...parser.diagnostics, {
        code: 'SCHEMA_INVALID', severity: 'error', path: `@${e.offset}`,
        message: `invalid JSON: ${e.message} (line ${line}, column ${column})`,
      }],
    };
  }
}

function lineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 0x0a) { line++; lineStart = i + 1; }
  }
  return { line, column: offset - lineStart + 1 };
}

const NUMBER_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

class Parser {
  readonly diagnostics: Diagnostic[] = [];
  private pos = 0;
  private depth = 0;

  constructor(private readonly text: string) {}

  document(): unknown {
    if (this.text.charCodeAt(0) === 0xfeff) this.pos = 1; // RFC 8259 permits ignoring a BOM
    const value = this.value('');
    this.ws();
    if (this.pos !== this.text.length) this.fail('unexpected content after the JSON value');
    return value;
  }

  private fail(message: string, at = this.pos): never {
    throw new SyntaxFailure(at, message);
  }

  private ws(): void {
    for (;;) {
      const c = this.text.charCodeAt(this.pos);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) this.pos++;
      else return;
    }
  }

  private value(path: string): unknown {
    this.ws();
    const c = this.text[this.pos];
    switch (c) {
      case '{': return this.object(path);
      case '[': return this.array(path);
      case '"': return this.string(path);
      case 't': return this.literal('true', true);
      case 'f': return this.literal('false', false);
      case 'n': return this.literal('null', null);
      default:
        if (c === '-' || (c !== undefined && c >= '0' && c <= '9')) return this.number();
        return this.fail(c === undefined ? 'unexpected end of input' : `unexpected character ${JSON.stringify(c)}`);
    }
  }

  private literal<T>(word: string, value: T): T {
    if (this.text.startsWith(word, this.pos)) {
      this.pos += word.length;
      return value;
    }
    return this.fail('invalid literal');
  }

  private enter(): void {
    if (++this.depth > MAX_JSON_DEPTH) this.fail(`nesting deeper than ${MAX_JSON_DEPTH} levels`);
  }

  private object(path: string): Record<string, unknown> {
    this.enter();
    this.pos++; // {
    const out: Record<string, unknown> = {};
    const seen = new Set<string>();
    this.ws();
    if (this.text[this.pos] === '}') { this.pos++; this.depth--; return out; }
    for (;;) {
      this.ws();
      if (this.text[this.pos] !== '"') this.fail('expected a quoted property name');
      const keyAt = this.pos;
      const key = this.string(path);
      const childPath = `${path}/${escapePointer(key)}`;
      this.ws();
      if (this.text[this.pos] !== ':') this.fail('expected ":" after property name');
      this.pos++;
      const v = this.value(childPath);
      if (FORBIDDEN_KEYS.has(key)) {
        this.diagnostics.push({ code: 'SCHEMA_INVALID', severity: 'error', path: childPath, message: `forbidden property name "${key}"` });
      } else if (seen.has(key)) {
        this.diagnostics.push({ code: 'SCHEMA_INVALID', severity: 'error', path: childPath, message: `duplicate property "${key}" (offset ${keyAt})` });
      } else {
        seen.add(key);
        out[key] = v;
      }
      this.ws();
      const sep = this.text[this.pos];
      if (sep === ',') { this.pos++; continue; }
      if (sep === '}') { this.pos++; this.depth--; return out; }
      this.fail('expected "," or "}" in object');
    }
  }

  private array(path: string): unknown[] {
    this.enter();
    this.pos++; // [
    const out: unknown[] = [];
    this.ws();
    if (this.text[this.pos] === ']') { this.pos++; this.depth--; return out; }
    for (;;) {
      out.push(this.value(`${path}/${out.length}`));
      this.ws();
      const sep = this.text[this.pos];
      if (sep === ',') { this.pos++; continue; }
      if (sep === ']') { this.pos++; this.depth--; return out; }
      this.fail('expected "," or "]" in array');
    }
  }

  private string(path: string): string {
    const start = this.pos;
    this.pos++; // opening quote
    let out = '';
    let runStart = this.pos;
    for (;;) {
      if (this.pos >= this.text.length) this.fail('unterminated string', start);
      const c = this.text.charCodeAt(this.pos);
      if (c === 0x22) { // closing quote
        out += this.text.slice(runStart, this.pos);
        this.pos++;
        break;
      }
      if (c < 0x20) this.fail('unescaped control character in string');
      if (c === 0x5c) { // backslash
        out += this.text.slice(runStart, this.pos);
        out += this.escape();
        runStart = this.pos;
        continue;
      }
      this.pos++;
    }
    if (hasLoneSurrogate(out)) {
      this.diagnostics.push({ code: 'SCHEMA_INVALID', severity: 'error', path: path || '/', message: 'string contains a lone UTF-16 surrogate and is not valid UTF-8' });
    }
    return out;
  }

  private escape(): string {
    const e = this.text[this.pos + 1];
    this.pos += 2;
    switch (e) {
      case '"': return '"';
      case '\\': return '\\';
      case '/': return '/';
      case 'b': return '\b';
      case 'f': return '\f';
      case 'n': return '\n';
      case 'r': return '\r';
      case 't': return '\t';
      case 'u': {
        const hex = this.text.slice(this.pos, this.pos + 4);
        if (!/^[0-9A-Fa-f]{4}$/.test(hex)) this.fail('invalid \\u escape', this.pos - 2);
        this.pos += 4;
        return String.fromCharCode(parseInt(hex, 16));
      }
      default:
        return this.fail('invalid escape sequence', this.pos - 2);
    }
  }

  private number(): number {
    NUMBER_RE.lastIndex = this.pos;
    const m = NUMBER_RE.exec(this.text);
    if (!m) return this.fail('invalid number');
    const literal = m[0];
    this.pos += literal.length;
    const value = Number(literal);
    if (!Number.isFinite(value)) this.fail('number is out of range', this.pos - literal.length);
    const integral = !/[.eE]/.test(literal);
    if (integral && !Number.isSafeInteger(value)) this.fail('integer is outside the safe range', this.pos - literal.length);
    return value === 0 ? 0 : value; // normalise -0
  }
}
