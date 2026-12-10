import {
  AssetKind, isCapability, MANDATORY_CAPABILITIES, PROTOCOL_MAJOR, PROTOCOL_MINOR,
  type Diagnostic, type ErrorCode, type IrAsset, type IrLesson,
} from '@vession/protocol';
import { toHex } from './integrity.js';

const VALID_ASSET_KINDS: ReadonlySet<number> = new Set(Object.values(AssetKind));

/** One separately delivered asset (spec 06 section 3). */
export interface ManifestAsset {
  id: number;
  kind: number;
  url: string;
  sha256: string;
  sizeBytes: number;
  mime: string;
  width: number;
  height: number;
  durationTicks: number;
}

/**
 * The trusted description of one lesson revision (spec 06 section 3). It binds the lesson id,
 * revision, protocol, capabilities, URL, canonical size and SHA-256, and every asset by hash.
 */
export interface LessonManifest {
  manifestVersion: 1;
  lessonId: string;
  revision: number;
  protocol: { major: number; minor: number };
  requiredCapabilities: string[];
  canonical: { url: string; sha256: string; sizeBytes: number };
  /** Measured transfer sizes at fixed settings; informative only, never trusted for decoding. */
  transport: { gzipBytes?: number; brBytes?: number };
  optionalCapabilities: string[];
  assets: ManifestAsset[];
  durationTicks: number;
}

export interface BuildManifestInput {
  lesson: IrLesson;
  canonicalSha256: string;
  canonicalBytes: number;
  url: string;
  assetUrl: (asset: IrAsset, sha256Hex: string) => string;
  transport?: { gzipBytes?: number; brBytes?: number };
  optionalCapabilities?: string[];
}

/** Build a manifest from a validated lesson. Field order is fixed so output is deterministic. */
export function buildManifest(input: BuildManifestInput): LessonManifest {
  const { lesson } = input;
  const m = lesson.metadata;
  return {
    manifestVersion: 1,
    lessonId: m.lessonId,
    revision: m.revision,
    protocol: { major: PROTOCOL_MAJOR, minor: PROTOCOL_MINOR },
    requiredCapabilities: [...m.requiredCapabilities],
    canonical: { url: input.url, sha256: input.canonicalSha256, sizeBytes: input.canonicalBytes },
    transport: { ...input.transport },
    optionalCapabilities: [...(input.optionalCapabilities ?? [])].sort(),
    assets: lesson.assets.map((a) => {
      const hash = toHex(a.sha256);
      return {
        id: a.id, kind: a.kind, url: input.assetUrl(a, hash), sha256: hash, sizeBytes: a.sizeBytes,
        mime: lesson.strings[a.mimeStringId] ?? '', width: a.width, height: a.height, durationTicks: a.durationTicks,
      };
    }),
    durationTicks: m.durationTicks,
  };
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * URL policy (spec 06 section 3): same-origin absolute paths, or HTTPS; plain HTTP only for
 * localhost development. Rejects protocol-relative `//host` and every other scheme.
 */
export function isApprovedUrl(url: string): boolean {
  if (url.startsWith('/') && !url.startsWith('//')) return !/[\s\\]/.test(url);
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.username || parsed.password) return false;
  if (parsed.protocol === 'https:') return true;
  return parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname);
}

