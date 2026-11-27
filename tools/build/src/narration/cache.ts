import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256Of } from './script.js';
import { AudioError, MAX_BUDGET_INR, DEFAULT_BUDGET_INR } from './types.js';
import { DEFAULT_PROCESSING, encode, ENCODINGS, RECIPE_VERSION, type Encoded, type Processing } from './media.js';
import type { AudioFormat, SynthesizeInput, SynthesizeOutput, TtsProvider } from './types.js';

export function writeAtomic(path: string, data: Uint8Array | string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  try { writeFileSync(tmp, data); renameSync(tmp, path); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

const readJson = <T>(path: string): T | undefined => {
  try { return JSON.parse(readFileSync(path, 'utf8')) as T; } catch { return undefined; }
};

/** Immutable content write: never replaces differing bytes at an existing hash. */
function putContent(path: string, bytes: Uint8Array, hash: string): void {
  if (existsSync(path) && sha256Of(new Uint8Array(readFileSync(path))) === hash) return;
  writeAtomic(path, bytes);
}

export class AudioCache {
  readonly requests: string; readonly raw: string; readonly media: string; readonly encodings: string; readonly usage: string; readonly tmp: string;

  constructor(readonly root: string) {
    this.requests = join(root, 'cache', 'requests'); this.raw = join(root, 'cache', 'raw');
    this.media = join(root, 'cache', 'media'); this.encodings = join(root, 'cache', 'encodings');
    this.usage = join(root, 'usage'); this.tmp = join(root, 'cache', 'tmp');
    for (const d of [this.requests, this.raw, this.media, this.encodings, this.usage, this.tmp]) mkdirSync(d, { recursive: true });
  }

  requestKey(provider: TtsProvider, input: SynthesizeInput): string {
    return sha256Of(JSON.stringify({ provider: provider.name, model: provider.model, locale: input.locale, voice: input.voice, pace: input.pace, text: input.text, output: { codec: 'wav', rate: 24000 } }));
  }

  /** Raw bytes for a request key if cached and intact. */
  getRaw(key: string): { bytes: Uint8Array; hash: string; requestId?: string } | undefined {
    const entry = readJson<{ rawHash: string; requestId?: string }>(join(this.requests, `${key}.json`));
    if (!entry) return undefined;
    try {
      const bytes = new Uint8Array(readFileSync(join(this.raw, entry.rawHash)));
      if (sha256Of(bytes) !== entry.rawHash) return undefined;
      return { bytes, hash: entry.rawHash, ...(entry.requestId ? { requestId: entry.requestId } : {}) };
    } catch { return undefined; }
  }

  putRaw(key: string | null, out: SynthesizeOutput | { bytes: Uint8Array }): string {
    const hash = sha256Of(out.bytes);
    putContent(join(this.raw, hash), out.bytes, hash);
    const requestId = 'requestId' in out ? out.requestId : undefined;
    if (key) writeAtomic(join(this.requests, `${key}.json`), JSON.stringify({ rawHash: hash, ...(requestId ? { requestId } : {}) }));
    return hash;
  }

  /** Encode raw audio (cached by raw hash + recipe); returns media bytes and metadata. */
  encodeCached(rawHash: string, rawBytes: Uint8Array, format: AudioFormat, speed = 1, processing: Processing = DEFAULT_PROCESSING): Encoded & { hash: string } {
    const spec = ENCODINGS[format];
    const key = sha256Of(JSON.stringify({ rawHash, format, bitrate: spec.bitrate, rate: spec.sampleRate, ch: spec.channels, recipe: RECIPE_VERSION, processing, ...(speed !== 1 ? { speed } : {}) }));
    const entryPath = join(this.encodings, `${key}.json`);
    const entry = readJson<{ mediaHash: string; durationSeconds: number; durationTicks: number }>(entryPath);
    if (entry) {
      try {
        const bytes = new Uint8Array(readFileSync(join(this.media, entry.mediaHash)));
        if (sha256Of(bytes) === entry.mediaHash) return { bytes, mime: spec.mime, ext: spec.ext, durationSeconds: entry.durationSeconds, durationTicks: entry.durationTicks, hash: entry.mediaHash };
      } catch { /* a corrupt or missing entry is a miss */ }
    }
    const enc = encode(rawBytes, format, this.tmp, speed, processing);
    const hash = sha256Of(enc.bytes);
    putContent(join(this.media, hash), enc.bytes, hash);
    writeAtomic(entryPath, JSON.stringify({ mediaHash: hash, durationSeconds: enc.durationSeconds, durationTicks: enc.durationTicks }));
    return { ...enc, hash };
  }
}

/* ------------------------------------------------------------------ budget */

export interface Ledger { month: string; reservedInr: number; requests: number }

export function budgetCap(value: string | undefined): number {
  if (value === undefined) return DEFAULT_BUDGET_INR;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_BUDGET_INR) throw new AudioError(`--budget-inr must be a number above 0 and at most ${MAX_BUDGET_INR}`);
  return n;
}

/** Conservative local estimate, not billing. Rate and tax margin are overridable via environment. */
export function costInr(chars: number): number {
  const rate = Number(process.env['VESSION_TTS_RATE_INR_PER_1K'] ?? 2);
  const margin = Number(process.env['VESSION_TTS_TAX_MARGIN'] ?? 0.18);
  if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(margin) || margin < 0) throw new AudioError('invalid VESSION_TTS_RATE_INR_PER_1K or VESSION_TTS_TAX_MARGIN');
  return (chars / 1000) * rate * (1 + margin);
}

export class UsageLedger {
  private readonly path: string;
  private readonly lock: string;
  private held = false;
  readonly month: string;

  constructor(cache: AudioCache, now = new Date()) {
    this.month = now.toISOString().slice(0, 7);
    this.path = join(cache.usage, `${this.month}.json`);
    this.lock = join(cache.usage, '.lock');
  }

  /** Single writer; a second concurrent process is rejected. */
  acquire(): void {
    try { closeSync(openSync(this.lock, 'wx')); this.held = true; } catch {
      throw new AudioError(`another audio process holds ${this.lock}; if none is running, delete that file`);
    }
  }
  release(): void { if (this.held) { rmSync(this.lock, { force: true }); this.held = false; } }

  read(): Ledger { return readJson<Ledger>(this.path) ?? { month: this.month, reservedInr: 0, requests: 0 }; }

  remaining(cap: number): number { return cap - this.read().reservedInr; }

  /** Reserve before the request; reservations are never refunded automatically. */
  reserve(amount: number, cap: number): void {
    const l = this.read();
    if (l.reservedInr + amount > cap) throw new AudioError(`estimated spend would exceed the local ₹${cap} monthly cap (already reserved ₹${l.reservedInr.toFixed(2)}); this is a local estimate, not account billing`);
    writeAtomic(this.path, JSON.stringify({ ...l, reservedInr: l.reservedInr + amount, requests: l.requests + 1 }));
  }
}
