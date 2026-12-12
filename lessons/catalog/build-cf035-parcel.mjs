// CF03.5 packaging asset family: an original, closed, taped cardboard parcel of any size (original geometry and textures, no third-party data).
//   node lessons/catalog/build-cf035-parcel.mjs [--w 0.30] [--d 0.22] [--h 0.14] [--mass 0.8] [--id parcel-m]
// Writes local/cf03/assets/<sha256> (the GLB, served to the player) and local/cf035/assets/<id>.json (dimensions, collision box, grasp anchors,
// centre of mass, weight, friction, states). The same script makes every size, so a story can ask for a different parcel without new code.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const W = +arg('w', 0.30), D = +arg('d', 0.22), H = +arg('h', 0.14), MASS = +arg('mass', 0.8), ID = arg('id', 'parcel-m');
const BEVEL = 0.006, TAPE_W = 0.045, TAPE_T = 0.0006;

// ---- deterministic value noise, so the same id always gives the same bytes
let seed = 1234567; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const noiseGrid = (n) => Array.from({ length: n * n }, rnd);
async function texture(kind) {
  const N = 512, raw = Buffer.alloc(N * N * 3), g1 = noiseGrid(16), g2 = noiseGrid(64);
  const at = (g, n, x, y) => { const fx = (x / N) * n, fy = (y / N) * n, x0 = Math.floor(fx) % n, y0 = Math.floor(fy) % n, x1 = (x0 + 1) % n, y1 = (y0 + 1) % n, tx = fx - Math.floor(fx), ty = fy - Math.floor(fy); const s = (t) => t * t * (3 - 2 * t); return (g[y0 * n + x0] * (1 - s(tx)) + g[y0 * n + x1] * s(tx)) * (1 - s(ty)) + (g[y1 * n + x0] * (1 - s(tx)) + g[y1 * n + x1] * s(tx)) * s(ty); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 3, v = at(g1, 16, x, y) * 0.6 + at(g2, 64, x, y) * 0.4;
    if (kind === 'normal') { const e = 1, dx = at(g2, 64, x + e, y) - at(g2, 64, x - e, y), flute = Math.sin((x / N) * Math.PI * 2 * 40) * 0.25; const nx = -(dx * 3 + flute * 0.3), ny = -(at(g2, 64, x, y + e) - at(g2, 64, x, y - e)) * 3, nz = 1, l = Math.hypot(nx, ny, nz); raw[o] = Math.round((nx / l * 0.5 + 0.5) * 255); raw[o + 1] = Math.round((ny / l * 0.5 + 0.5) * 255); raw[o + 2] = Math.round((nz / l * 0.5 + 0.5) * 255); }
    else if (kind === 'tape') { raw[o] = 196 + v * 14; raw[o + 1] = 160 + v * 12; raw[o + 2] = 108 + v * 10; }
    else { const flute = 1 - 0.08 * Math.abs(Math.sin((x / N) * Math.PI * 2 * 40)); raw[o] = (150 + v * 40) * flute; raw[o + 1] = (112 + v * 34) * flute; raw[o + 2] = (72 + v * 26) * flute; }
  }
  return sharp(raw, { raw: { width: N, height: N, channels: 3 } }).png().toBuffer();
}

