import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { goldenPath, readGoldenIr, sha256Hex } from '@vession/test-fixtures';
import { ExitCode, main } from '../src/main.js';

const spec = readFileSync(fileURLToPath(new URL('../../../docs/spec/09-reference-lessons.md', import.meta.url)), 'utf8');
const STARTER_TEXT = /```json\s*([\s\S]*?)```/.exec(spec)?.[1];
if (!STARTER_TEXT) throw new Error('Missing circle starter in the reference lesson specification');
let STARTER: string;
let sourceDir: string;

async function run(...args: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(args, { out: (t) => { out += t; }, err: (t) => { err += t; } });
  return { code, out, err };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vession-cli-'));
  mkdirSync('local/lessons', { recursive: true });
  sourceDir = mkdtempSync(join('local/lessons', 'cli-test-'));
  STARTER = join(sourceDir, 'circle-starter.json');
  writeFileSync(STARTER, STARTER_TEXT);
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); rmSync(sourceDir, { recursive: true, force: true }); });

const file = (name: string, content: string | Uint8Array): string => {
  const p = join(dir, name);
  writeFileSync(p, content);
  return p;
};
const brokenStarter = (): string => {
  const s = JSON.parse(STARTER_TEXT);
  s.scenes[0].events[3].geom[2] = 0;
  return file('broken.json', JSON.stringify(s));
};
const compiledStarter = async (): Promise<string> => {
  const out = join(dir, 'starter.ves');
  expect((await run('compile', STARTER, '--out', out)).code).toBe(ExitCode.OK);
  return out;
};

describe('usage', () => {
  it('prints help and exits 0', async () => {
    const r = await run('--help');
    expect(r.code).toBe(ExitCode.OK);
    expect(r.out).toMatch(/Usage: vession/);
  });
  it.each([
    [[] as string[], /Usage/],
    [['frobnicate', 'x'], /unknown command "frobnicate"/],
    [['validate'], /needs a file/],
    [['validate', 'a', 'b'], /unexpected argument "b"/],
    [['validate', 'a', '--colour'], /Unknown option/],
    [['bench'], /needs at least one source/],
  ])('rejects %j with exit 2', async (args, message) => {
    const r = await run(...args);
    expect(r.code).toBe(ExitCode.USAGE);
    expect(r.err).toMatch(message);
  });
  it('reports a missing file as a usage error, not a crash', async () => {
    const r = await run('inspect', join(dir, 'nope.ves'));
    expect(r.code).toBe(ExitCode.USAGE);
    expect(r.err).toMatch(/cannot read .*nope\.ves: ENOENT/);
  });
});

describe('validate', () => {
  it('accepts the circle starter source', async () => {
    const r = await run('validate', STARTER);
    expect(r.code).toBe(ExitCode.OK);
    expect(r.out).toMatch(/valid lesson source/);
  });
  it('accepts a compiled golden, detected by content rather than extension', async () => {
    const r = await run('validate', file('lesson.bin', readFileSync(goldenPath('features'))));
    expect(r.code).toBe(ExitCode.OK);
    expect(r.out).toMatch(/valid compiled lesson/);
  });
  it('reports source errors at JSON pointers and exits 1', async () => {
    const r = await run('validate', brokenStarter());
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/error SCHEMA_INVALID \/scenes\/0\/events\/3\/geom\/2: size must be a positive integer/);
  });
  it('emits machine-readable JSON with --json', async () => {
    const data = JSON.parse((await run('validate', brokenStarter(), '--json')).out);
    expect(data).toMatchObject({ kind: 'source', valid: false });
    expect(data.diagnostics[0].path).toBe('/scenes/0/events/3/geom/2');
  });
  it('rejects source that is not valid UTF-8', async () => {
    const r = await run('validate', file('bad.json', Uint8Array.from([0x7b, 0xff, 0x7d])));
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/not valid UTF-8/);
  });
  it('reports a corrupt compiled lesson with its protocol code', async () => {
    const bytes = Uint8Array.from(readFileSync(goldenPath('minimal')));
    bytes[4] = 9;
    const r = await run('validate', file('corrupt.ves', bytes));
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/UNSUPPORTED_VERSION/);
  });
});

