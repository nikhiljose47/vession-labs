import { readFileSync } from 'node:fs';
import { parseStrictJson } from '@vession/authoring';
import {
  buildManifest, checkManifestAgainstLesson, CODEC_NAMES, CompressionCodec, decodeLessonStrict, encodeVespack,
  isApprovedUrl, parseVespack, unpackVespack, validateManifest, type LessonManifest,
} from '@vession/codec';
import { LIMITS, VessionError, type IrLesson } from '@vession/protocol';
import { createHash } from 'node:crypto';
import { ContentError, readLessonBytes, sha256Hex, UsageError, writeFileAtomic } from './files.js';
import { formatDiagnostic } from './format.js';
import { emit, ExitCode, ratio, statusOf, type CommandOptions, type Io } from './output.js';
import { brotli, gzip, MEASURE, PACK, zlibDecompress } from './zlib.js';

const CODECS: Readonly<Record<string, number>> = { none: CompressionCodec.NONE, gzip: CompressionCodec.GZIP, br: CompressionCodec.BROTLI };

const DEFAULT_BASE_URL = '/vessions';

/** Immutable, revision-scoped URLs (spec 06 section 3); assets are addressed by content hash. */
function urlsFor(lesson: IrLesson, base: string) {
  const root = `${base.replace(/\/+$/, '')}/${lesson.metadata.lessonId}/r${lesson.metadata.revision}`;
  return { lesson: `${root}/lesson.ves`, asset: (hash: string) => `${root}/assets/${hash}` };
}

