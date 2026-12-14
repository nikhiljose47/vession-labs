// Focused checks for the external 3D asset boundary (Pack 01). Everything runs in temporary folders; no real store is touched.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { composeProduction, validateProduction } from '../../site/production.mjs';
import { IntelService } from '../../../tools/build/dist/foundation/service.js';
import { importCandidates, listExternalAssets, readManifests, resolveExternal, validateManifest } from '../../../tools/assets/external-library.mjs';
import { changePinRevision, pinApprovedAsset, resolveProductionAssets } from '../../../tools/assets/external-production.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const SOURCE = new Uint8Array(readFileSync(new URL('../../../assets/models/piston-rod.glb', import.meta.url)));

function manifest(bytes, over = {}) {
  const digest = sha(bytes);
  return { schemaVersion: 1, assetId: 'object-test-rod', revision: 1, kind: 'object', mode: '3d', status: 'candidate',
    source: { provider: 'test', upstreamRef: 'fixture', originalArtifact: `blob:${digest}` },
    rights: { license: 'CC0-1.0', creator: 'test', evidenceRef: 'fixture', permittedUses: ['reference', 'commercial-playback', 'redistribution', 'modification'] },
    artifacts: [{ variant: 'high', format: 'glb', ref: `blobs/${digest}.glb`, sha256: digest, bytes: bytes.length }],
    geometry: { unit: 'm', upAxis: 'Y', bounds: null, triangles: 716 }, semantic: { tags: ['rod'], parts: [], anchors: [] },
    compatibility: { requiredCapabilities: ['model-asset'], rigFamily: null, clips: [] }, quality: { evidenceRefs: [], knownLimits: [] }, ...over };
}
function world(bytes = SOURCE, over = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ext-'));
  const repo = join(root, 'repo'), store = join(root, 'store'), intel = join(root, 'intel'), candidates = join(root, 'cand');
  const put = (b, m) => {
    mkdirSync(join(store, 'blobs'), { recursive: true }); writeFileSync(join(store, 'blobs', `${sha(b)}.glb`), b);
    const dir = join(repo, 'catalog', 'objects', m.assetId); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `r${m.revision}.manifest.json`), JSON.stringify(m));
  };
  const m = manifest(bytes, over); put(bytes, m);
  return { repo, store, intel, candidates, m, put, opts: { repo, store, intel, candidates } };
}
const approve = async (intel, digest) => new IntelService(intel).handleRequest('POST', '/asset/review', new URLSearchParams(), { digest, to: 'approved', reason: 'test fixture' }, { 'x-dev-actor': 'fixture-reviewer:reviewer' });

describe('manifest contract', () => {
  it('fails closed', () => {
    expect(validateManifest(manifest(SOURCE))).toEqual([]);
    expect(validateManifest({ ...manifest(SOURCE), extra: 1 }).join()).toMatch(/unrecognised/);
    expect(validateManifest(manifest(SOURCE, { status: 'approved' })).join()).toMatch(/candidate/);
    expect(validateManifest(manifest(SOURCE, { mode: '2d' })).join()).toMatch(/3d/);
    expect(validateManifest(manifest(SOURCE, { rights: { license: 'unknown', evidenceRef: 'x', permittedUses: [] } })).join()).toMatch(/rights/);
    const bad = manifest(SOURCE); bad.artifacts[0].ref = '../../secret.glb';
    expect(validateManifest(bad).join()).toMatch(/ref must be/);
  });
});

