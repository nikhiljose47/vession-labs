// CF03.5 assembly: baked actors + object tracks + shots -> a Production (ADR 0128) -> an ordinary lesson. World-agnostic: a world is
// described by data (model asset + placement), never by story. Reuses composeProduction; adds no opcode, clock or renderer.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { spawnSync } from 'node:child_process';
import { composeProduction } from '../../apps/site/production.mjs';
import { objectTracks } from './cf035-motion.mjs';
import { root } from './cf03-film.mjs';

const json = async (p) => JSON.parse(await readFile(root(p), 'utf8'));
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const tick = (s) => Math.round(s * 10);
const centre = (a) => a.min.map((v, i) => (v + a.max[i]) / 2);
const largest = (a) => Math.max(...a.max.map((v, i) => v - a.min[i]));
const place = (p) => [...um(p), 0, 0, 0, 1000, 1000, 1000];
const packed02 = () => JSON.parse(readFileSync(root('local/cf02/packed.json'), 'utf8'));
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** World definitions: asset record + the SPATIAL_OBJECT that builds it. `variant` selects a profile-built courtyard. */
export async function worldDef(id, variant) {
  if (id === 'courtyard') {
    const y = await json(variant ? `local/cf03/yard-${variant}.json` : 'local/cf03/yard.json');
    const a = { id: 'courtyard', kind: 3, sha256: y.sha256, sizeBytes: y.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'a garden courtyard (Poly Haven CC0 geometry and PBR maps)' };
    return { asset: a, event: { tick: 0, op: 'SPATIAL_OBJECT', id: 'courtyard', generator: 'MODEL', version: 2, params: [2, um([largest(y)])[0], y.triangles], parent: null, transform: place(centre(y)) } };
  }
  if (id === 'room') {
    const base = await json('local/cf025/demos/room-16x9.production.json');
    const ev = base.worlds[0].events.find((e) => e.id === 'room');
    return { asset: base.assets.find((a) => a.id === 'room'), event: { ...ev, params: [1, ev.params[1], ev.params[2]] } };
  }
  if (id === 'street') {
    const st = packed02().street;
    return { asset: { id: 'street', kind: 3, sha256: st.sha256, sizeBytes: st.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'a fictional city street (Poly Haven CC0 modules)' }, event: { tick: 0, op: 'SPATIAL_OBJECT', id: 'street', generator: 'MODEL', version: 2, params: [2, um([largest(st)])[0], st.triangles], parent: null, transform: place(centre(st)) } };
  }
  throw new Error(`world ${id} has no definition`);
}

const gio = new NodeIO().registerExtensions(ALL_EXTENSIONS);
/** Triangle count and rest bounds of a GLB, measured from its own bytes (a variant character does not share its base's numbers). */
async function measure(bytes) {
  const doc = await gio.readBinary(new Uint8Array(bytes));
  let triangles = 0; const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    triangles += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
    const pa = p.getAttribute('POSITION'); const lo = pa.getMin([]), hi = pa.getMax([]);
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], lo[i]); max[i] = Math.max(max[i], hi[i]); }
  }
  return { triangles, min, max, joints: doc.getRoot().listSkins()[0]?.listJoints().length ?? 0 };
}

/**
 * spec: { id, title, aspect, bake:{glbs,objects,fps}, actors:{id:{alt}}, objects:{id:{asset,alt}},
 *         worlds:[{key, id, variant?, t0, t1, actors:[ids], objects:[ids]}], scenes:[{id, world:key, shots:[{id,t0,t1,camera}]}] }
 * One baked clip per actor spans the whole film; a world plays its own time range of it and lists only the actors that are in it.
 */
