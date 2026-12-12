// CF04 object factory: articulated props built from parameters (no downloaded media), each moving part a separate model so the
// baker's hinge segments can drive it. Door: frame (with a dark recess panel) + leaf (with handle). Parcel: open-top carton body
// + four flaps. Every model's origin is its hinge (flaps) or its bottom centre (frame, leaf, body); the manifest records the
// exact bounds so the composer places what the renderer measures. Output: local/cf03/assets/<sha> + local/cf035/assets/<id>.json.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { root } from './cf03-film.mjs';

/** Materials by name (linear base colour, roughness). Callers may pass their own {color, roughness}. */
export const MATERIALS = {
  'painted-wood': { color: [0.035, 0.045, 0.04], roughness: 0.55 }, 'oak': { color: [0.36, 0.22, 0.11], roughness: 0.6 },
  'frame-grey': { color: [0.03, 0.03, 0.027], roughness: 0.7 }, 'recess': { color: [0.015, 0.014, 0.013], roughness: 1 },
  'brass': { color: [0.55, 0.42, 0.18], roughness: 0.3, metallic: 1 }, 'cardboard': { color: [0.48, 0.33, 0.18], roughness: 0.85 },
  'cardboard-inside': { color: [0.4, 0.29, 0.17], roughness: 0.9 },
};
const mat = (m) => (typeof m === 'string' ? MATERIALS[m] : m) ?? MATERIALS.oak;

/** Build one model from axis-aligned boxes [{min:[x,y,z], max:[x,y,z], material}] into a GLB; returns its manifest. */
export function boxesModel(id, boxes, extra = {}) {
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(id), node = doc.createNode(id), mesh = doc.createMesh(id);
  const byMat = new Map();
  for (const b of boxes) { const k = JSON.stringify(mat(b.material)); if (!byMat.has(k)) byMat.set(k, []); byMat.get(k).push(b); }
  let tris = 0; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const [k, list] of byMat) {
    const m = JSON.parse(k), P = [], N = [], I = [];
    for (const { min, max } of list) {
      for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], min[i]); hi[i] = Math.max(hi[i], max[i]); }
      // six faces, four vertices each, outward normals
      for (const [ax, s] of [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]]) {
        const u = (ax + 1) % 3, v = (ax + 2) % 3, base = P.length / 3, c = s < 0 ? min[ax] : max[ax];
        for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = [0, 0, 0]; p[ax] = c; p[u] = a ? max[u] : min[u]; p[v] = b ? max[v] : min[v]; P.push(...p); const n = [0, 0, 0]; n[ax] = s; N.push(...n); }
        if (s > 0) I.push(base, base + 1, base + 2, base, base + 2, base + 3); else I.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
    tris += I.length / 3;
    const material = doc.createMaterial().setBaseColorFactor([...m.color, 1]).setRoughnessFactor(m.roughness).setMetallicFactor(m.metallic ?? 0);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(material)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(N)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(I)).setBuffer(buf)));
  }
  scene.addChild(node.setMesh(mesh));
  return { doc, manifest: { id, triangles: tris, boundsM: { min: lo, max: hi }, dimensionsM: { w: hi[0] - lo[0], h: hi[1] - lo[1], d: hi[2] - lo[2] }, generator: 'cf04-factory', ...extra } };
}

/** Write a model to the content store and its manifest to local/cf035/assets/<id>.json. */
export async function writeModel({ doc, manifest }) {
  const glb = await new NodeIO().writeBinary(doc), sha256 = createHash('sha256').update(glb).digest('hex');
  mkdirSync(root('local/cf03/assets'), { recursive: true }); mkdirSync(root('local/cf035/assets'), { recursive: true });
  writeFileSync(root(`local/cf03/assets/${sha256}`), glb);
  const m = { ...manifest, sha256, sizeBytes: glb.length };
  writeFileSync(root(`local/cf035/assets/${manifest.id}.json`), JSON.stringify(m, null, 1));
  return m;
}

/**
 * Door: frame + recess (one fixed model) and leaf + handle (one hinged model). Local axes: width along x, height y, the street
 * side towards -z. opens: 'out' (towards the street) or 'in'; hinge: 'left' or 'right' seen from the street; angle in degrees.
 */
