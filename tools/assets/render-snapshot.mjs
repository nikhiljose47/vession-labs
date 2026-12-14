// Pack 02B-F2: a minimal, versioned, READ-ONLY render snapshot for the next renderer pack, derived from the native evaluator
// (decodePlaybackBytes -> stateAtTick -> sampleSpatial -> worldMatrices). It is not an editing schema and nothing reads it back.
// Also checks seek stability of that evaluator: the same ticks sampled forward, reversed and shuffled must be identical.
// Usage: node tools/assets/render-snapshot.mjs <lesson.ves> [pins.json] [--every 10] [--out file.json] [--assets dir]
//   pins.json is the `.pins.json` the demo scripts write (pinned asset id/revision/digest/state). --assets is where the pinned GLBs are.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { decodePlaybackBytes, stateAtTick } from '../../packages/runtime/dist/index.js';
import { sampleSpatial, worldMatrices } from '../../packages/runtime/dist/spatial/index.js';

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const [vesFile, pinsFile] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!vesFile) { console.log('usage: render-snapshot.mjs <lesson.ves> [pins.json] [--every N ticks] [--out file] [--assets dir]'); process.exit(1); }
const every = Math.max(1, Number(flag('every', 10))), assetsDir = resolve(flag('assets', join(dirname(vesFile), '..', '..', 'assets')));
const bytes = new Uint8Array(readFileSync(vesFile)), sha = (b) => createHash('sha256').update(b).digest('hex');
const lesson = await decodePlaybackBytes(bytes);
const pins = pinsFile && existsSync(pinsFile) ? JSON.parse(readFileSync(pinsFile, 'utf8')) : { pins: [] };
const r6 = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : Array.isArray(v) ? v.map(r6) : v);

// ---- assets: what each model asset is, and (for skinned ones) its clip table read from the pinned GLB -------------------------
const assets = [];
for (const [i, a] of (lesson.assets ?? []).entries()) {
  const hash = a.sha256 ? Buffer.from(a.sha256).toString('hex') : null, mime = lesson.strings?.[a.mimeStringId] ?? null, pin = pins.pins?.find((p) => p.sha256 === hash) ?? null, row = { index: i + 1, kind: a.kind, sha256: hash, mime, bytes: a.sizeBytes ?? null, pinned: pin ? { assetId: pin.assetId, revision: pin.revision, state: pin.state, license: pin.license } : null, resolved: null, clips: [] };
  const file = hash && join(assetsDir, hash);
  if (file && existsSync(file) && a.kind === 3) {
    const b = new Uint8Array(readFileSync(file)); row.resolved = { file: `assets/${hash}`, bytesOnDisk: b.length, digestVerified: sha(b) === hash };
    try { const d = await new NodeIO().readBinary(b); row.clips = d.getRoot().listAnimations().map((an, k) => ({ index: k, name: an.getName(), seconds: +an.listSamplers()[0].getInput().getArray().at(-1).toFixed(4) })); row.joints = d.getRoot().listSkins()[0]?.listJoints().length ?? 0; row.materials = d.getRoot().listMaterials().map((m) => m.getName()); } catch (e) { row.readError = String(e.message).slice(0, 80); }
  }
  assets.push(row);
}

// ---- frames -----------------------------------------------------------------------------------------------------------------
const frameAt = (scene, tick) => {
  const state = stateAtTick(lesson, scene.id, tick), f = sampleSpatial(state.spatial, tick), world = worldMatrices(f);
  return {
    scene: scene.id, tick, seconds: tick / 10,
    camera: JSON.parse(JSON.stringify(f.camera)),
    environment: state.spatial.environment ?? null,
    objects: f.objects.map((o) => ({ id: o.id, parent: o.parent, generator: o.generator, generatorVersion: o.generatorVersion, params: [...o.params], visible: o.visible,
      localPositionM: r6(o.position), localQuaternionXYZW: r6(o.quaternion), localScale: r6(o.scale), worldMatrixColumnMajor: r6([...world.get(o.id)]),
      material: o.material ?? null, cut: o.cut ?? null, clip: o.clip ?? null, assetIndex: o.generator !== undefined && o.params.length >= 3 && (o.generatorVersion >= 2) ? o.params[0] : null })),
  };
};
const scenes = (lesson.scenes ?? []).map((s) => ({ id: s.id, durationTicks: s.durationTicks ?? null }));
const wanted = [];
for (const s of lesson.scenes ?? []) { const end = s.durationTicks ?? 0; const t = new Set([0]); for (let k = every; k < end; k += every) t.add(k); t.add(Math.max(0, end - 1)); for (const k of [...t].sort((x, y) => x - y)) wanted.push([s, k]); }
const frames = wanted.map(([s, k]) => frameAt(s, k));