/** Build, validate and atomically write a manifest for compiled bytes. */
export function writeManifestFor(lesson: IrLesson, bytes: Uint8Array, path: string, opts: CommandOptions): LessonManifest {
  const base = opts.baseUrl ?? DEFAULT_BASE_URL;
  const urls = urlsFor(lesson, base);
  if (!isApprovedUrl(urls.lesson)) throw new UsageError(`--base-url "${base}" must be a same-origin path or HTTPS (HTTP only for localhost)`);
  const optional = (opts.optional ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const manifest = buildManifest({
    lesson, canonicalSha256: sha256Hex(bytes), canonicalBytes: bytes.length, url: urls.lesson,
    assetUrl: (_asset, hash) => urls.asset(hash),
    transport: { gzipBytes: gzip(bytes, MEASURE.gzipLevel).length, brBytes: brotli(bytes, MEASURE.brotliOffline).length },
    optionalCapabilities: optional,
  });
  const problems = validateManifest(JSON.parse(JSON.stringify(manifest)));
  if (problems.length > 0) throw new UsageError(`cannot write manifest: ${problems.map(formatDiagnostic).join('; ')}`);
  writeFileAtomic(path, new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`));
  return manifest;
}

/** Package a valid compiled lesson as an offline `.vespack` (spec 03 section 3). */
export function compressCommand(file: string, opts: CommandOptions, io: Io): number {
  const codecName = opts.codec ?? 'br';
  const codec = CODECS[codecName];
  if (codec === undefined) throw new UsageError(`--codec must be one of none, gzip, br (got "${codecName}")`);
  const bytes = readLessonBytes(file);
  try {
    decodeLessonStrict(bytes); // only package lessons that are valid
  } catch (e) {
    if (e instanceof VessionError) throw new ContentError(e.code, `${file} is not a valid lesson: ${e.message}`);
    throw e;
  }
  const payload = codec === CompressionCodec.GZIP ? gzip(bytes, PACK.gzipLevel)
    : codec === CompressionCodec.BROTLI ? brotli(bytes, PACK.brotliQuality) : bytes;
  const packed = encodeVespack({ codec, decodedLength: bytes.length, sha256: new Uint8Array(createHash('sha256').update(bytes).digest()), payload });
  const output = opts.out ?? `${file.replace(/\.ves$/i, '')}.vespack`;
  if (output === file) throw new UsageError('refusing to overwrite the input; pass --out');
  writeFileAtomic(output, packed);
  emit(io, opts.json, { input: file, output, codec: codecName, canonicalBytes: bytes.length, packedBytes: packed.length, sha256: sha256Hex(bytes) }, [
    `packed ${file} -> ${output}`,
    `  codec        ${codecName}${codec === CompressionCodec.NONE ? '' : codec === CompressionCodec.GZIP ? ` (level ${PACK.gzipLevel})` : ` (quality ${PACK.brotliQuality})`}`,
    `  size         ${bytes.length} canonical -> ${packed.length} packed (${ratio(packed.length, bytes.length)}, including a ${packed.length - payload.length}-byte header)`,
    `  sha256       ${sha256Hex(bytes)} (canonical, stored in the envelope)`,
  ]);
  return ExitCode.OK;
}

/** Unpack a `.vespack`: bounded decompression, exact length, SHA-256, then full lesson validation. */
export async function unpackCommand(file: string, opts: CommandOptions, io: Io): Promise<number> {
  let raw: Uint8Array;
  try {
    raw = new Uint8Array(readFileSync(file));
  } catch (e) {
    throw new UsageError(`cannot read ${file}: ${(e as NodeJS.ErrnoException).code ?? 'error'}`);
  }
  let canonical: Uint8Array;
  let codecName: string;
  try {
    codecName = CODEC_NAMES[parseVespack(raw).codec] ?? '?';
    canonical = await unpackVespack(raw, { decompress: zlibDecompress });
    decodeLessonStrict(canonical);
  } catch (e) {
    if (e instanceof VessionError) throw new ContentError(e.code, e.message);
    throw e;
  }
  const output = opts.out ?? `${file.replace(/\.vespack$/i, '')}.ves`;
  if (output === file) throw new UsageError('refusing to overwrite the input; pass --out');
  writeFileAtomic(output, canonical);
  emit(io, opts.json, { input: file, output, codec: codecName, canonicalBytes: canonical.length, sha256: sha256Hex(canonical), verified: true }, [
    `unpacked ${file} -> ${output}`,
    `  codec        ${codecName}`,
    `  canonical    ${canonical.length} bytes  sha256 ${sha256Hex(canonical)}`,
    '  verified     length, SHA-256 and lesson validity',
  ]);
  return ExitCode.OK;
}

/** Check a manifest's structure and URL policy, then match it against the lesson bytes. */
export function verifyManifestCommand(file: string, opts: CommandOptions, io: Io): number {
  if (opts.lesson === undefined) throw new UsageError('verify-manifest needs --lesson <lesson.ves>');
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    throw new UsageError(`cannot read ${file}: ${(e as NodeJS.ErrnoException).code ?? 'error'}`);
  }
  if (text.length > LIMITS.maxRawLessonBytes) throw new ContentError('LIMIT_EXCEEDED', `${file} is too large to be a manifest`);
  const parsed = parseStrictJson(text);
  const structural = parsed.diagnostics.length > 0 ? parsed.diagnostics : validateManifest(parsed.value);
  let diagnostics = structural;
  if (structural.length === 0) {
    const bytes = readLessonBytes(opts.lesson);
    try {
      const lesson = decodeLessonStrict(bytes);
      diagnostics = checkManifestAgainstLesson(parsed.value as LessonManifest, lesson, sha256Hex(bytes), bytes.length);
    } catch (e) {
      if (!(e instanceof VessionError)) throw e;
      diagnostics = [{ code: e.code, severity: 'error', path: e.path, message: `lesson: ${e.message}` }];
    }
  }
  const ok = diagnostics.length === 0;
  emit(io, opts.json, { manifest: file, lesson: opts.lesson, valid: ok, diagnostics }, [
    `${file}: ${ok ? 'valid, and matches' : 'INVALID for'} ${opts.lesson}`,
    ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`),
  ]);
  return statusOf(diagnostics);
}