export function doorModels({ id = 'door', width = 0.95, height = 2.2, thickness = 0.045, frame = 0.09, depth = 0.12, leafMaterial = 'painted-wood', frameMaterial = 'frame-grey', handleSide } = {}) {
  const W = width / 2, f = frame;
  const frameBoxes = [
    { min: [-W - f, 0, -depth / 2], max: [-W, height + f, depth / 2], material: frameMaterial },
    { min: [W, 0, -depth / 2], max: [W + f, height + f, depth / 2], material: frameMaterial },
    { min: [-W, height, -depth / 2], max: [W, height + f, depth / 2], material: frameMaterial },
    { min: [-W, 0, depth / 2 - 0.01], max: [W, height, depth / 2], material: 'recess' }, // the dark opening behind the leaf
  ];
  // the leaf is modelled around its bottom centre; the handle sits 8 cm from the free edge, on both faces
  const hx = (handleSide === 'left' ? -1 : 1) * (W - 0.08);
  const leafBoxes = [{ min: [-W + 0.003, 0, -thickness / 2], max: [W - 0.003, height - 0.004, thickness / 2], material: leafMaterial }];
  for (const s of [-1, 1]) leafBoxes.push({ min: [hx - 0.06, 1.0, s < 0 ? -thickness / 2 - 0.05 : thickness / 2], max: [hx + 0.06, 1.03, s < 0 ? -thickness / 2 : thickness / 2 + 0.05], material: 'brass' });
  return { frame: boxesModel(`${id}-frame`, frameBoxes, { kind: 'door-frame' }), leaf: boxesModel(`${id}-leaf`, leafBoxes, { kind: 'door-leaf', width, height, thickness }) };
}

/**
 * Plan segments for a door placed at `at` (bottom centre of the opening, world), facing `face` (yaw of the street normal -z
 * axis... i.e. the model's yaw), with the hinge on `hinge` side. Returns the fixed frame segment and the hinged leaf segment.
 * opens: 'out' swings the leaf towards the model's -z (street), 'in' towards +z. sequence: [[t, angleDeg], ...] keyframes.
 */
// Poses name the model's bounding-box centre (the renderer centres each model on its pose), so segments add the centre offset.
export function doorSegments({ at, yaw = 0, width = 0.95, height = 2.2, frame = 0.09, hinge = 'left', opens = 'out', sequence = [[0, 0]], t1 = 1e4 }) {
  const c = Math.cos(yaw), s = Math.sin(yaw), side = hinge === 'left' ? -1 : 1;
  const local = (x, z) => [at[0] + c * x + s * z, at[1], at[2] - s * x + c * z]; // the runtime's yaw: x' = x c + z s, z' = -x s + z c
  const hingeP = local(side * width / 2, 0), arm = [local(0, 0)[0] - hingeP[0], (height - 0.004) / 2, local(0, 0)[2] - hingeP[2]];
  // which turn direction swings the leaf's centre towards -z (out)? test a small turn and keep the sign that moves it outwards
  const sgn = (() => { const a = 0.1, cc = Math.cos(a), ss = Math.sin(a), p = [cc * arm[0] + ss * arm[2], -ss * arm[0] + cc * arm[2]]; const zLocal = s * p[0] + c * p[1]; return (zLocal < 0) === (opens === 'out') ? 1 : -1; })();
  const frameSeg = [{ t0: 0, t1, kind: 'fixed', pos: [at[0], at[1] + (height + frame) / 2, at[2]], yaw }];
  const leafSeg = [];
  const keys = sequence.length ? sequence : [[0, 0]];
  for (let i = 0; i < keys.length; i++) {
    // key i: at time ta the leaf starts turning from the previous key's angle to this key's angle, and holds it until the next key
    const [ta, ab] = keys[i], aa = i ? keys[i - 1][1] : ab, tb = keys[i + 1]?.[0] ?? t1;
    leafSeg.push({ t0: i === 0 ? 0 : ta, t1: tb, kind: 'hinge', hinge: hingeP, arm, yaw0: yaw, angle0: sgn * aa * Math.PI / 180, angle1: sgn * ab * Math.PI / 180, open: [ta, Math.min(tb, ta + Math.max(0.6, Math.abs(ab - aa) / 90 * 1.2))], blend: 0 });
  }
  return { frame: frameSeg, leaf: leafSeg };
}

/** Parcel: open-top carton body (walls + floor) and four flaps. Flap models extend from their hinge (origin) along +z, lying flat. */
export function parcelModels({ id = 'parcel-open', w = 0.30, d = 0.22, h = 0.14, wall = 0.004, material = 'cardboard', inside = 'cardboard-inside' } = {}) {
  const W = w / 2, D = d / 2;
  const body = boxesModel(`${id}-body`, [
    { min: [-W, 0, -D], max: [W, wall, D], material: inside },
    { min: [-W, 0, -D], max: [-W + wall, h, D], material }, { min: [W - wall, 0, -D], max: [W, h, D], material },
    { min: [-W, 0, -D], max: [W, h, -D + wall], material }, { min: [-W, 0, D - wall], max: [W, h, D], material },
  ], { kind: 'parcel-body', box: { w, d, h } });
  // front/back flaps span the width and reach half the depth; side flaps span the depth and reach half the width
  const flap = (fid, span, reach) => boxesModel(fid, [{ min: [-span / 2, 0, 0], max: [span / 2, wall, reach], material }], { kind: 'parcel-flap', span, reach });
  return { body, flaps: { front: flap(`${id}-flap-fb`, w, d / 2), back: flap(`${id}-flap-fb`, w, d / 2), left: flap(`${id}-flap-lr`, d, w / 2), right: flap(`${id}-flap-lr`, d, w / 2) } };
}