// ---- seek stability of the evaluator ----------------------------------------------------------------------------------------
const key = (f) => JSON.stringify(f);
const forward = wanted.map(([s, k]) => key(frameAt(s, k)));
const reversed = [...wanted].reverse().map(([s, k]) => key(frameAt(s, k))).reverse();
const order = wanted.map((_, i) => i).sort((a, b) => ((a * 7919) % 101) - ((b * 7919) % 101)); // fixed shuffle, no randomness
const shuffled = []; for (const i of order) shuffled[i] = key(frameAt(wanted[i][0], wanted[i][1]));
const mismatched = wanted.filter((_, i) => forward[i] !== reversed[i] || forward[i] !== shuffled[i]).map(([s, k]) => `scene ${s.id} tick ${k}`);

const snapshot = {
  schema: 'vession.render-snapshot', version: 1, readOnly: true,
  source: { file: vesFile.split(/[\\/]/).pop(), sha256: sha(bytes), bytes: bytes.length, durationTicks: (lesson.scenes ?? []).reduce((n, x) => n + (x.durationTicks ?? 0), 0), scenes },
  conventions: { lengthUnit: 'metre', up: '+Y', handedness: 'right (glTF)', rotation: 'quaternion x y z w, Hamilton', matrices: 'column-major 4x4, world = parent * local', ticksPerSecond: 10, modelOrigin: 'as authored in each GLB; MODEL objects are fitted to params[1] micrometres (largest extent) and centred by the renderer at the object origin' },
  metadata: lesson.metadata ? JSON.parse(JSON.stringify(lesson.metadata, (k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('hex') : typeof v === 'bigint' ? Number(v) : v))) : null,
  assets,
  frames,
  sampling: { everyTicks: every, frames: frames.length, rule: 'tick 0, every N ticks, and the last tick of each scene' },
  seekStability: { evaluator: 'stateAtTick + sampleSpatial', framesChecked: wanted.length, orders: ['forward', 'reversed', 'fixed shuffle'], stable: mismatched.length === 0, mismatched, scope: 'the native evaluator only; a browser seek and rendered pixels were NOT compared' },
  suppliedBy: {
    pinnedAssetIdentity: 'production externalPins -> resolveProductionAssets (pins.json)', objectTransforms: 'sampleSpatial + worldMatrices', camera: 'sampleSpatial().camera', materials: 'SPATIAL_MATERIAL preset/rgb/finish of generated primitives; GLB materials stay inside the GLB',
    animation: 'clip index and raw seconds per object (clip table above is read from the GLB); hinge or slide state is that clip time',
  },
  cannotSupply: [
    'sampled skin pose or joint transforms: the evaluator gives clip index and seconds only, the pose comes from the GLB animation (Three.js mixer in the player). A renderer must evaluate the named clip itself.',
    'lights: the scene has a lighting preset and an environment name chosen by the host (gpu3d), not scene data. The snapshot records only the SPATIAL_ENVIRONMENT preset.',
    'HDRI and PBR map set: a host option (--surfaces profile), not part of the lesson. It dresses generated METAL/wood/rubber/floor/wall primitives only; GLB materials are not remapped.',
    'physics caches and ownership events: none exist in these lessons; a lesson with a physics or coupling asset needs its own cache export (NOT BUILT).',
    'native 2D overlay layers, labels and captions, alpha/depth composition, audio and cue maps: not exported here; an overlay must be composed from the lesson itself.',
  ],
};
const out = resolve(flag('out', join(dirname(vesFile), `${vesFile.split(/[\\/]/).pop().replace(/\.ves$/, '')}.snapshot.json`)));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot, null, 1));
console.log(`snapshot ${out}\n  frames ${frames.length}, scenes ${scenes.length}, assets ${assets.length} (${assets.filter((a) => a.resolved?.digestVerified).length} resolved and digest-verified), clips ${assets.reduce((n, a) => n + a.clips.length, 0)}\n  seek stability (forward/reversed/shuffled): ${snapshot.seekStability.stable ? 'IDENTICAL' : `DIFFERS at ${mismatched.slice(0, 5).join(', ')}`}`);
