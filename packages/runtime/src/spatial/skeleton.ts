/**
 * Skinned-model support that needs no DOM and no GPU (capability `skin3d`, ADR 0081): the bounded check of a skinned GLB
 * before Three.js sees it, and the pure mapping from scene time to clip time. Nothing here decodes pixels or runs a
 * loop: a clip pose is a function of the scene tick alone, so seeking and restarting need no stored state.
 */
import { SPATIAL_LIMITS } from '@vession/protocol';

/** Bounds of a skinned model. 128 joints is the validation ceiling; profile budgets (40 mobile, 80 desktop) are lower. */
export const SKIN_LIMITS = {
  joints: SPATIAL_LIMITS.maxSkinJoints,
  influences: 4,
  clips: SPATIAL_LIMITS.maxClipsPerModel,
  channelsPerClip: 512,
  /** Shape (morph) targets of one mesh, for facial expressions (ADR 0129). */
  morphTargets: 64,
  /** Keyframes summed over every clip of one model. */
  keyframes: 400_000,
  keyframesPerSampler: 8192,
  clipSeconds: 120,
  vertices: 250_000,
  depth: 64,
} as const;

/** Per-profile joint budgets for the skinned representation (AM01/KAI): a skeleton is refused, never truncated. */
export const SKIN_PROFILE_JOINTS = { mobile: 40, desktop: 80 } as const;

export interface SkinnedGlbSummary { joints: number; clips: { name: string; seconds: number; channels: number }[]; vertices: number; jointNames: string[]; rootJoint: number; rootName: string; /** Parent of each joint as an index into the joint list, or -1 for the root. */ jointParents: number[] }
type Json = Record<string, unknown>;
const rec = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const COMPONENT: Record<number, { width: number; read: (v: DataView, at: number) => number; max: number }> = {
  5120: { width: 1, read: (v, a) => v.getInt8(a), max: 127 }, 5121: { width: 1, read: (v, a) => v.getUint8(a), max: 255 },
  5122: { width: 2, read: (v, a) => v.getInt16(a, true), max: 32767 }, 5123: { width: 2, read: (v, a) => v.getUint16(a, true), max: 65535 },
  5125: { width: 4, read: (v, a) => v.getUint32(a, true), max: 0xffffffff }, 5126: { width: 4, read: (v, a) => v.getFloat32(a, true), max: 1 },
};
const TYPE_SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

interface Reader { count: number; per: number; componentType: number; get(i: number, c: number): number }

/** A bounds-checked, read-only view of one accessor. Throws a short sentence when the data does not fit. */
function reader(json: Json, bin: Uint8Array, index: unknown, label: string): Reader {
  const a = rec(arr(json['accessors'])[index as number]);
  const bv = rec(arr(json['bufferViews'])[a['bufferView'] as number]);
  const comp = COMPONENT[a['componentType'] as number], per = TYPE_SIZE[a['type'] as string];
  const count = a['count'];
  if (!comp || !per || !Number.isInteger(count) || (count as number) < 1 || a['sparse'] !== undefined || bv['buffer'] !== 0) throw new Error(`${label}: unsupported accessor`);
  const stride = (bv['byteStride'] as number | undefined) ?? comp.width * per;
  const start = ((bv['byteOffset'] as number | undefined) ?? 0) + ((a['byteOffset'] as number | undefined) ?? 0);
  const n = count as number;
  if (!(Number.isInteger(start) && start >= 0 && stride >= comp.width * per && start + stride * (n - 1) + comp.width * per <= bin.byteLength)) throw new Error(`${label}: data runs past the model`);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const normalized = a['normalized'] === true && a['componentType'] !== 5126;
  return { count: n, per, componentType: a['componentType'] as number, get: (i, c) => { const v = comp.read(view, start + i * stride + c * comp.width); return normalized ? Math.max(v / comp.max, -1) : v; } };
}