/**
 * Flap segments attached to a parent object (the carton body): each flap's hinge is a top edge of the box, its model turned so
 * that it lies inwards when closed. sequence: [[t, openDeg], ...] (0 closed, ~220 folded down outside). Side flaps open first.
 */
export function flapSegments({ parent, box: { w, d, h }, wall = 0.004, sequence = [[0, 0]], stagger = 0.35, t1 = 1e4 }) {
  const P = Math.PI, out = {};
  // hinge position (parent-local), yaw of the flap model so its +z points inwards
  const H = { front: [[0, h / 2, -d / 2], 0], back: [[0, h / 2, d / 2], P], left: [[-w / 2, h / 2, 0], P / 2], right: [[w / 2, h / 2, 0], -P / 2] }; // parent pose = box centre
  for (const [k, [local, yawOff]] of Object.entries(H)) {
    const lag = k === 'left' || k === 'right' ? 0 : stagger, segs = [];
    for (let i = 0; i < sequence.length; i++) {
      const [ta, ab] = sequence[i], aa = i ? sequence[i - 1][1] : ab, tb = sequence[i + 1]?.[0];
      segs.push({ t0: i === 0 ? 0 : ta + lag, t1: tb !== undefined ? tb + lag : t1, kind: 'attached', parent, local, yawOff, centre: [0, wall / 2, (k === 'left' || k === 'right' ? w : d) / 4], pitch0: -aa * P / 180, pitch1: -ab * P / 180, open: [ta + lag, ta + lag + Math.max(0.5, Math.abs(ab - aa) / 180)], blend: 0 });
    }
    out[k] = segs;
  }
  return out;
}

/** Build and store the default door and parcel models; returns their manifests by id. */
export async function buildDefaults() {
  const door = doorModels(), parcel = parcelModels();
  const out = {};
  for (const m of [door.frame, door.leaf, parcel.body, parcel.flaps.front, parcel.flaps.left]) { const w = await writeModel(m); out[w.id] = w; }
  return out;
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`) console.log(Object.values(await buildDefaults()).map((m) => `${m.id} ${m.triangles} tris ${m.sha256.slice(0, 12)}`).join('\n'));

/**
 * Door-swing clearance (path validation): the leaf sweeps a quarter disc of radius `width` about the hinge on its opening side.
 * Returns every actor stance or walk sample (x, z, t) that stands inside that sweep, plus a body margin, once the door starts
 * opening. `moves`: {actor: [{t0,t1,kind:'stand',at}|{t0,t1,kind:'walk',path}]}; `door`: doorSegments() input.
 */
export function doorSweepConflicts(door, moves, { margin = 0.25 } = {}) {
  const { at, yaw = 0, width = 0.95, hinge = 'left', opens = 'out', sequence = [[0, 0]] } = door;
  const k = sequence.findIndex(([, a]) => a > 0); if (k < 0) return [];
  // only the swing itself is checked: once the leaf rests open, the doorway it leaves is walkable
  const from = sequence[k][0], swingEnd = from + Math.max(0.6, Math.abs(sequence[k][1] - (sequence[k - 1]?.[1] ?? 0)) / 90 * 1.2) + 0.2;
  const c = Math.cos(yaw), s = Math.sin(yaw), side = hinge === 'left' ? -1 : 1, hx = side * width / 2;
  const inside = (x, z) => { const dx = x - at[0], dz = z - at[2], lx = dx * c - dz * s, lz = dx * s + dz * c; // world -> model
    const onSide = opens === 'out' ? lz < margin : lz > -margin; return onSide && Math.hypot(lx - hx, lz) < width + margin && Math.abs(lz) < width + margin; };
  const out = [];
  for (const [actor, list] of Object.entries(moves)) for (const m of list) {
    if (m.t1 <= from || m.t0 >= swingEnd) continue;
    const pts = m.kind === 'stand' ? [[...m.at, Math.max(m.t0, from)]] : m.path.flatMap((p, i) => (i ? Array.from({ length: 8 }, (_, j) => { const u = (i - 1 + (j + 1) / 8) / (m.path.length - 1); return [m.path[i - 1][0] + (p[0] - m.path[i - 1][0]) * (j + 1) / 8, m.path[i - 1][1] + (p[1] - m.path[i - 1][1]) * (j + 1) / 8, m.t0 + u * (m.t1 - m.t0)]; }) : [[...p, m.t0]]));
    for (const [x, z, t] of pts) if (t < swingEnd && t >= from - (m.kind === 'stand' ? 1e9 : 0) && inside(x, z)) { out.push({ actor, t: Math.max(t, from), at: [+x.toFixed(2), +z.toFixed(2)] }); break; }
  }
  return out;
}
