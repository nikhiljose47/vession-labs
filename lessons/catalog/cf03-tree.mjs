// CF03: reduce the Poly Haven "Tree Small 02" (CC0, a geometry-nodes tree of 2 million triangles) to a game-weight tree.
// Leaves are many small connected pieces: keep a share of whole leaves (enlarged to keep the canopy), simplify bark.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify, weld, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

export async function lightTree(file, { leafTris = 150000, grow = 1.9 } = {}) {
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(file);
  for (const prim of doc.getRoot().listMeshes()[0].listPrimitives()) {
    const name = prim.getMaterial().getName();
    if (!name.includes('leaves')) continue;
    const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray(), n = pos.getCount();
    const parent = new Int32Array(n).map((_, i) => i);
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]); for (let k = 1; k < 3; k++) { const b = find(idx[t + k]); if (a !== b) parent[b] = a; } }
    const tris = new Map();
    for (let t = 0; t < idx.length; t += 3) { const r = find(idx[t]); (tris.get(r) ?? tris.set(r, []).get(r)).push(t); }
    const comps = [...tris.values()];
    const keepEvery = Math.max(1, Math.ceil(idx.length / 3 / leafTris));
    const kept = comps.filter((_, i) => i % keepEvery === 0);
    // rebuild the primitive from kept leaves only, each grown about its centroid
    const attrs = prim.listSemantics().map((s) => [s, prim.getAttribute(s)]);
    const remap = new Map(), order = [], newIdx = [];
    for (const tri of kept) for (const t of tri) for (let k = 0; k < 3; k++) { const v = idx[t + k]; if (!remap.has(v)) { remap.set(v, order.length); order.push(v); } newIdx.push(remap.get(v)); }
    const centre = (tri) => { const c = [0, 0, 0]; let m = 0; const seen = new Set(); for (const t of tri) for (let k = 0; k < 3; k++) { const v = idx[t + k]; if (seen.has(v)) continue; seen.add(v); const p = pos.getElement(v, []); c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; m++; } return c.map((x) => x / m); };
    const centres = new Map();
    for (const tri of kept) { const c = centre(tri); for (const t of tri) for (let k = 0; k < 3; k++) centres.set(idx[t + k], c); }
    for (const [sem, acc] of attrs) {
      const el = acc.getElementSize(), out = new Float32Array(order.length * el), tmp = new Array(el);
      order.forEach((v, i) => {
        acc.getElement(v, tmp);
        if (sem === 'POSITION') { const c = centres.get(v); for (let k = 0; k < 3; k++) tmp[k] = c[k] + (tmp[k] - c[k]) * grow; }
        for (let k = 0; k < el; k++) out[i * el + k] = tmp[k];
      });
      acc.setArray(out);
    }
    prim.getIndices().setArray(new Uint32Array(newIdx));
  }
  await doc.transform(prune(), weld({ tolerance: 0.0005 }), simplify({ simplifier: MeshoptSimplifier, ratio: 0.13, error: 0.01 }), dedup(), prune());
  return doc;
}