/**
 * Validate a skinned GLB's skin, hierarchy, vertex influences and animation clips. `json` is the already-parsed JSON chunk
 * and `bin` the binary chunk of a GLB that `inspectGlb` accepted. Returns a summary, or a problem sentence.
 */
export function checkSkinnedGlb(json: Json, bin: Uint8Array | null): { ok: true; summary: SkinnedGlbSummary } | { ok: false; problem: string } {
  try { return { ok: true, summary: check(json, bin) }; } catch (e) { return { ok: false, problem: e instanceof Error ? e.message : 'the skinned model is not valid' }; }
}

function check(json: Json, bin: Uint8Array | null): SkinnedGlbSummary {
  if (!bin) throw new Error('a skinned model needs its binary chunk');
  const nodes = arr(json['nodes']).map(rec);
  const skins = arr(json['skins']).map(rec);
  if (skins.length !== 1) throw new Error(`a skinned model has exactly one skin; this has ${skins.length}`);
  const skin = skins[0]!;
  const joints = arr(skin['joints']);
  if (joints.length < 1 || joints.length > SKIN_LIMITS.joints) throw new Error(`the skeleton has ${joints.length} joints; the limit is ${SKIN_LIMITS.joints} and a skeleton is never truncated`);
  const jointSet = new Set<number>();
  for (const j of joints) {
    if (!Number.isInteger(j) || (j as number) < 0 || (j as number) >= nodes.length) throw new Error('a joint names a node that does not exist');
    if (jointSet.has(j as number)) throw new Error('a joint is listed twice');
    jointSet.add(j as number);
  }
  // Hierarchy: one parent per node, no cycles, bounded depth.
  const parent = new Array<number>(nodes.length).fill(-1);
  nodes.forEach((n, i) => {
    for (const c of arr(n['children'])) {
      if (!Number.isInteger(c) || (c as number) < 0 || (c as number) >= nodes.length || c === i) throw new Error('a node has an invalid child');
      if (parent[c as number] !== -1) throw new Error('a node has two parents');
      parent[c as number] = i;
    }
  });
  for (let i = 0; i < nodes.length; i++) {
    let depth = 0;
    for (let at = i; at !== -1; at = parent[at]!) { if (++depth > SKIN_LIMITS.depth) throw new Error('the node hierarchy is cyclic or deeper than 64'); }
  }
  for (const [i, n] of nodes.entries()) {
    const finite = (v: unknown, len: number): boolean => v === undefined || (Array.isArray(v) && v.length === len && v.every((x) => typeof x === 'number' && Number.isFinite(x)));
    if (!finite(n['translation'], 3) || !finite(n['rotation'], 4) || !finite(n['scale'], 3) || !finite(n['matrix'], 16)) throw new Error(`node ${i} has a non-finite transform`);
    const q = n['rotation'] as number[] | undefined;
    if (q && Math.abs(Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) - 1) > 0.05) throw new Error(`node ${i} has a rotation that is not a unit quaternion`);
    const s = n['scale'] as number[] | undefined;
    if (s && s.some((x) => x === 0)) throw new Error(`node ${i} has a zero scale`);
  }
  const roots = [...jointSet].filter((j) => !jointSet.has(parent[j]!));
  if (roots.length !== 1) throw new Error(`the skeleton must have exactly one root joint; this has ${roots.length}`);
  // Inverse bind matrices.
  if (skin['inverseBindMatrices'] === undefined) throw new Error('the skin has no inverse bind matrices');
  const ibm = reader(json, bin, skin['inverseBindMatrices'], 'inverse bind matrices');
  if (ibm.per !== 16 || ibm.componentType !== 5126 || ibm.count !== joints.length) throw new Error('inverse bind matrices must be one float MAT4 per joint');
  for (let i = 0; i < ibm.count; i++) {
    for (let c = 0; c < 16; c++) if (!Number.isFinite(ibm.get(i, c))) throw new Error('an inverse bind matrix is not finite');
    if (Math.abs(ibm.get(i, 3)) > 1e-4 || Math.abs(ibm.get(i, 7)) > 1e-4 || Math.abs(ibm.get(i, 11)) > 1e-4 || Math.abs(ibm.get(i, 15) - 1) > 1e-4) throw new Error('an inverse bind matrix is not affine');
  }
  // Vertex influences: four per vertex, indices inside the skin, finite non-negative weights that sum to one.
  let vertices = 0;
  for (const mesh of arr(json['meshes']).map(rec)) {
    for (const p of arr(mesh['primitives']).map(rec)) {
      const attrs = rec(p['attributes']);
      if (attrs['JOINTS_1'] !== undefined || attrs['WEIGHTS_1'] !== undefined) throw new Error(`more than ${SKIN_LIMITS.influences} bone influences per vertex are not supported`);
      if ((attrs['JOINTS_0'] === undefined) !== (attrs['WEIGHTS_0'] === undefined)) throw new Error('a primitive has joints without weights, or the reverse');
      if (attrs['JOINTS_0'] === undefined) continue;
      const j = reader(json, bin, attrs['JOINTS_0'], 'joint indices'), w = reader(json, bin, attrs['WEIGHTS_0'], 'weights');
      if (j.per !== 4 || w.per !== 4 || j.count !== w.count || (j.componentType !== 5121 && j.componentType !== 5123)) throw new Error('joint indices must be four bytes or shorts and weights four values per vertex');
      vertices += j.count;
      if (vertices > SKIN_LIMITS.vertices) throw new Error('the model has too many skinned vertices');
      for (let v = 0; v < j.count; v++) {
        let sum = 0;
        for (let c = 0; c < 4; c++) {
          const weight = w.get(v, c);
          if (!Number.isFinite(weight) || weight < 0) throw new Error('a vertex weight is negative or not finite');
          if (weight > 0 && j.get(v, c) >= joints.length) throw new Error('a vertex names a joint outside the skin');
          sum += weight;
        }
        if (Math.abs(sum - 1) > 0.02) throw new Error('a vertex has weights that do not sum to one');
      }
    }
  }
  // Animation clips.
  const clips: SkinnedGlbSummary['clips'] = [];
  let keyframes = 0;
  const animations = arr(json['animations']).map(rec);
  if (animations.length > SKIN_LIMITS.clips) throw new Error(`more than ${SKIN_LIMITS.clips} clips`);
  for (const [ai, an] of animations.entries()) {
    const channels = arr(an['channels']).map(rec), samplers = arr(an['samplers']).map(rec);
    if (channels.length > SKIN_LIMITS.channelsPerClip) throw new Error(`clip ${ai} has too many channels`);
    let seconds = 0;
    const done = new Set<string>();
    for (const ch of channels) {
      const target = rec(ch['target']), path = target['path'], node = target['node'];
      const morph = path === 'weights';
      if (!morph && path !== 'translation' && path !== 'rotation' && path !== 'scale') throw new Error(`clip ${ai} animates "${String(path).slice(0, 20)}"; only translation, rotation, scale and morph weights are supported`);
      // Morph weights belong to a mesh with shape targets (a face), every other channel to a joint.
      const shapes = morph ? arr(rec(arr(json['meshes'])[rec(nodes[node as number])['mesh'] as number])['primitives']).map((q) => arr(rec(q)['targets']).length) : [];
      const targets = shapes[0] ?? 0;
      if (morph && (!targets || targets > SKIN_LIMITS.morphTargets || shapes.some((n) => n !== targets))) throw new Error(`clip ${ai} animates morph weights of a node without 1 to ${SKIN_LIMITS.morphTargets} shape targets`);
      if (!morph && (!Number.isInteger(node) || !jointSet.has(node as number))) throw new Error(`clip ${ai} animates a node that is not a joint`);
      if (rec(target['extensions'])['KHR_animation_pointer'] !== undefined) throw new Error('animation pointers are not supported');
      const key = `${node}:${path}`;
      if (done.has(key)) throw new Error(`clip ${ai} animates one joint channel twice`);
      done.add(key);
      const sampler = samplers[ch['sampler'] as number];
      if (!sampler) throw new Error(`clip ${ai} names a missing sampler`);
      const interpolation = sampler['interpolation'] ?? 'LINEAR';
      if (interpolation !== 'LINEAR' && interpolation !== 'STEP') throw new Error(`clip ${ai} uses ${String(interpolation).slice(0, 20)} interpolation; only LINEAR and STEP are supported`);
      const input = reader(json, bin, sampler['input'], 'clip times'), output = reader(json, bin, sampler['output'], 'clip values');
      if (input.per !== 1 || input.componentType !== 5126 || input.count > SKIN_LIMITS.keyframesPerSampler) throw new Error(`clip ${ai} has invalid or too many keyframe times`);
      if (output.count !== input.count * (morph ? targets : 1) || output.componentType !== 5126 || output.per !== (morph ? 1 : path === 'rotation' ? 4 : 3)) throw new Error(`clip ${ai} has values that do not match its times`);
      let last = -Infinity;
      for (let i = 0; i < input.count; i++) {
        const t = input.get(i, 0);
        if (!Number.isFinite(t) || t < 0 || t <= last) throw new Error(`clip ${ai} has keyframe times that are not finite, non-negative and increasing`);
        last = t;
        let norm = 0;
        for (let k = 0; morph && k < targets; k++) { const v = output.get(i * targets + k, 0); if (!(v >= -1 && v <= 2)) throw new Error(`clip ${ai} has a morph weight outside -1..2`); }
        for (let c = 0; !morph && c < output.per; c++) { const v = output.get(i, c); if (!Number.isFinite(v)) throw new Error(`clip ${ai} has a non-finite value`); norm += v * v; }
        if (path === 'rotation' && Math.abs(Math.sqrt(norm) - 1) > 0.05) throw new Error(`clip ${ai} has a rotation that is not a unit quaternion`);
      }
      seconds = Math.max(seconds, last);
      keyframes += input.count;
    }
    if (seconds > SKIN_LIMITS.clipSeconds) throw new Error(`clip ${ai} is longer than ${SKIN_LIMITS.clipSeconds} s`);
    clips.push({ name: typeof an['name'] === 'string' ? an['name'].slice(0, 64) : `clip${ai}`, seconds, channels: channels.length });
  }
  if (keyframes > SKIN_LIMITS.keyframes) throw new Error('the clips hold too many keyframes');
  const at = new Map((joints as number[]).map((j, i) => [j, i] as const));
  const jointParents = (joints as number[]).map((j) => at.get(parent[j]!) ?? -1);
  return { jointParents, joints: joints.length, clips, vertices, jointNames: joints.map((j) => String(rec(nodes[j as number])['name'] ?? '').slice(0, 64)), rootJoint: roots[0]!, rootName: String(rec(nodes[roots[0]!])['name'] ?? '').slice(0, 64) };
}

/** Which representation a profile can draw: the skinned one only when the whole skeleton fits its joint budget. */
export function skinRepresentation(joints: number, profile: keyof typeof SKIN_PROFILE_JOINTS): 'skinned' | 'schematic' {
  return joints <= SKIN_PROFILE_JOINTS[profile] ? 'skinned' : 'schematic';
}

/** What `evaluateSpatial` reports for an object with a running `CLIP` track: raw clip time, before the clip's length is known. */
export interface SpatialClipState { index: number; seconds: number; loop: boolean }

/**
 * Local time inside a clip of `duration` seconds for a raw time since the clip started: looped (wrapped) or held at the end.
 * Deterministic and stateless, so a reverse seek and a loop edge give the same pose as playing through.
 */
export function clipLocalTime(seconds: number, duration: number, loop: boolean): number {
  if (!(duration > 0) || !Number.isFinite(seconds) || seconds <= 0) return 0;
  if (!loop) return Math.min(seconds, duration);
  const r = seconds % duration;
  return r < 1e-9 && seconds > 0 ? 0 : r;
}
