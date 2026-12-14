// Read-only bridge from the external `vession-3d-assets` repository to Vession (P01B-P01D). Authoring-time only.
// - import : validate every manifest, verify blob bytes against the sha256, register QUARANTINED candidates (F07 BlobStore).
// - resolve: exact assetId + revision + sha256 pin -> verified local bytes. Never "latest", never the network, never git HEAD.
// - index  : regenerate catalog/index.json in the asset repo (generated, not a second source of truth).
// Approval/rights authority stays in IntelService/Workshop: this file never approves, publishes or revokes anything.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { IntelService } from '../build/dist/foundation/service.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULTS = {
  repo: process.env.VESSION_3D_ASSETS_REPO ?? resolve(ROOT, '..', 'vession-3d-assets'),
  store: process.env.VESSION_3D_STORE ?? resolve(ROOT, '..', 'vession-3d-assets-store'),
  candidates: join(ROOT, 'local', 'external-candidates'), // git-ignored pin ledger only; assets and approvals live in IntelService
  intel: process.env.VESSION_INTEL_DIR ? resolve(ROOT, process.env.VESSION_INTEL_DIR) : join(ROOT, 'local', 'intelligence'),
};
const SHA = /^[0-9a-f]{64}$/, ID = /^[a-z][a-z0-9-]{2,63}$/;
const KINDS = ['object', 'character', 'environment', 'material', 'motion'];
const USES = ['reference', 'commercial-playback', 'redistribution', 'modification', 'training', 'external-provider'];
const TOP = ['schemaVersion', 'assetId', 'revision', 'kind', 'mode', 'status', 'source', 'rights', 'artifacts', 'geometry', 'semantic', 'compatibility', 'quality'];
// The one approval authority. The importer is a contributor-only identity (needs a `contributor` entry in the local roster).
const IMPORTER = 'external-library:contributor';
const services = new Map();
const intel = (dir) => { if (!services.has(dir)) services.set(dir, new IntelService(dir)); return services.get(dir); };
const call = (dir, method, path, query = {}, body) => intel(dir).handleRequest(method, path, new URLSearchParams(query), body, { 'x-dev-actor': IMPORTER });
const sha = (b) => createHash('sha256').update(b).digest('hex');
const fail = (code, message) => Object.assign(new Error(message), { code });

/** Fail closed: unknown fields, unknown rights, a non-candidate status or a path escaping the storage root are refused. */
export function validateManifest(m) {
  const problems = [];
  if (!m || typeof m !== 'object') return ['manifest is not an object'];
  if (m.schemaVersion !== 1) problems.push(`schemaVersion ${m.schemaVersion} is not supported (expected 1)`);
  for (const k of Object.keys(m)) if (!TOP.includes(k)) problems.push(`unrecognised field "${k}"`);
  if (!ID.test(m.assetId ?? '')) problems.push('assetId must be a lowercase slug');
  if (!Number.isInteger(m.revision) || m.revision < 1) problems.push('revision must be a positive integer');
  if (!KINDS.includes(m.kind)) problems.push(`kind must be one of ${KINDS.join(', ')}`);
  if (m.mode !== '3d') problems.push('only mode "3d" belongs in this library (native 2D/2.5D stay inside Vession)');
  if (m.status !== 'candidate') problems.push('an external manifest can only be a candidate; approval is recorded by Vession, not here');
  const r = m.rights;
  if (!r || !r.license || /^(unknown|)$/i.test(String(r.license).trim()) || !r.evidenceRef) problems.push('rights: a verified license and evidenceRef are required (unknown is not approved)');
  else if (!Array.isArray(r.permittedUses) || r.permittedUses.some((u) => !USES.includes(u))) problems.push('rights.permittedUses holds an unknown use');
  if (!Array.isArray(m.artifacts) || !m.artifacts.length) problems.push('at least one artifact is required');
  else for (const a of m.artifacts) {
    if (a.format !== 'glb') problems.push(`artifact ${a.variant}: only glb is supported`);
    if (!SHA.test(a.sha256 ?? '')) problems.push(`artifact ${a.variant}: sha256 must be 64 hex characters`);
    else if (a.ref !== `blobs/${a.sha256}.glb`) problems.push(`artifact ${a.variant}: ref must be blobs/<sha256>.glb inside the storage root`);
    if (!Number.isInteger(a.bytes) || a.bytes <= 0) problems.push(`artifact ${a.variant}: bytes must be positive`);
  }
  return problems;
}

export function readManifests(repo = DEFAULTS.repo) {
  // `catalog/` holds stable manifests; `candidates/` holds factory output not yet promoted. Both are candidates to Vession; neither is approval.
  const out = [];
  const walk = (dir, depth) => {
    if (!existsSync(dir) || depth > 4) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path, depth + 1);
      else if (e.name.endsWith('.manifest.json')) out.push({ path, rel: relative(repo, path).replaceAll('\\', '/'), manifest: JSON.parse(readFileSync(path, 'utf8')) });
    }
  };
  for (const root of ['catalog', 'candidates']) walk(join(repo, root), 0);
  return out;
}