describe('compile', () => {
  it('writes the same deterministic bytes as the library, and nothing else', async () => {
    const out = join(dir, 'starter.ves');
    const r = await run('compile', STARTER, '--out', out);
    expect(r.code).toBe(ExitCode.OK);
    const written = new Uint8Array(readFileSync(out));
    expect(sha256Hex(written)).toBe(sha256Hex(compile(STARTER_TEXT).bytes!));
    expect(r.out).toContain(sha256Hex(written));
    expect(readdirSync(dir)).toEqual(['starter.ves']);
  });
  it('prints canonical size, events, assets and capabilities (spec 03 step 5)', async () => {
    const r = await run('compile', STARTER, '-o', join(dir, 'x.ves'));
    expect(r.out).toMatch(/canonical\s+1207 bytes/);
    expect(r.out).toMatch(/24 events/);
    expect(r.out).toMatch(/assets\s+0 \(0 bytes/);
    expect(r.out).toMatch(/capabilities assessment, core2d, responsive/);
  });
  it('defaults the output next to the source', async () => {
    expect((await run('compile', file('lesson.json', STARTER_TEXT))).code).toBe(ExitCode.OK);
    expect(existsSync(join(dir, 'lesson.ves'))).toBe(true);
  });
  it('writes nothing, and keeps an existing output intact, when the source has errors', async () => {
    const out = file('keep.ves', 'previous good lesson');
    const r = await run('compile', brokenStarter(), '--out', out);
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/no output was written/);
    expect(readFileSync(out, 'utf8')).toBe('previous good lesson');
    expect(readdirSync(dir).sort()).toEqual(['broken.json', 'keep.ves']);
  });
  it('refuses to overwrite its own source', async () => {
    const src = file('lesson.src', STARTER_TEXT);
    expect((await run('compile', src, '--out', src)).code).toBe(ExitCode.USAGE);
    expect(readFileSync(src, 'utf8')).toBe(STARTER_TEXT);
  });
  it('reports optimization savings and proof with --optimize', async () => {
    const r = await run('compile', STARTER, '-o', join(dir, 'o.ves'), '--optimize');
    expect(r.code).toBe(ExitCode.OK);
    expect(r.out).toMatch(/optimized\s+1207 -> 1207 bytes .*equivalence proven/);
  });
});

describe('manifest', () => {
  it('compile --manifest writes a manifest that verify-manifest accepts', async () => {
    const out = join(dir, 'starter.ves');
    const manifest = join(dir, 'manifest.json');
    const r = await run('compile', STARTER, '--out', out, '--manifest', manifest);
    expect(r.code).toBe(ExitCode.OK);
    const m = JSON.parse(readFileSync(manifest, 'utf8'));
    expect(m).toMatchObject({
      manifestVersion: 1, lessonId: 'circle-starter', revision: 1,
      canonical: { url: '/vessions/circle-starter/r1/lesson.ves', sizeBytes: 1207, sha256: sha256Hex(new Uint8Array(readFileSync(out))) },
    });
    expect(m.transport.gzipBytes).toBeGreaterThan(0);
    const v = await run('verify-manifest', manifest, '--lesson', out);
    expect(v.code).toBe(ExitCode.OK);
    expect(v.out).toMatch(/valid, and matches/);
  });
  it('honours --base-url and --optional, and refuses an unsafe base URL', async () => {
    const manifest = join(dir, 'm.json');
    expect((await run('compile', STARTER, '-o', join(dir, 'a.ves'), '--manifest', manifest, '--base-url', 'https://cdn.example.org/v', '--optional', 'audio-tts')).code).toBe(ExitCode.OK);
    const m = JSON.parse(readFileSync(manifest, 'utf8'));
    expect(m.canonical.url).toBe('https://cdn.example.org/v/circle-starter/r1/lesson.ves');
    expect(m.optionalCapabilities).toEqual(['audio-tts']);
    const bad = await run('compile', STARTER, '-o', join(dir, 'b.ves'), '--manifest', join(dir, 'n.json'), '--base-url', 'http://cdn.example.org');
    expect(bad.code).toBe(ExitCode.USAGE);
    expect(existsSync(join(dir, 'n.json'))).toBe(false);
  });
  it('verify-manifest rejects a tampered manifest or the wrong lesson with exit 1', async () => {
    const out = join(dir, 'starter.ves');
    const manifest = join(dir, 'manifest.json');
    await run('compile', STARTER, '--out', out, '--manifest', manifest);
    const m = JSON.parse(readFileSync(manifest, 'utf8'));
    m.canonical.sha256 = '0'.repeat(64);
    const tampered = file('tampered.json', JSON.stringify(m));
    const r = await run('verify-manifest', tampered, '--lesson', out);
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/INTEGRITY_MISMATCH \/canonical\/sha256/);
    const wrong = await run('verify-manifest', manifest, '--lesson', goldenPath('minimal'));
    expect(wrong.code).toBe(ExitCode.INVALID);
  });
  it('verify-manifest needs --lesson', async () => {
    expect((await run('verify-manifest', file('m.json', '{}'))).code).toBe(ExitCode.USAGE);
  });
});