describe('import, immutability and resolution', () => {
  it('imports idempotently, rejects changed bytes under one revision, and resolves only approved exact pins', async () => {
    const w = world();
    const first = await importCandidates(w.opts);
    expect(first[0]).toMatchObject({ ok: true });
    expect(first[0].status).toMatch(/quarantined/);
    expect((await importCandidates(w.opts))[0].status).toMatch(/idempotent/);
    const pin = { assetId: 'object-test-rod', revision: 1, sha256: w.m.artifacts[0].sha256 };
    await expect(resolveExternal(pin, w.opts)).rejects.toMatchObject({ code: 'not-approved' });
    expect((await resolveExternal(pin, { ...w.opts, allowCandidate: true })).state).toBe('quarantined');
    expect((await approve(w.intel, pin.sha256)).status).toBe(200);
    expect((await resolveExternal(pin, w.opts)).size).toBe(SOURCE.length);
    await expect(resolveExternal({ ...pin, sha256: 'a'.repeat(64) }, w.opts)).rejects.toMatchObject({ code: 'stale-pin' });
    await expect(resolveExternal({ ...pin, revision: 'latest' }, w.opts)).rejects.toMatchObject({ code: 'bad-pin' });
    // same revision, different bytes: refused
    const changed = new Uint8Array(SOURCE); changed[changed.length - 1] ^= 1;
    w.put(changed, { ...manifest(changed) });
    const again = await importCandidates(w.opts);
    expect(again.some((r) => !r.ok && r.code === 'immutable')).toBe(true);
  });
  it('reports a missing or corrupted blob with its cause', async () => {
    const w = world();
    writeFileSync(join(w.store, w.m.artifacts[0].ref), SOURCE.subarray(0, 100));
    expect((await importCandidates(w.opts))[0]).toMatchObject({ ok: false, code: 'size-mismatch' });
    const w2 = world(); cpSync(join(w2.store, w2.m.artifacts[0].ref), join(w2.store, 'x')); const bad = new Uint8Array(SOURCE); bad[100] ^= 1;
    writeFileSync(join(w2.store, w2.m.artifacts[0].ref), bad);
    expect((await importCandidates(w2.opts))[0]).toMatchObject({ ok: false, code: 'digest-mismatch' });
    const w3 = world(); w3.put(SOURCE, { ...w3.m, assetId: 'object-gone', artifacts: [{ ...w3.m.artifacts[0], sha256: 'b'.repeat(64), ref: `blobs/${'b'.repeat(64)}.glb` }] });
    expect((await importCandidates(w3.opts)).find((r) => r.label.startsWith('object-gone'))).toMatchObject({ ok: false, code: 'missing-blob' });
  });
});

const production = (mode = '3d') => ({ production: 1, id: 'p1', revision: 1, title: 't', output: { aspect: '16:9' }, facts: [{ text: 'x', source: 'fixture' }],
  worlds: [{ id: 'w', mode, events: mode === '3d' ? [{ tick: 0, op: 'SPATIAL_OBJECT', id: 'floor', generator: 'BOX', version: 1, params: [1000000, 1000000, 1000000], parent: null, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] }] : [], motion: [] }],
  scenes: [{ id: 's', worldId: 'w', shots: [{ id: 'a', source: [0, 20], camera: mode === '3d' ? { eye: [2, 1, 3], target: [0, 0, 0], fov: 40 } : 'unspecified' }] }] });