export async function composeBaked(spec) {
  const fps = spec.bake.fps;
  await mkdir(root('local/cf03/assets'), { recursive: true });
  const actorAsset = {}, actorBase = {};
  for (const [id, a] of Object.entries(spec.actors)) {
    const g = spec.bake.glbs[id], h = sha(g);
    await writeFile(root(`local/cf03/assets/${h}`), g);
    actorBase[id] = await measure(g);
    actorAsset[id] = { id, kind: 3, sha256: h, sizeBytes: g.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: a.alt ?? id };
  }
  const objAsset = {}, objBase = {};
  for (const [id, o] of Object.entries(spec.objects ?? {})) {
    const m = await json(`local/cf035/assets/${o.asset}.json`);
    objAsset[id] = { id, kind: 3, sha256: m.sha256, sizeBytes: m.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: o.alt ?? id };
    objBase[id] = m.boundsM ? { triangles: m.triangles, min: m.boundsM.min, max: m.boundsM.max } : { triangles: m.triangles, min: [-m.dimensionsM.w / 2, 0, -m.dimensionsM.d / 2], max: [m.dimensionsM.w / 2, m.dimensionsM.h, m.dimensionsM.d / 2] };
  }
  const worldDefs = {};
  for (const w of spec.worlds) worldDefs[w.key] = await worldDef(w.id, w.variant);
  const allAssets = [], seen = new Set();
  const take = (a) => { if (!seen.has(a.id + a.sha256)) { seen.add(a.id + a.sha256); allAssets.push(a); } };
  for (const w of spec.worlds) { take(worldDefs[w.key].asset); w.actors.forEach((i) => take(actorAsset[i])); (w.objects ?? []).forEach((i) => take(objAsset[i])); }
  const ref = (a) => allAssets.findIndex((x) => x.id === a.id && x.sha256 === a.sha256) + 1;
  const clipOf = (id, t) => { const st = spec.bake.starts?.[id] ?? [0]; let index = 0; st.forEach((v, i) => { if (v <= t + 1e-6) index = i; }); return { index, start: st[index] }; };
  const worlds = spec.worlds.map((w) => {
    const d = worldDefs[w.key];
    const events = [{ ...d.event, params: [ref(d.asset), ...d.event.params.slice(1)] }];
    for (const id of w.actors) { const b = actorBase[id]; events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: 3, params: [ref(actorAsset[id]), um([largest(b)])[0], b.triangles, b.joints], parent: null, transform: place(centre(b)) }); }
    for (const id of w.objects ?? []) { const b = objBase[id]; events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: 2, params: [ref(objAsset[id]), um([largest(b)])[0], b.triangles], parent: null, transform: place(centre(b)) }); }
    const motion = [];
    for (const id of w.actors) motion.push({ tick: 0, op: 'SPATIAL_TRACK', id, track: 'CLIP', duration: tick(w.t1 - w.t0), params: [clipOf(id, w.t0).index, 1000, 0, Math.round((w.t0 - clipOf(id, w.t0).start) * 1000)] });
    for (const id of w.objects ?? []) motion.push(...objectTracks(spec.bake.objects[id], { fps, from: w.t0, to: w.t1, tickOrigin: w.t0 }));
    return { id: w.key, mode: '3d', events, motion };
  });
  const wt0 = Object.fromEntries(spec.worlds.map((w) => [w.key, w.t0]));
  const scenes = spec.scenes.map((s) => ({ id: s.id, worldId: s.world, purpose: s.purpose ?? s.id, shots: s.shots.map((h) => ({ id: h.id, source: [tick(h.t0 - wt0[s.world]), tick(h.t1 - wt0[s.world])], camera: h.camera })) }));
  const production = { production: 1, id: spec.id.slice(0, 30), revision: 1, title: spec.title, output: { aspect: spec.aspect ?? '16:9' }, assets: allAssets, facts: [{ text: 'Illustrative and fictional.', source: 'Fictional production; asset records in docs/creator/*.json and local/cf035/assets' }], worlds, scenes };
  const made = composeProduction(production);
  if (!made.ok) throw new Error(JSON.stringify(made.diagnostics).slice(0, 1500));
  return { lesson: made.lesson, production };
}

/** Compile a lesson JSON to .ves + manifest with the existing CLI. */
export function compileLesson(base) {
  const r = spawnSync('node', ['tools/build/dist/cli.js', 'compile', `${base}.json`, '--out', `${base}.ves`, '--manifest', `${base}.manifest.json`], { cwd: root('.'), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`compile: ${(r.stdout + r.stderr).slice(-700)}`);
}
/** Render a time range to MP4 with the existing exporter (GPU, 1080p30). */
export function renderRange(base, out, { from, to, surfaces = 'local/cf03/garden', aspect = '16:9' }) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['run', '-s', 'video', '--', `${base}.ves`, '--assets', 'local/cf03/assets', '--surfaces', surfaces, '--aspect', aspect, '--renderer', 'gpu', '--no-captions', '--no-normalize', '--resolution', '1080p', '--fps', '30', '--from', String(from), '--to', String(to), '--overwrite', '--out', out], { cwd: root('.'), encoding: 'utf8', shell: true });
  return { ok: r.status === 0, log: (r.stdout + r.stderr).split('\n').filter((l) => /^written|error|Error|video export:/.test(l)).join(' ').slice(0, 400) };
}
export { writeFile };
