import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { validateManifest } from '@vession/codec';
import { sha256Hex } from '../files.js';
import { AudioError } from '../narration/types.js';

/** What a distributable lesson folder may contain. Nothing else is ever copied. */
const ASSET_NAME = /^[0-9a-f]{64}$/;
/** Machine-specific paths and credentials must never reach a distributable manifest. */
const LEAKS = /[A-Za-z]:[\\/]|\\\\|\/Users\/|\/home\/|api-subscription-key|sk_[A-Za-z0-9]{8,}|SARVAM/;

export interface BundleFacts {
  lessonBytes: number;
  manifestBytes: number;
  audioBytes: number;
  otherAssetBytes: number;
  assets: number;
  durationTicks: number;
  codecs: string[];
  requiredCapabilities: string[];
}

/**
 * Check one finished lesson folder without recompiling it: the manifest is well formed and portable, the lesson bytes match
 * the manifest hash and size, and every asset it names exists with the right hash and size. Files the manifest does not
 * name are refused, so a stray log, source or key can never ride along.
 */
export function verifyBundle(dir: string): BundleFacts {
  const manifestPath = join(dir, 'manifest.json');
  const lessonPath = join(dir, 'lesson.ves');
  if (!existsSync(manifestPath) || !existsSync(lessonPath)) throw new AudioError(`${dir} is missing lesson.ves or manifest.json`);
  const manifestText = readFileSync(manifestPath, 'utf8');
  if (LEAKS.test(manifestText)) throw new AudioError(`${dir}/manifest.json contains a machine path or credential-like text`);
  let manifest: { canonical: { sha256: string; sizeBytes: number }; assets: Array<{ sha256: string; sizeBytes: number; mime: string; kind: number }>; requiredCapabilities: string[]; durationTicks: number };
  try { manifest = JSON.parse(manifestText) as typeof manifest; } catch { throw new AudioError(`${dir}/manifest.json is not valid JSON`); }
  const problems = validateManifest(JSON.parse(manifestText));
  if (problems.length > 0) throw new AudioError(`${dir}/manifest.json is invalid: ${problems[0]?.message ?? 'unknown problem'}`);

  const lesson = new Uint8Array(readFileSync(lessonPath));
  if (sha256Hex(lesson) !== manifest.canonical.sha256 || lesson.length !== manifest.canonical.sizeBytes) {
    throw new AudioError(`${dir}/lesson.ves does not match its manifest (hash or size); rebuild the bundle`);
  }

  const named = new Set(manifest.assets.map((a) => a.sha256));
  const assetsDir = join(dir, 'assets');
  if (existsSync(assetsDir)) {
    for (const f of readdirSync(assetsDir)) {
      if (!ASSET_NAME.test(f) || !named.has(f)) throw new AudioError(`${dir}/assets/${f} is not an asset named by the manifest; refusing to package it`);
    }
  }
  let audioBytes = 0; let otherAssetBytes = 0;
  const codecs = new Set<string>();
  for (const a of manifest.assets) {
    const file = join(assetsDir, a.sha256);
    if (!ASSET_NAME.test(a.sha256) || !existsSync(file)) throw new AudioError(`${dir} is missing asset ${a.sha256}`);
    const bytes = new Uint8Array(readFileSync(file));
    if (sha256Hex(bytes) !== a.sha256 || bytes.length !== a.sizeBytes) throw new AudioError(`${dir}/assets/${a.sha256} does not match its manifest entry`);
    if (a.kind === 2) { audioBytes += bytes.length; codecs.add(a.mime); } else otherAssetBytes += bytes.length;
  }
  const extras = readdirSync(dir).filter((f) => f !== 'lesson.ves' && f !== 'manifest.json' && f !== 'assets');
  if (extras.length > 0) throw new AudioError(`${dir} contains files that are not part of a bundle: ${extras.slice(0, 3).join(', ')}`);
  return {
    lessonBytes: lesson.length, manifestBytes: statSync(manifestPath).size, audioBytes, otherAssetBytes, assets: manifest.assets.length,
    durationTicks: manifest.durationTicks, codecs: [...codecs].sort(), requiredCapabilities: manifest.requiredCapabilities,
  };
}

/** Copy a verified bundle by whitelist, no recompilation: `lesson.ves`, `manifest.json`, hash-named assets. */
export function copyBundle(from: string, to: string): number {
  mkdirSync(join(to, 'assets'), { recursive: true });
  let copied = 0;
  for (const name of ['lesson.ves', 'manifest.json']) { copyFileSync(join(from, name), join(to, name)); copied++; }
  const assetsDir = join(from, 'assets');
  if (existsSync(assetsDir)) {
    for (const f of readdirSync(assetsDir)) {
      if (!ASSET_NAME.test(f)) throw new AudioError(`unexpected asset name "${f}"`);
      copyFileSync(join(assetsDir, f), join(to, 'assets', f));
      copied++;
    }
  }
  return copied;
}