describe('production seam and mode isolation', () => {
  it('blocks an unresolved pin, refuses 2D use, and never touches the external library without pins', async () => {
    const pin = { id: 'ext-1', assetId: 'object-test-rod', revision: 1, sha256: 'c'.repeat(64) };
    expect(validateProduction({ ...production(), externalPins: [pin] }).diagnostics.map((d) => d.code)).toContain('UNRESOLVED_EXTERNAL');
    expect(validateProduction({ ...production('2d'), externalPins: [pin] }).diagnostics.map((d) => d.code)).toContain('EXTERNAL_IN_2D');
    const plain = production('2d');
    const r = await resolveProductionAssets(plain, { repo: '/does/not/exist', intel: '/does/not/exist' }); // would throw if it tried to read either
    expect(r).toEqual({ ok: true, production: plain, externalManifest: [] });
  });
  it('places an approved asset as a pin plus a model and composes; refuses unapproved and 2D', async () => {
    const w = world();
    await importCandidates(w.opts);
    const choice = { assetId: 'object-test-rod', revision: 1, sha256: w.m.artifacts[0].sha256 };
    const assetsDir = join(w.store, '..', 'assets');
    let listing = await listExternalAssets(w.opts);
    expect(listing[0]).toMatchObject({ state: 'quarantined', selectable: false });
    expect((await pinApprovedAsset(production(), choice, { ...w.opts, assetsDir, listing })).diagnostics[0].code).toBe('NOT_APPROVED');
    await approve(w.intel, choice.sha256);
    listing = await listExternalAssets(w.opts);
    expect((await pinApprovedAsset(production('2d'), choice, { ...w.opts, assetsDir, listing })).diagnostics[0].code).toBe('EXTERNAL_IN_2D');
    const done = await pinApprovedAsset(production(), choice, { ...w.opts, assetsDir, listing });
    expect(done.ok).toBe(true);
    expect(done.production.assets[0]).toMatchObject({ kind: 3, sha256: choice.sha256 });
    expect(composeProduction(done.production).ok).toBe(true);
    expect(sha(new Uint8Array(readFileSync(join(assetsDir, choice.sha256))))).toBe(choice.sha256);
  });
});

describe('pinned versions: upgrade and rollback', () => {
  it('keeps v1 until asked, upgrades only to an approved compatible v2, and rolls back exactly', async () => {
    const w = world();
    const v2bytes = new Uint8Array(SOURCE); v2bytes[v2bytes.length - 1] ^= 1; // different bytes, same structure: a new revision
    w.put(v2bytes, { ...manifest(v2bytes), revision: 2 });
    const v3bytes = new Uint8Array(SOURCE); v3bytes[v3bytes.length - 2] ^= 1;
    w.put(v3bytes, { ...manifest(v3bytes), revision: 3, compatibility: { requiredCapabilities: ['model-asset'], rigFamily: 'other-rig', clips: [] } });
    await importCandidates(w.opts);
    const [d1, d2, d3] = [SOURCE, v2bytes, v3bytes].map(sha);
    const assetsDir = join(w.store, '..', 'assets');
    await approve(w.intel, d1);
    let listing = await listExternalAssets(w.opts);
    const manifests = readManifests(w.repo).map((x) => x.manifest);
    const pinned = await pinApprovedAsset(production(), { assetId: 'object-test-rod', revision: 1, sha256: d1 }, { ...w.opts, assetsDir, listing });
    expect(pinned.production.externalPins[0].sha256).toBe(d1);
    // v2 exists but is unapproved: the project stays on v1 and the upgrade is refused
    expect((await changePinRevision(pinned.production, 'ext-1', 2, { ...w.opts, assetsDir, listing, manifests })).diagnostics[0].code).toBe('NOT_APPROVED');
    await approve(w.intel, d2); await approve(w.intel, d3);
    listing = await listExternalAssets(w.opts);
    expect((await changePinRevision(pinned.production, 'ext-1', 3, { ...w.opts, assetsDir, listing, manifests })).diagnostics[0].code).toBe('INCOMPATIBLE');
    const up = await changePinRevision(pinned.production, 'ext-1', 2, { ...w.opts, assetsDir, listing, manifests });
    expect(up.ok).toBe(true);
    expect(up.production.externalPins[0]).toMatchObject({ revision: 2, sha256: d2 });
    expect(up.production.assets[0].sha256).toBe(d2);
    expect(up.previous).toEqual({ revision: 1, sha256: d1 });
    expect(composeProduction(up.production).ok).toBe(true);
    const back = await changePinRevision(up.production, 'ext-1', up.previous.revision, { ...w.opts, assetsDir, listing, manifests });
    expect(back.production.externalPins).toEqual(pinned.production.externalPins);
    expect(back.production.assets).toEqual(pinned.production.assets);
    expect(pinned.production.externalPins[0].sha256).toBe(d1); // the original project object was never changed
  });
});