export function readBlob(store, artifact) {
  const file = join(store, artifact.ref);
  if (!existsSync(file)) throw fail('missing-blob', `artifact ${artifact.variant} (${artifact.sha256.slice(0, 12)}) is not in the storage root ${store}; copy the blob there or set VESSION_3D_STORE`);
  const bytes = new Uint8Array(readFileSync(file));
  if (bytes.length !== artifact.bytes) throw fail('size-mismatch', `artifact ${artifact.variant}: ${bytes.length} bytes on disk, manifest says ${artifact.bytes}`);
  if (sha(bytes) !== artifact.sha256) throw fail('digest-mismatch', `artifact ${artifact.variant}: bytes do not match the pinned sha256; the blob was changed or corrupted`);
  return bytes;
}

const pinFile = (dir) => join(dir, 'pins.json');
const readPins = (dir) => (existsSync(pinFile(dir)) ? JSON.parse(readFileSync(pinFile(dir), 'utf8')) : { version: 1, pins: {} });
function writePins(dir, pins) { mkdirSync(dir, { recursive: true }); writeFileSync(`${pinFile(dir)}.tmp`, `${JSON.stringify(pins, null, 2)}\n`); renameSync(`${pinFile(dir)}.tmp`, pinFile(dir)); }

/** Submit candidates to IntelService (always quarantined). Idempotent per assetId@revision; same revision with different bytes is rejected. */
export async function importCandidates({ repo = DEFAULTS.repo, store = DEFAULTS.store, candidates = DEFAULTS.candidates, intel: dir = DEFAULTS.intel } = {}) {
  const pins = readPins(candidates), report = [];
  for (const { rel, manifest: m } of readManifests(repo)) {
    const label = `${m.assetId}@r${m.revision}`;
    try {
      const problems = validateManifest(m);
      if (problems.length) throw fail('invalid', problems.join('; '));
      const digests = Object.fromEntries(m.artifacts.map((a) => [a.variant, a.sha256]));
      const prior = pins.pins[label];
      if (prior && JSON.stringify(prior.artifacts) !== JSON.stringify(digests)) throw fail('immutable', `${label} is already imported with different bytes; publish a new revision instead of changing one`);
      const states = {};
      for (const a of m.artifacts) {
        const bytes = readBlob(store, a);
        const r = await call(dir, 'POST', '/asset', {}, { base64: Buffer.from(bytes).toString('base64'), source: `external:${m.source.provider}:${m.source.upstreamRef}`.slice(0, 300), semanticRef: label,
          rights: { creator: m.rights.creator ?? 'unknown', license: m.rights.license, permittedUses: m.rights.permittedUses, evidence: m.rights.evidenceRef } });
        if (r.status !== 200) throw fail('submit-refused', `IntelService refused ${a.variant}: ${r.body?.error ?? r.status}`);
        states[a.variant] = r.body.state;
      }
      pins.pins[label] = { artifacts: digests, kind: m.kind, manifest: rel };
      report.push({ label, ok: true, status: `${prior ? 'unchanged (idempotent); ' : 'submitted; '}state ${Object.values(states).join('/')}` });
    } catch (e) { report.push({ label, ok: false, code: e.code ?? 'error', problem: e.message }); }
  }
  writePins(candidates, pins);
  return report;
}

/**
 * Resolve one exact pin to verified bytes. `state` comes from the Vession asset record, never from the asset repo.
 * By default only approved/published artifacts resolve; `allowCandidate` is for authorised private preview only.
 */
export async function resolveExternal({ assetId, revision, sha256, variant }, { store = DEFAULTS.store, repo = DEFAULTS.repo, intel: dir = DEFAULTS.intel, allowCandidate = false } = {}) {
  if (!Number.isInteger(revision) || !SHA.test(sha256 ?? '')) throw fail('bad-pin', 'a pin needs assetId, integer revision and the artifact sha256; "latest" is never resolved');
  const hit = readManifests(repo).find((x) => x.manifest.assetId === assetId && x.manifest.revision === revision);
  if (!hit) throw fail('unknown-revision', `${assetId}@r${revision} is not in the asset catalog`);
  const art = hit.manifest.artifacts.find((a) => a.sha256 === sha256 && (!variant || a.variant === variant));
  if (!art) throw fail('stale-pin', `${assetId}@r${revision} has no artifact ${sha256.slice(0, 12)}${variant ? ` (${variant})` : ''}; the pin is stale`);
  const got = await call(dir, 'GET', '/asset', { digest: sha256 });
  if (got.status !== 200) throw fail('not-imported', `${assetId}@r${revision} is not in IntelService; run: node tools/assets/external-library.mjs import`);
  const manifest = got.body;
  if (manifest.state === 'revoked') throw fail('revoked', `${assetId}@r${revision} was revoked and cannot be used`);
  if (!['approved', 'published'].includes(manifest.state) && !allowCandidate) throw fail('not-approved', `${assetId}@r${revision} is a ${manifest.state} candidate; approve it in Workshop before a production may use it`);
  const bytes = readBlob(store, art);
  return { assetId, revision, variant: art.variant, sha256, bytes, size: bytes.length, state: manifest.state, license: hit.manifest.rights.license, manifestRef: hit.rel };
}