describe('compress and unpack (.vespack)', () => {
  it.each(['br', 'gzip', 'none'])('round-trips with --codec %s to the exact canonical bytes', async (codec) => {
    const ves = await compiledStarter();
    const pack = join(dir, `s.${codec}.vespack`);
    expect((await run('compress', ves, '--codec', codec, '--out', pack)).code).toBe(ExitCode.OK);
    const back = join(dir, `back.${codec}.ves`);
    const r = await run('unpack', pack, '--out', back);
    expect(r.code).toBe(ExitCode.OK);
    expect(r.out).toMatch(/verified\s+length, SHA-256 and lesson validity/);
    expect(sha256Hex(new Uint8Array(readFileSync(back)))).toBe(sha256Hex(new Uint8Array(readFileSync(ves))));
  });
  it('makes the lesson smaller with Brotli', async () => {
    const ves = await compiledStarter();
    const data = JSON.parse((await run('compress', ves, '--out', join(dir, 'x.vespack'), '--json')).out);
    expect(data.packedBytes).toBeLessThan(data.canonicalBytes);
  });
  it('refuses to package an invalid lesson', async () => {
    const bad = Uint8Array.from(readFileSync(goldenPath('minimal')));
    bad[4] = 9;
    const r = await run('compress', file('bad.ves', bad));
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/UNSUPPORTED_VERSION/);
  });
  it('rejects a tampered package with INTEGRITY_MISMATCH and writes nothing', async () => {
    const ves = await compiledStarter();
    const pack = join(dir, 'p.vespack');
    await run('compress', ves, '--codec', 'none', '--out', pack);
    const bytes = Uint8Array.from(readFileSync(pack));
    bytes[bytes.length - 40] = bytes[bytes.length - 40]! ^ 1;
    const tampered = file('t.vespack', bytes);
    const r = await run('unpack', tampered, '--out', join(dir, 'never.ves'));
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/INTEGRITY_MISMATCH/);
    expect(existsSync(join(dir, 'never.ves'))).toBe(false);
  });
  it('rejects an unknown codec name as a usage error', async () => {
    expect((await run('compress', await compiledStarter(), '--codec', 'zip')).code).toBe(ExitCode.USAGE);
  });
});

describe('inspect', () => {
  it('shows header, hash, strings and every event with spec field names', async () => {
    const r = await run('inspect', goldenPath('features'));
    expect(r.code).toBe(ExitCode.OK);
    expect(r.out).toMatch(/format\s+Vession 1\.0/);
    expect(r.out).toMatch(/sha256\s+da083de7a11f2730dec144687e55651f6eda93dc558338974428f30ae500ef39/);
    expect(r.out).toMatch(/SCENE_INIT\s+titleStringId=0 "Feature tour"/);
    expect(r.out).toMatch(/ADD\s+id=1 type=1 \(circle\).*style=0xff\{color:#123456/);
    expect(r.out).toMatch(/scene 2 \(branch\)/);
  });
  it('--json decodes to exactly the pinned expected-IR snapshot', async () => {
    const data = JSON.parse((await run('inspect', goldenPath('minimal'), '--json')).out);
    expect(data.lesson).toEqual(JSON.parse(readGoldenIr('minimal')));
    expect(data).toMatchObject({ sizeBytes: 429, major: 1, minor: 0 });
  });
  it('reports a file that is not a lesson, and still prints its hash', async () => {
    const r = await run('inspect', STARTER);
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/bad magic/);
    expect(r.out).toMatch(/sha256 [0-9a-f]{64}/);
  });
  it('refuses oversized input before reading it', async () => {
    const r = await run('inspect', file('huge.ves', new Uint8Array(2_000_001)));
    expect(r.code).toBe(ExitCode.INVALID);
    expect(r.out).toMatch(/LIMIT_EXCEEDED/);
  });
});

describe('stats', () => {
  it('breaks canonical bytes down by section, adding up exactly', async () => {
    const data = JSON.parse((await run('stats', goldenPath('features'), '--json')).out);
    const sum = data.sections.reduce((n: number, s: { bytes: number }) => n + s.bytes, 0);
    expect(sum + data.envelopeOverheadBytes).toBe(data.canonicalBytes);
    expect(data.counts).toMatchObject({ scenes: 2, events: 29, durationTicks: 100 });
  });
  it('measures gzip and Brotli for binary and, from source, for JSON too', async () => {
    const data = JSON.parse((await run('stats', STARTER, '--json', '--optimize')).out);
    expect(data.compression.binary.raw).toBe(1207);
    for (const k of ['binary', 'optimizedBinary', 'jsonMinified', 'jsonAsWritten']) {
      const m = data.compression[k];
      expect(m.gzip6, k).toBeLessThan(m.raw);
      expect(m.br9, k).toBeLessThan(m.raw);
    }
  });
});

describe('bench', () => {
  it('writes a JSON and Markdown report with sizes, timings and NOT RUN items', async () => {
    const out = join(dir, 'report');
    const r = await run('bench', STARTER, '--reps', '1', '--out', out);
    expect(r.code).toBe(ExitCode.OK);
    const report = JSON.parse(readFileSync(join(out, 'compression.json'), 'utf8'));
    expect(report.fixtures[0].sizes.binary.raw).toBe(1207);
    expect(report.fixtures[0].timingsMs.compile.samples).toBe(1);
    expect(report.notRun.length).toBeGreaterThan(0);
    expect(readFileSync(join(out, 'compression.md'), 'utf8')).toMatch(/Binary vs minified JSON/);
  });
  it('validates --reps', async () => {
    expect((await run('bench', STARTER, '--reps', '0')).code).toBe(ExitCode.USAGE);
  });
});