const SHA256_RE = /^[0-9a-f]{64}$/;
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Strict structural validation of untrusted manifest JSON, with JSON-pointer paths. */
export function validateManifest(value: unknown): Diagnostic[] {
  const out: Diagnostic[] = [];
  const err = (code: ErrorCode, path: string, message: string) => out.push({ code, severity: 'error', path, message });
  const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isPosInt = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
  const isNonNegInt = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
  const only = (o: Record<string, unknown>, path: string, keys: readonly string[], required: readonly string[] = keys) => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) err('SCHEMA_INVALID', `${path}/${k}`, `unknown field "${k}"`);
    for (const k of required) if (!(k in o)) err('SCHEMA_INVALID', `${path}/${k}`, `missing required field "${k}"`);
  };
  const url = (v: unknown, path: string) => {
    if (typeof v !== 'string' || !isApprovedUrl(v)) err('SCHEMA_INVALID', path, 'URL must be a same-origin path or HTTPS (HTTP only for localhost)');
  };
  const hash = (v: unknown, path: string) => {
    if (typeof v !== 'string' || !SHA256_RE.test(v)) err('SCHEMA_INVALID', path, 'sha256 must be 64 lowercase hex characters');
  };
  const caps = (v: unknown, path: string): string[] => {
    if (!Array.isArray(v) || v.some((c) => typeof c !== 'string')) { err('SCHEMA_INVALID', path, 'must be an array of capability names'); return []; }
    v.forEach((c: string, i) => {
      if (!isCapability(c)) err('UNSUPPORTED_CAPABILITY', `${path}/${i}`, `unknown capability ${c}`);
      if (i > 0 && (v[i - 1] as string) >= c) err('SCHEMA_INVALID', path, 'capabilities must be sorted and unique');
    });
    return v as string[];
  };

  if (!isObj(value)) return [{ code: 'SCHEMA_INVALID', severity: 'error', path: '', message: 'manifest must be a JSON object' }];
  only(value, '', ['manifestVersion', 'lessonId', 'revision', 'protocol', 'requiredCapabilities', 'canonical', 'transport', 'optionalCapabilities', 'assets', 'durationTicks']);
  if (value['manifestVersion'] !== 1) err('UNSUPPORTED_VERSION', '/manifestVersion', 'only manifestVersion 1 is supported');
  if (typeof value['lessonId'] !== 'string' || !SLUG_RE.test(value['lessonId'])) err('SCHEMA_INVALID', '/lessonId', 'lessonId must be an ASCII slug');
  if (!isPosInt(value['revision'])) err('SCHEMA_INVALID', '/revision', 'revision must be a positive integer');
  if (!isNonNegInt(value['durationTicks'])) err('SCHEMA_INVALID', '/durationTicks', 'durationTicks must be a non-negative integer');

  const protocol = value['protocol'];
  if (!isObj(protocol)) err('SCHEMA_INVALID', '/protocol', 'protocol must be an object');
  else {
    only(protocol, '/protocol', ['major', 'minor']);
    if (!isNonNegInt(protocol['major']) || !isNonNegInt(protocol['minor'])) err('SCHEMA_INVALID', '/protocol', 'protocol version must be integers');
  }

  const required = caps(value['requiredCapabilities'], '/requiredCapabilities');
  for (const c of MANDATORY_CAPABILITIES) if (!required.includes(c)) err('UNSUPPORTED_CAPABILITY', '/requiredCapabilities', `missing mandatory capability ${c}`);
  const optional = caps(value['optionalCapabilities'], '/optionalCapabilities');
  for (const c of optional) if (required.includes(c)) err('SCHEMA_INVALID', '/optionalCapabilities', `${c} cannot be both required and optional`);

  const canonical = value['canonical'];
  if (!isObj(canonical)) err('SCHEMA_INVALID', '/canonical', 'canonical must be an object');
  else {
    only(canonical, '/canonical', ['url', 'sha256', 'sizeBytes']);
    url(canonical['url'], '/canonical/url');
    hash(canonical['sha256'], '/canonical/sha256');
    if (!isPosInt(canonical['sizeBytes'])) err('SCHEMA_INVALID', '/canonical/sizeBytes', 'sizeBytes must be a positive integer');
  }

  const transport = value['transport'];
  if (!isObj(transport)) err('SCHEMA_INVALID', '/transport', 'transport must be an object');
  else {
    only(transport, '/transport', ['gzipBytes', 'brBytes'], []);
    for (const k of ['gzipBytes', 'brBytes']) if (k in transport && !isPosInt(transport[k])) err('SCHEMA_INVALID', `/transport/${k}`, `${k} must be a positive integer`);
  }

  const assets = value['assets'];
  if (!Array.isArray(assets)) err('SCHEMA_INVALID', '/assets', 'assets must be an array');
  else {
    const ids = new Set<unknown>();
    assets.forEach((a, i) => {
      const p = `/assets/${i}`;
      if (!isObj(a)) return err('SCHEMA_INVALID', p, 'asset must be an object');
      only(a, p, ['id', 'kind', 'url', 'sha256', 'sizeBytes', 'mime', 'width', 'height', 'durationTicks']);
      if (!isPosInt(a['id']) || ids.has(a['id'])) err('SCHEMA_INVALID', `${p}/id`, 'asset id must be a unique positive integer');
      ids.add(a['id']);
      if (!VALID_ASSET_KINDS.has(a['kind'] as number)) err('SCHEMA_INVALID', `${p}/kind`, 'asset kind must be 1..9');
      url(a['url'], `${p}/url`);
      hash(a['sha256'], `${p}/sha256`);
      if (!isPosInt(a['sizeBytes'])) err('SCHEMA_INVALID', `${p}/sizeBytes`, 'sizeBytes must be a positive integer');
      if (typeof a['mime'] !== 'string' || a['mime'] === '') err('SCHEMA_INVALID', `${p}/mime`, 'mime must be a non-empty string');
      for (const k of ['width', 'height', 'durationTicks']) if (!isNonNegInt(a[k])) err('SCHEMA_INVALID', `${p}/${k}`, `${k} must be a non-negative integer`);
    });
  }
  return out;
}