/** Compatibility between two revisions of one family: a lost part, clip or rig change blocks a silent upgrade. */
export function compareRevisions(a, b) {
  const lost = (x, y) => (x ?? []).filter((v) => !(y ?? []).includes(v));
  const issues = [];
  if (a.compatibility.rigFamily !== b.compatibility.rigFamily) issues.push('rig family changed');
  for (const [name, l] of [['part', lost(a.semantic.parts, b.semantic.parts)], ['anchor', lost(a.semantic.anchors, b.semantic.anchors)], ['clip', lost(a.compatibility.clips, b.compatibility.clips)]]) if (l.length) issues.push(`${name}s removed: ${l.join(', ')}`);
  if (a.geometry.unit !== b.geometry.unit || a.geometry.upAxis !== b.geometry.upAxis) issues.push('unit or up axis changed');
  return { compatible: issues.length === 0, issues };
}

export function writeIndex(repo = DEFAULTS.repo) {
  const items = readManifests(repo).map(({ manifest: m }) => ({ assetId: m.assetId, revision: m.revision, kind: m.kind, status: m.status, tags: m.semantic.tags, license: m.rights.license, artifacts: m.artifacts.map((a) => ({ variant: a.variant, sha256: a.sha256, bytes: a.bytes })), triangles: m.geometry.triangles }))
    .sort((x, y) => x.assetId.localeCompare(y.assetId) || x.revision - y.revision);
  writeFileSync(join(repo, 'catalog', 'index.json'), `${JSON.stringify({ generated: true, note: 'Generated by vession-labs tools/assets/external-library.mjs index; edit manifests, not this file.', items }, null, 2)}\n`);
  return items.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'import') { const r = await importCandidates(); for (const x of r) console.log(x.ok ? `OK   ${x.label}: ${x.status}` : `FAIL ${x.label} [${x.code}]: ${x.problem}`); process.exitCode = r.every((x) => x.ok) ? 0 : 1; }
  else if (cmd === 'index') console.log(`${writeIndex()} entries written`);
  else if (cmd === 'resolve') { try { const [assetId, rev, digest] = rest; const r = await resolveExternal({ assetId, revision: Number(rev), sha256: digest }, { allowCandidate: rest.includes('--preview') }); console.log(`${r.assetId}@r${r.revision} ${r.variant} ${r.size} bytes state=${r.state} license=${r.license}`); } catch (e) { console.log(`REFUSED [${e.code}] ${e.message}`); process.exitCode = 1; } }
  else console.log('usage: external-library.mjs import | index | resolve <assetId> <revision> <sha256> [--preview]');
}

/** Create's asset choices: every catalog revision with its Vession approval state. Only approved/published ones are selectable. */
export async function listExternalAssets({ repo = DEFAULTS.repo, intel: dir = DEFAULTS.intel } = {}) {
  const out = [];
  for (const { manifest: m } of readManifests(repo)) {
    const a = m.artifacts[0];
    let state = 'not-imported';
    try { const r = await call(dir, 'GET', '/asset', { digest: a.sha256 }); if (r.status === 200) state = r.body.state; } catch { /* unreadable store: stays not-imported */ }
    const NAMES = { 'character-ubc-female-dressed': 'Female character, dressed', 'character-ubc-male-dressed': 'Male character, dressed', 'character-ubc-male-mobile': 'Male character, lightweight', 'character-vession-robot': 'Robot', 'environment-road-rural': 'Rural road', 'object-piston-rod': 'Piston rod' };
    const name = NAMES[m.assetId] ?? m.assetId.replace(/^(object|character|environment|material|motion)-/, '').replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase());
    out.push({ name, creator: m.rights.creator, upstream: m.source.upstreamRef, evidenceRef: m.rights.evidenceRef, permittedUses: m.rights.permittedUses, submittedBy: null, assetId: m.assetId, revision: m.revision, kind: m.kind, variant: a.variant, sha256: a.sha256, bytes: a.bytes, triangles: m.geometry.triangles, fitMetres: m.geometry.fitMetres ?? null, joints: m.compatibility.joints ?? null, bounds: m.geometry.bounds ?? null, tags: m.semantic.tags, rigFamily: m.compatibility.rigFamily, clips: m.compatibility.clips, knownLimits: m.quality.knownLimits, license: m.rights.license, state, selectable: ['approved', 'published'].includes(state) });
  }
  return out;
}
