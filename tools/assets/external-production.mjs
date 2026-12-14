// Node-side resolver step for a production that pins external 3D assets (Pack 01). Authoring/compile time only:
// reads the local storage root and IntelService state, never the network, never git HEAD, never "latest".
// A production without `externalPins` is returned untouched and nothing external is loaded (native 2D / 2.5D unaffected).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareRevisions, resolveExternal } from './external-library.mjs';

/** Returns { ok, production, externalManifest } or { ok:false, diagnostics } with one actionable message per failing pin. */
export async function resolveProductionAssets(production, { assetsDir, allowCandidate = false, ...options } = {}) {
  const pins = Array.isArray(production?.externalPins) ? production.externalPins : [];
  if (!pins.length) return { ok: true, production, externalManifest: [] };
  if (!production.worlds?.some((w) => w?.mode === '3d')) return { ok: false, diagnostics: [{ code: 'EXTERNAL_IN_2D', path: '/externalPins', severity: 'error', message: 'External 3D assets need a 3D world; no 2D fallback is used.' }] };
  const diagnostics = [], descriptors = [], externalManifest = [];
  for (const [i, pin] of pins.entries()) {
    try {
      const r = await resolveExternal(pin, { ...options, allowCandidate });
      if (assetsDir) { mkdirSync(assetsDir, { recursive: true }); writeFileSync(join(assetsDir, r.sha256), r.bytes); }
      descriptors.push({ id: pin.id, kind: 3, sha256: r.sha256, sizeBytes: r.size, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: `${pin.assetId} r${pin.revision} (${r.license})` });
      externalManifest.push({ id: pin.id, assetId: r.assetId, revision: r.revision, variant: r.variant, sha256: r.sha256, state: r.state, license: r.license, manifestRef: r.manifestRef });
    } catch (e) { diagnostics.push({ code: String(e.code ?? 'error').toUpperCase().replaceAll('-', '_'), path: `/externalPins/${i}`, severity: 'error', message: e.message }); }
  }
  if (diagnostics.length) return { ok: false, diagnostics };
  const keep = (production.assets ?? []).filter((a) => !descriptors.some((d) => d.id === a.id));
  return { ok: true, production: { ...production, assets: [...keep, ...descriptors] }, externalManifest, preview: externalManifest.some((m) => !['approved', 'published'].includes(m.state)) };
}

const um = (v) => Math.round(v * 1_000_000);

/**
 * Create's picker action: add one approved, compatible asset to the first 3D world of a production as a pin + a placed model.
 * Refuses unapproved or incompatible choices with a reason; never falls back to another asset or to 2D.
 */
export async function pinApprovedAsset(production, choice, { assetsDir, listing, ...options } = {}) {
  const refuse = (code, message) => ({ ok: false, diagnostics: [{ code, path: '/externalPins', severity: 'error', message }] });
  const asset = (listing ?? []).find((a) => a.assetId === choice?.assetId && a.revision === choice?.revision && a.sha256 === choice?.sha256);
  if (!asset) return refuse('STALE_PIN', 'That asset revision is not in the catalog any more; refresh the list.');
  if (!asset.selectable) return refuse('NOT_APPROVED', `${asset.assetId} is ${asset.state}; only approved assets can be used in a production.`);
  const world = production?.worlds?.find((w) => w?.mode === '3d');
  if (!world) return refuse('EXTERNAL_IN_2D', 'This production has no 3D world, so a 3D asset cannot be added (no 2D fallback).');
  if (asset.kind === 'motion' || asset.kind === 'material') return refuse('INCOMPATIBLE', `${asset.kind} records are applied to other assets, not placed as objects.`);
  if ((production.externalPins ?? []).some((p) => p.assetId === asset.assetId)) return refuse('DUPLICATE', `${asset.assetId} is already in this production.`);
  const id = `ext-${(production.externalPins ?? []).length + 1}`;
  const pinned = { ...production, externalPins: [...(production.externalPins ?? []), { id, assetId: asset.assetId, revision: asset.revision, sha256: asset.sha256 }] };
  const r = await resolveProductionAssets(pinned, { assetsDir, ...options });
  if (!r.ok) return r;
  const index = r.production.assets.findIndex((a) => a.id === id) + 1;
  const b = asset.bounds, extent = b ? Math.max(...b.max.map((v, i) => v - b.min[i])) : 1;
  const fit = asset.fitMetres ?? extent;
  // Both renderers centre the fitted model on its transform, so lift by half its fitted HEIGHT (Y extent) to rest it on y = 0;
  // half the largest extent floated wide, short parts (an M10 spacer by (diameter - height) / 2).
  const lift = b ? fit * ((b.max[1] - b.min[1]) / extent) / 2 : fit / 2;
  const object = { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: asset.joints ? 3 : 2, params: asset.joints ? [index, um(fit), asset.triangles, asset.joints] : [index, um(fit), asset.triangles], parent: null, transform: [0, um(lift), 0, 0, 0, 0, 1000, 1000, 1000] };
  const worlds = r.production.worlds.map((w) => (w === world || w.id === world.id ? { ...w, events: [...w.events.filter((e) => e.id !== id), object] } : w));
  return { ok: true, production: { ...r.production, worlds }, externalManifest: r.externalManifest };
}

/**
 * Move one pin of a production to another revision of the same family (upgrade, or rollback by naming the old revision).
 * Refused when the target is not approved or lost a part/anchor/clip/rig. The old pin comes back in `previous`, so a rollback is exact.
 */
export async function changePinRevision(production, pinId, toRevision, { assetsDir, listing, manifests, ...options } = {}) {
  const refuse = (code, message) => ({ ok: false, diagnostics: [{ code, path: '/externalPins', severity: 'error', message }] });
  const pin = (production?.externalPins ?? []).find((p) => p.id === pinId);
  if (!pin) return refuse('UNKNOWN_PIN', `No pinned asset called ${pinId} in this production.`);
  const to = (listing ?? []).find((a) => a.assetId === pin.assetId && a.revision === toRevision);
  if (!to) return refuse('UNKNOWN_REVISION', `${pin.assetId} has no version ${toRevision}.`);
  if (!to.selectable) return refuse('NOT_APPROVED', `${pin.assetId} version ${toRevision} is ${to.state}; only approved versions can be used.`);
  const from = (manifests ?? []).find((m) => m.assetId === pin.assetId && m.revision === pin.revision);
  const next = (manifests ?? []).find((m) => m.assetId === pin.assetId && m.revision === toRevision);
  if (!from || !next) return refuse('UNKNOWN_REVISION', 'The catalog manifest for one of the two versions is missing.');
  const fit = compareRevisions(from, next);
  if (!fit.compatible) return refuse('INCOMPATIBLE', `${pin.assetId} version ${toRevision} is not a drop-in change: ${fit.issues.join('; ')}.`);
  const moved = { ...production, externalPins: production.externalPins.map((p) => (p.id === pinId ? { ...p, revision: toRevision, sha256: to.sha256 } : p)) };
  const r = await resolveProductionAssets(moved, { assetsDir, ...options });
  if (!r.ok) return r;
  const index = r.production.assets.findIndex((a) => a.id === pinId) + 1;
  const worlds = r.production.worlds.map((w) => ({ ...w, events: w.events.map((e) => (e.id === pinId && e.generator === 'MODEL' ? { ...e, params: [index, e.params[1], to.triangles, ...e.params.slice(3)] } : e)) }));
  return { ok: true, production: { ...r.production, worlds }, externalManifest: r.externalManifest, previous: { revision: pin.revision, sha256: pin.sha256 } };
}