/**
 * Check a structurally valid manifest against the lesson it describes (spec 06 section 3:
 * "manifest validates against payload IDs, kinds, expected sizes and capabilities").
 */
export function checkManifestAgainstLesson(manifest: LessonManifest, lesson: IrLesson, canonicalSha256: string, canonicalBytes: number): Diagnostic[] {
  const out: Diagnostic[] = [];
  const err = (code: ErrorCode, path: string, message: string) => out.push({ code, severity: 'error', path, message });
  const m = lesson.metadata;

  if (manifest.canonical.sizeBytes !== canonicalBytes) err('INTEGRITY_MISMATCH', '/canonical/sizeBytes', `lesson is ${canonicalBytes} bytes, manifest says ${manifest.canonical.sizeBytes}`);
  if (manifest.canonical.sha256 !== canonicalSha256) err('INTEGRITY_MISMATCH', '/canonical/sha256', 'lesson bytes do not match the manifest SHA-256');
  if (manifest.lessonId !== m.lessonId) err('SCHEMA_INVALID', '/lessonId', `manifest names "${manifest.lessonId}", lesson is "${m.lessonId}"`);
  if (manifest.revision !== m.revision) err('SCHEMA_INVALID', '/revision', `manifest revision ${manifest.revision}, lesson revision ${m.revision}`);
  if (manifest.durationTicks !== m.durationTicks) err('SCHEMA_INVALID', '/durationTicks', `manifest ${manifest.durationTicks} ticks, lesson ${m.durationTicks}`);
  if (manifest.protocol.major !== PROTOCOL_MAJOR || manifest.protocol.minor !== PROTOCOL_MINOR) {
    err('UNSUPPORTED_VERSION', '/protocol', `manifest protocol ${manifest.protocol.major}.${manifest.protocol.minor} does not match the lesson's ${PROTOCOL_MAJOR}.${PROTOCOL_MINOR}`);
  }
  if (manifest.requiredCapabilities.join(',') !== m.requiredCapabilities.join(',')) {
    err('UNSUPPORTED_CAPABILITY', '/requiredCapabilities', `manifest [${manifest.requiredCapabilities.join(', ')}] differs from lesson [${m.requiredCapabilities.join(', ')}]`);
  }

  const byId = new Map(manifest.assets.map((a, i) => [a.id, { a, i }] as const));
  for (const asset of lesson.assets) {
    const entry = byId.get(asset.id);
    if (!entry) { err('ASSET_MISSING', '/assets', `lesson asset ${asset.id} has no manifest entry`); continue; }
    const { a, i } = entry;
    const p = `/assets/${i}`;
    if (a.kind !== asset.kind) err('SCHEMA_INVALID', `${p}/kind`, `kind ${a.kind} differs from lesson kind ${asset.kind}`);
    if (a.sha256 !== toHex(asset.sha256)) err('INTEGRITY_MISMATCH', `${p}/sha256`, 'asset hash differs from the lesson descriptor');
    if (a.sizeBytes !== asset.sizeBytes) err('INTEGRITY_MISMATCH', `${p}/sizeBytes`, 'asset size differs from the lesson descriptor');
    if (a.mime !== lesson.strings[asset.mimeStringId]) err('SCHEMA_INVALID', `${p}/mime`, 'asset MIME type differs from the lesson descriptor');
    for (const k of ['width', 'height', 'durationTicks'] as const) {
      if (a[k] !== asset[k]) err('SCHEMA_INVALID', `${p}/${k}`, `${k} differs from the lesson descriptor`);
    }
    byId.delete(asset.id);
  }
  for (const { i } of byId.values()) err('SCHEMA_INVALID', `/assets/${i}`, 'manifest lists an asset the lesson does not use');
  return out;
}
