// Pack 02B: a typed, bounded "custom size" request for a trusted asset-repo recipe (parcel or book). Authoring-side only.
// - recipe and parameter names come from a fixed allowlist; numbers only; the recipe itself enforces the ranges (it throws, nothing is written)
// - the recipe runs as a fixed `node factories/...` command with no shell and a time limit, inside the configured asset repository
// - the result is a NEW quarantined candidate (a custom id, never an existing version). It cannot be used in a production until a person
//   approves it in Workshop; this module never approves anything.
// - one request at a time (stale or duplicate requests are refused), and an identical request reuses the existing candidate.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, importCandidates, listExternalAssets } from './external-library.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const VARIANT_RECIPES = {
  parcel: { label: 'Parcel', keys: { lengthMm: [100, 800], widthMm: [80, 600], heightMm: [50, 600], wallMm: [2, 12] } },
  book: { label: 'Book', keys: { widthMm: [60, 400], heightMm: [80, 500], thicknessMm: [8, 120], coverMm: [1, 8] } },
};
let busy = false;

/** Returns { ok, assetId, revisions, reused } or { ok:false, message }. `params` holds only allowlisted mm keys. */
export async function requestVariant(request, { repo = DEFAULTS.repo, store = DEFAULTS.store, intel = DEFAULTS.intel } = {}) {
  const no = (message) => ({ ok: false, message });
  const spec = VARIANT_RECIPES[request?.recipe];
  if (!spec) return no(`Custom sizes exist for: ${Object.keys(VARIANT_RECIPES).join(', ')}.`);
  const params = request.params;
  if (!params || typeof params !== 'object' || Array.isArray(params)) return no('Give the sizes as numbers in millimetres.');
  for (const [k, v] of Object.entries(params)) {
    if (!(k in spec.keys)) return no(`${k} is not a ${spec.label.toLowerCase()} size. Allowed: ${Object.keys(spec.keys).join(', ')}.`);
    const [lo, hi] = spec.keys[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return no(`${k} must be a number from ${lo} to ${hi} mm.`);
  }
  if (!existsSync(join(repo, 'factories', 'build.mjs')) || !existsSync(join(repo, 'factories', 'build-02b.mjs'))) return no('The trusted recipes are not available in the asset repository this Console points at.');
  if (busy) return no('Another size request is running. Try again in a moment.');
  busy = true;
  try {
    const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PACK02A_STORE: store, VESSION_CORE: ROOT };
    const run = (file, args) => execFileSync(process.execPath, [join(repo, 'factories', file), ...args], { cwd: repo, env, encoding: 'utf8', timeout: 90_000, windowsHide: true, maxBuffer: 1 << 20 });
    const made = run('build.mjs', ['custom', request.recipe, JSON.stringify(params)]).trim().split('\n').pop().split(' ');
    const assetId = made[1];
    if (!/^object-(parcel-cardboard|book-neutral)-custom-[0-9px]+$/.test(assetId ?? '') ) return no('The recipe did not return a custom candidate.');
    const reused = made[0] === 'exists';
    if (!reused || !existsSync(join(repo, 'candidates', 'pack02b', 'objects', assetId, 'r2.manifest.json'))) run('build-02b.mjs', ['custom', assetId]);
    await importCandidates({ repo, store, intel });
    const rows = (await listExternalAssets({ repo, intel })).filter((a) => a.assetId === assetId);
    return { ok: true, assetId, reused, revisions: rows.map((a) => ({ revision: a.revision, state: a.state, selectable: a.selectable, sha256: a.sha256, bytes: a.bytes, clips: a.clips })) };
  } catch (e) {
    const text = String(e.stderr || e.message || e);
    const line = text.split('\n').find((l) => /outside|must be|unknown|too thick|custom/i.test(l)) ?? 'The recipe refused that request.';
    return no(line.replace(/^Error:\s*/, '').split(ROOT).join('.').slice(0, 240));
  } finally { busy = false; }
}