// ---- chamfered box: 6 inset faces, 12 edge bevels, 8 corner triangles
function bevelBox(w, d, h, b) {
  const pos = [], nor = [], uv = [], idx = [];
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const quad = (p0, p1, p2, p3, n, u) => { const i = pos.length / 3; for (const p of [p0, p1, p2, p3]) { pos.push(...p); nor.push(...n); } uv.push(u[0], u[1], u[2], u[1], u[2], u[3], u[0], u[3]); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  const faces = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
  for (const [axis, sign] of faces) {
    const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3, half = [hx, hy, hz];
    const mk = (s1, s2) => { const p = [0, 0, 0]; p[axis] = sign * half[axis]; p[a1] = s1 * (half[a1] - b); p[a2] = s2 * (half[a2] - b); return p; };
    const n = [0, 0, 0]; n[axis] = sign;
    const [p0, p1, p2, p3] = sign > 0 ? [mk(-1, -1), mk(1, -1), mk(1, 1), mk(-1, 1)] : [mk(-1, -1), mk(-1, 1), mk(1, 1), mk(1, -1)];
    quad(p0, p1, p2, p3, n, [0, 0, 1, 1]);
  }
  // edges: between each pair of faces
  for (let a = 0; a < 3; a++) for (const sa of [1, -1]) for (let c = a + 1; c < 3; c++) for (const sc of [1, -1]) {
    const free = 3 - a - c, half = [hx, hy, hz];
    const mk = (s, ua, uc) => { const p = [0, 0, 0]; p[a] = ua; p[c] = uc; p[free] = s * (half[free] - b); return p; };
    const A = (s) => mk(s, sa * half[a], sc * (half[c] - b)), C = (s) => mk(s, sa * (half[a] - b), sc * half[c]);
    const n = [0, 0, 0]; n[a] = sa; n[c] = sc; const l = Math.SQRT2; const nn = n.map((v) => v / l);
    const flip = sa * sc > 0 ? -1 : 1;
    const pts = flip > 0 ? [A(-1), A(1), C(1), C(-1)] : [A(-1), C(-1), C(1), A(1)];
    quad(...pts, nn, [0, 0, 0.1, 0.1]);
  }
  // corners
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
    const px = [sx * hx, sy * (hy - b), sz * (hz - b)], py = [sx * (hx - b), sy * hy, sz * (hz - b)], pz = [sx * (hx - b), sy * (hy - b), sz * hz];
    const n = [sx, sy, sz].map((v) => v / Math.sqrt(3)); const i = pos.length / 3;
    const flip = sx * sy * sz > 0;
    for (const p of flip ? [px, py, pz] : [px, pz, py]) { pos.push(...p); nor.push(...n); uv.push(0, 0); }
    idx.push(i, i + 1, i + 2);
  }
  return { pos, nor, uv, idx };
}
// a tape strip hugging the top, both ends and the bottom around the long axis (x), offset a hair outside the box
function tapeStrip(w, d, h) {
  const pos = [], nor = [], uv = [], idx = [], t = TAPE_T, hx = TAPE_W / 2, hy = h / 2, hz = d / 2;
  const add = (p0, p1, p2, p3, n, len) => { const i = pos.length / 3; for (const p of [p0, p1, p2, p3]) { pos.push(...p); nor.push(...n); } uv.push(0, len[0], 1, len[0], 1, len[1], 0, len[1]); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  // top (z from -hz to hz at y = hy + t), side faces down to the bottom
  add([-hx, hy + t, -hz], [hx, hy + t, -hz], [hx, hy + t, hz], [-hx, hy + t, hz], [0, 1, 0], [0, 1]);
  add([-hx, hy, hz + t], [hx, hy, hz + t], [hx, -hy, hz + t], [-hx, -hy, hz + t], [0, 0, 1], [1, 2]);
  add([hx, hy, -hz - t], [-hx, hy, -hz - t], [-hx, -hy, -hz - t], [hx, -hy, -hz - t], [0, 0, -1], [1, 2]);
  return { pos, nor, uv, idx };
}

const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene(ID);
const io = new NodeIO();
const mkTex = async (name, kind) => doc.createTexture(name).setImage(new Uint8Array(await texture(kind))).setMimeType('image/png');
const board = doc.createMaterial('cardboard').setBaseColorTexture(await mkTex('board-colour', 'colour')).setNormalTexture(await mkTex('board-normal', 'normal')).setRoughnessFactor(0.92).setMetallicFactor(0);
const tapeMat = doc.createMaterial('packing-tape').setBaseColorTexture(await mkTex('tape-colour', 'tape')).setRoughnessFactor(0.35).setMetallicFactor(0);
const prim = (name, g, mat) => { const P = doc.createPrimitive().setMaterial(mat).setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.pos)).setBuffer(buf)).setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.nor)).setBuffer(buf)).setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(g.uv)).setBuffer(buf)).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(g.idx)).setBuffer(buf)); const m = doc.createMesh(name).addPrimitive(P); const n = doc.createNode(name).setMesh(m); scene.addChild(n); return n; };
const root_ = doc.createNode(ID); scene.addChild(root_);
const body = bevelBox(W, D, H, BEVEL);
// the box origin is at its base centre so it can sit on a surface: lift by H/2 inside the node
const lift = (g) => { for (let i = 1; i < g.pos.length; i += 3) g.pos[i] += H / 2; return g; };
const b = prim('box', lift(body), board), tp = prim('tape', lift(tapeStrip(W, D, H)), tapeMat), seam = prim('lid-seam', lift({ pos: [-W / 2 + 0.01, H + 0.0004 - H / 2, -0.0008, W / 2 - 0.01, H + 0.0004 - H / 2, -0.0008, W / 2 - 0.01, H + 0.0004 - H / 2, 0.0008, -W / 2 + 0.01, H + 0.0004 - H / 2, 0.0008], nor: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] }), doc.createMaterial('seam-shadow').setBaseColorFactor([0.18, 0.12, 0.07, 1]).setRoughnessFactor(1));
// the seam positions above already include H/2 removal then lift re-adds it; keep y consistent
for (const n of [b, tp, seam]) { scene.removeChild(n); root_.addChild(n); }
const glb = await io.writeBinary(doc);
const report = inspectGlb(glb, { textured: true });
if (!report.ok) throw new Error(`parcel: ${report.problem}`);
const sha256 = createHash('sha256').update(glb).digest('hex');
await mkdir(root('local/cf03/assets'), { recursive: true }); await mkdir(root('local/cf035/assets'), { recursive: true });
await writeFile(root(`local/cf03/assets/${sha256}`), glb);
const meta = {
  id: ID, family: 'packaging.parcel', version: 1, sha256, sizeBytes: glb.length, triangles: body.idx.length / 3 + 6 + 2, license: 'original work for Vession (CC0 intent); no third-party data',
  dimensionsM: { w: W, d: D, h: H }, origin: 'base centre (sits on a surface at y = 0)', massKg: MASS, friction: { static: 0.55, kinetic: 0.45 },
  centreOfMassM: [0, H / 2, 0], collision: { type: 'box', halfExtentsM: [W / 2 - BEVEL, H / 2 - BEVEL, D / 2 - BEVEL], centreM: [0, H / 2, 0] },
  graspAnchors: { left: { positionM: [-W / 2, H / 2, 0], normal: [-1, 0, 0] }, right: { positionM: [W / 2, H / 2, 0], normal: [1, 0, 0] }, carryFront: { positionM: [0, H / 2, D / 2], normal: [0, 0, 1] } },
  states: { closed: 'implemented', open: 'unsupported (flaps are not modelled)' },
  ownership: 'carried in the inventory: owner and holder are recorded by the production, not by the asset',
  supportedSizeRangeM: { w: [0.12, 0.6], d: [0.1, 0.45], h: [0.05, 0.4] },
};
await writeFile(root(`local/cf035/assets/${ID}.json`), JSON.stringify(meta, null, 1));
console.log(ID, `${(glb.length / 1024).toFixed(0)} KB`, meta.triangles, 'triangles', sha256.slice(0, 12));
