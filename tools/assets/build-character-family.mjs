// AD05: offline ingestion of the humanoid character family. Authoring-time only; reads local files, fetches nothing.
//   npm run build && node tools/assets/bake-character.mjs <extracted Quaternius dir> && node tools/assets/build-character-family.mjs <same dir> <outfit dir>
// From the pinned male desktop GLB and the CC0 sources it derives: female desktop (clips RETARGETED, her rest pose differs),
// male and female mobile (<= 40 joints, ~7k triangles, finger weights merged into the hand), dressed male (the default) and
// female, and an original humanoid robot. <outfit dir> holds the glTF "Outfits" of Modular Character Outfits - Fantasy [Standard]
// with their textures, plus the "Rigged to Head Bone" glTF hairstyles of Universal Base Characters [Standard] (all CC0).
// GLBs go to local/assets-prepared/ (git-ignored); rig profiles, asset records and the family manifest to knowledge/characters/.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { Rig, qaxisAngle, qconj, qfromTo, qmul, qnorm, qrot, qslerp, validateRig } from '../../packages/runtime/dist/world/index.js';
import { checkRigProfile } from '../../tools/build/dist/character/index.js';
import { humanoidRig } from '../../tools/build/dist/character/rigs.js';
import { classifyRig, compatibilityFromRig } from '../../tools/build/dist/foundation/compatibility.js';

const src = process.argv[2];
if (!src) throw new Error('usage: node tools/assets/build-character-family.mjs <extracted-dir>');
const KB = 'knowledge/characters';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 1) + '\n');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;

const limits = readJson(join(KB, 'humanoid-limits-v1.json'));
const male = readJson(join(KB, 'character-ubc-ual-humanoid.asset.json'));
const maleProfile = readJson(join(KB, 'humanoid-ubc65.rig.json'));
const maleBytes = readFileSync(male.file);
if (sha(maleBytes) !== male.sha256) throw new Error('the baked male GLB does not match its pinned digest; run bake-character.mjs');

// ---------- small math ----------
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), mul = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), unit = (a) => mul(a, 1 / (len(a) || 1));
const r6 = (v) => v.map((x) => +x.toFixed(6) + 0);
const rad = Math.PI / 180;
const xform = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]); // column-major mat4

// ---------- skeleton <-> runtime rig ----------
function skeleton(doc) {
  const skin = doc.getRoot().listSkins()[0], joints = skin.listJoints();
  const parentOf = new Map();
  for (const n of doc.getRoot().listNodes()) for (const c of n.listChildren()) parentOf.set(c, n);
  return { skin, joints, names: joints.map((j) => j.getName()), parent: joints.map((j) => joints.indexOf(parentOf.get(j))) };
}
/** The runtime RigSpec of a GLB skeleton: bone ids are the source joint names, roles are the canonical camelCase names. */
function rigSpec(id, doc, roles) {
  const s = skeleton(doc), roleOf = new Map(Object.entries(roles).map(([r, j]) => [j, r]));
  return { id, revision: 1, representation: 'skinned', effectors: [], bones: s.joints.map((j, i) => ({
    id: s.names[i], ...(s.parent[i] >= 0 ? { parent: s.names[s.parent[i]] } : {}), ...(roleOf.has(s.names[i]) ? { role: roleOf.get(s.names[i]) } : {}),
    pos: j.getTranslation(), rot: qnorm(j.getRotation()) })) };
}
const worldOf = (rig) => new Map([...rig.world()].map(([id, t]) => [id, { p: [t.px, t.py, t.pz], q: [t.qx, t.qy, t.qz, t.qw] }]));

// ---------- clips ----------
const CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Interact'];
const channelsOf = (anim) => anim.listChannels().map((c) => ({ joint: c.getTargetNode().getName(), path: c.getTargetPath(), mode: c.getSampler().getInterpolation(), times: [...c.getSampler().getInput().getArray()], values: [...c.getSampler().getOutput().getArray()] }));
function addClip(doc, name, channels) {
  const anim = doc.createAnimation(name), buffer = doc.getRoot().listBuffers()[0];
  const nodes = new Map(skeleton(doc).joints.map((j) => [j.getName(), j]));
  for (const c of channels) {
    const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(c.times)).setBuffer(buffer);
    const output = doc.createAccessor().setType(c.path === 'rotation' ? 'VEC4' : 'VEC3').setArray(new Float32Array(c.values)).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(c.mode);
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(c.joint)).setTargetPath(c.path).setSampler(sampler));
  }
}
function sample(c, t) {
  const n = c.path === 'rotation' ? 4 : 3, at = (i) => c.values.slice(i * n, i * n + n);
  let i = 0; while (i + 1 < c.times.length && c.times[i + 1] <= t) i++;
  if (i + 1 >= c.times.length || c.mode === 'STEP' || t <= c.times[i]) return at(i);
  const u = (t - c.times[i]) / (c.times[i + 1] - c.times[i]);
  return n === 4 ? qslerp(qnorm(at(i)), qnorm(at(i + 1)), u) : add(at(i), mul(sub(at(i + 1), at(i)), u));
}
/** Same joint family, different rest pose: the runtime's rest-aligned rule (ADR 0089) applied to every key. Bone lengths stay the target's. */
function retargetClip(channels, srcRig, dstRig) {
  const ratio = worldOf(dstRig).get('pelvis').p[1] / worldOf(srcRig).get('pelvis').p[1];
  return channels.map((c) => {
    const s = srcRig.bone(c.joint), d = dstRig.bone(c.joint);
    if (c.path === 'scale') return c;
    if (c.path === 'translation') {
      const values = c.times.flatMap((_, i) => (c.joint === 'pelvis' ? add(d.pos, mul(sub(c.values.slice(i * 3, i * 3 + 3), s.pos), ratio)) : d.pos));
      return { ...c, values };
    }
    const Rs = srcRig.restWorldQ(c.joint), Rt = dstRig.restWorldQ(c.joint);
    const values = c.times.flatMap((_, i) => {
      const delta = qmul(qconj(s.rot), qnorm(c.values.slice(i * 4, i * 4 + 4)));
      return qnorm(qmul(d.rot, qmul(qmul(qconj(Rt), qmul(qmul(Rs, delta), qconj(Rs))), Rt)));
    });
    return { ...c, values };
  });
}

// ---------- geometry ----------
/** Every skinned vertex in the bind pose, with the joint that owns most of it. */
function vertices(doc) {
  const s = skeleton(doc), out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh || !node.getSkin()) continue;
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION'), jn = p.getAttribute('JOINTS_0'), wt = p.getAttribute('WEIGHTS_0');
      for (let i = 0; i < pos.getCount(); i++) {
        const j = jn.getElement(i, []), w = wt.getElement(i, []);
        out.push({ p: pos.getElement(i, []), joint: s.names[j[w.indexOf(Math.max(...w))]] });
      }
    }
  }
  return out;
}
const triangles = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
function trimAttributes(doc) {
  for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) for (const s of p.listSemantics()) if (/^TEXCOORD_[1-9]|^COLOR_[1-9]/.test(s)) p.setAttribute(s, null);
}
async function reduce(doc, target) {
  await doc.transform(weld());
  for (const error of [0.002, 0.01, 0.03, 0.08]) {
    const now = triangles(doc); if (now <= target * 1.05) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: target / now, error }));
  }
  await doc.transform(prune());
}
/** Mobile skeleton: drop finger and leaf joints; their weights go to the nearest kept ancestor (the hand). */
function dropJoints(doc, drop) {
  const s = skeleton(doc), kept = s.joints.filter((_, i) => !drop(s.names[i]));
  const remap = s.joints.map((_, i) => { let at = i; while (drop(s.names[at])) at = s.parent[at]; return kept.indexOf(s.joints[at]); });
  const buffer = doc.getRoot().listBuffers()[0], ibm = s.skin.getInverseBindMatrices().getArray();
  for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const jn = p.getAttribute('JOINTS_0'), wt = p.getAttribute('WEIGHTS_0'), count = jn.getCount();
    const joints = new Uint8Array(count * 4), weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const sum = new Map(), j = jn.getElement(i, []), w = wt.getElement(i, []);
      for (let k = 0; k < 4; k++) if (w[k] > 0) sum.set(remap[j[k]], (sum.get(remap[j[k]]) ?? 0) + w[k]);
      const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4), total = top.reduce((n, x) => n + x[1], 0);
      top.forEach(([joint, weight], k) => { joints[i * 4 + k] = joint; weights[i * 4 + k] = weight / total; });
    }
    p.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(joints).setBuffer(buffer));
    p.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(weights).setBuffer(buffer));
  }
  const matrices = new Float32Array(kept.flatMap((j) => [...ibm.slice(s.joints.indexOf(j) * 16, s.joints.indexOf(j) * 16 + 16)]));
  for (const anim of doc.getRoot().listAnimations()) for (const c of anim.listChannels()) if (drop(c.getTargetNode().getName())) { c.getSampler().dispose(); c.dispose(); }
  const gone = s.joints.filter((j) => !kept.includes(j));
  for (const j of gone) s.skin.removeJoint(j);
  s.skin.setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(matrices).setBuffer(buffer));
  for (const j of gone) j.dispose();
}

// ---------- anchors, proxies, limits ----------
const SIDES = [['L', 'l'], ['R', 'r']];
function measure(doc, roles) {
  const s = skeleton(doc), verts = vertices(doc), world = worldOf(Rig.from(rigSpec('m', doc, roles)));
  const ibm = s.skin.getInverseBindMatrices().getArray();
  const local = (joint, p) => r6(xform(ibm.slice(s.names.indexOf(joint) * 16, s.names.indexOf(joint) * 16 + 16), p));
  const of = (...rs) => verts.filter((v) => rs.some((r) => roles[r] === v.joint));
  const best = (list, score) => list.reduce((a, v) => (a === null || score(v) > score(a) ? v : a), null);
  const anchors = {}, note = 'measured from the mesh, unreviewed';
  const put = (id, role, p) => { if (p && roles[role]) anchors[id] = { role, offset: local(roles[role], p), note }; };
  put('head_top', 'head', best(of('head'), (v) => v.p[1])?.p);
  for (const [S] of SIDES) {
    const hand = of(`hand${S}`);
    if (hand.length) put(`palm${S}`, `hand${S}`, mul(hand.reduce((a, v) => add(a, v.p), [0, 0, 0]), 1 / hand.length));
    for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      const role = `${f}3${S}`; if (!roles[role]) continue;
      const leaf = s.names.filter((n, i) => s.names[s.parent[i]] === roles[role]);
      const tip = verts.filter((v) => v.joint === roles[role] || leaf.includes(v.joint));
      put(`${f}Tip${S}`, role, best(tip, (v) => len(sub(v.p, world.get(roles[role]).p)))?.p);
    }
    const foot = of(`foot${S}`, `toe${S}`);
    if (!foot.length) continue;
    const floor = Math.min(...foot.map((v) => v.p[1])), low = foot.filter((v) => v.p[1] < floor + 0.03);
    put(`heel${S}`, `foot${S}`, best(low, (v) => -v.p[2]).p);
    put(`toeTip${S}`, roles[`toe${S}`] ? `toe${S}` : `foot${S}`, best(foot, (v) => v.p[2]).p);
  }
  const segments = [['hips', 'spine'], ['spine', 'chest'], ['chest', 'neck'], ['neck', 'head'], ['head', null],
    ...SIDES.flatMap(([S]) => [[`upperArm${S}`, `forearm${S}`], [`forearm${S}`, `hand${S}`], [`hand${S}`, null], [`thigh${S}`, `shin${S}`], [`shin${S}`, `foot${S}`], [`foot${S}`, null]])];
  const proxies = segments.flatMap(([role, child]) => {
    const own = of(role); if (!own.length) return [];
    const a = world.get(roles[role]).p;
    const b = child && roles[child] ? world.get(roles[child]).p : mul(own.reduce((x, v) => add(x, v.p), [0, 0, 0]), 1 / own.length);
    const ab = sub(b, a), d = own.map((v) => { const t = Math.max(0, Math.min(1, dot(sub(v.p, a), ab) / (dot(ab, ab) || 1))); return len(sub(v.p, add(a, mul(ab, t)))); }).sort((x, y) => x - y);
    return [{ role, shape: 'capsule', a: local(roles[role], a), b: local(roles[role], b), radius: +d[Math.floor(d.length * 0.9)].toFixed(4), note }];
  });
  return { anchors, proxies, world };
}
/** Pinky-to-index direction of a rig with finger joints. */
function radialOf(rig, world, side) {
  const a = rig.boneOfRole(`index1${side}`), b = rig.boneOfRole(`pinky1${side}`);
  if (!a || !b) throw new Error(`${rig.id}: no finger joints and no thumb-side hint for hand ${side}`);
  return unit(sub(world.get(a).p, world.get(b).p));
}
/** Per-rig axis mapping: neutral anatomical axes carried into each bone's local frame, with the rest pose's own angle as offset. */
function jointLimits(rigId, rig, world, radialHint) {
  const out = {}, over = limits.overrides[rigId] ?? {};
  const at = (role) => (rig.boneOfRole(role) ? world.get(rig.boneOfRole(role)).p : null);
  // The convention says palms forward, but these rigs rest palms down: take the hand's real frame from its thumb side (radial).
  const handFrame = (side) => {
    const along = unit(sub(at(`middle1${side}`) ?? at(`fingers${side}`) ?? at(`hand${side}`), at(`middle1${side}`) ?? at(`fingers${side}`) ? at(`hand${side}`) : at(`forearm${side}`)));
    const radial = radialHint?.[side] ?? radialOf(rig, world, side);
    const flat = unit(sub(radial, mul(along, dot(radial, along))));
    const first = qfromTo([0, -1, 0], along), from = qrot(first, [side === 'R' ? -1 : 1, 0, 0]);
    const cross = [from[1] * flat[2] - from[2] * flat[1], from[2] * flat[0] - from[0] * flat[2], from[0] * flat[1] - from[1] * flat[0]];
    return qnorm(qmul(qaxisAngle(along, Math.atan2(dot(cross, along), dot(from, flat))), first));
  };
  const dirOf = (role) => { // direction of a segment: toward its first role-mapped child
    const id = rig.boneOfRole(role), child = rig.spec.bones.find((b) => b.parent === id);
    return child ? unit(sub(world.get(child.id).p, world.get(id).p)) : null;
  };
  for (const [joint, def] of Object.entries(limits.joints)) for (const base of def.roles) for (const side of def.sided ? ['L', 'R'] : ['']) {
    const role = base + side, id = rig.boneOfRole(role); if (!id) continue;
    const mirror = (a) => (side === 'R' ? [a[0], -a[1], -a[2]] : a);
    const neutral = /spine|chest|neck|head/.test(base) ? [0, 1, 0] : base === 'clavicle' ? [side === 'R' ? -1 : 1, 0, 0] : base === 'foot' || base === 'toe' ? [0, 0, 1] : [0, -1, 0];
    const parentDir = unit(sub(world.get(id).p, world.get(rig.bone(id).parent ?? id).p));
    const dir = dirOf(role) ?? parentDir;
    // Arms rest out to the side: carry the arm-down axes into this rig's rest direction. Torso and feet rest at neutral.
    const carry = /hand|thumb|index|middle|ring|pinky/.test(base) ? handFrame(side) : /upperArm|forearm|thigh|shin/.test(base) ? qfromTo(neutral, def.chain ? parentDir : dir) : [0, 0, 0, 1];
    const dofs = def.dof.map(([name, axis, lo, hi], i) => {
      const [min, max] = over[joint]?.[name] ?? [lo, hi];
      let offset = 0;
      const angle = (from, to, a) => { const p = (v) => sub(v, mul(a, dot(v, a))), x = p(from), y = p(to); if (len(x) < 0.3 || len(y) < 0.3) return 0; const c = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; return Math.atan2(dot(c, a), dot(x, y)) / rad; };
      if (def.chain) offset = angle(parentDir, dir, unit(qrot(carry, mirror(axis))));
      else if ((joint === 'shoulder' && name === 'abduction') || (joint === 'hip' && i < 2)) offset = angle(neutral, dir, mirror(axis));
      return { name, axis: r6(qrot(qconj(rig.restWorldQ(id)), unit(qrot(carry, mirror(axis))))), min, max, restOffset: +offset.toFixed(2) };
    });
    const [d] = dofs;
    const runtime = dofs.length === 1
      ? { kind: 'hinge', axis: d.axis, min: +((d.min - d.restOffset) * rad).toFixed(4), max: +((d.max - d.restOffset) * rad).toFixed(4) }
      : { kind: 'ball', maxAngle: +Math.min(Math.PI, Math.max(...dofs.flatMap((x) => [Math.abs(x.min - x.restOffset), Math.abs(x.max - x.restOffset)])) * rad).toFixed(4) };
    out[role] = { joint, dofs, runtime };
  }
  return out;
}

// ---------- records ----------
const FINGER = /^(thumb|index|middle|ring|pinky)_/;
const ROBOT_DIMENSIONS = (world, roles) => {
  const d = (a, b) => +len(sub(world.get(roles[a]).p, world.get(roles[b]).p)).toFixed(4);
  return { upperArm: d('upperArmL', 'forearmL'), forearm: d('forearmL', 'handL'), thigh: d('thighL', 'shinL'), shin: d('shinL', 'footL') };
};
const records = [];
async function emit({ assetId, rigId, doc, roles, quality, dir, rights, provenance, derivedFrom, retargeted, extra, radial }) {
  const bytes = Buffer.from(await io.writeBinary(doc));
  const out = `local/assets-prepared/${dir}`; mkdirSync(out, { recursive: true });
  const report = inspectGlb(new Uint8Array(bytes), { skinned: true });
  if (!report.ok) throw new Error(`${assetId}: ${report.problem}`);
  writeFileSync(join(out, 'humanoid.glb'), bytes);
  const spec = rigSpec(rigId, doc, roles), problems = validateRig(spec);
  if (problems.length) throw new Error(`${rigId}: ${problems.join('; ')}`);
  const rig = Rig.from(spec), { anchors, proxies, world } = measure(doc, roles);
  const s = skeleton(doc), tris = triangles(doc), verts = vertices(doc);
  const budget = quality === 'mobile' ? { joints: 40, triangles: 7500 } : { joints: 80, triangles: 14500 };
  if (s.names.length > budget.joints || tris > budget.triangles) throw new Error(`${assetId}: ${s.names.length} joints, ${tris} triangles is over the ${quality} budget`);
  const size = [0, 1, 2].map((k) => Math.max(...verts.map((v) => v.p[k])) - Math.min(...verts.map((v) => v.p[k])));
  const fingers = Boolean(roles.index1L);
  const asset = { schema: 'vession.character-asset/1', assetId, revision: 1, rigId, family: 'humanoid', quality, fingers, file: `${out}/humanoid.glb`, sha256: sha(bytes), bytes: bytes.length, triangles: tris, joints: s.names.length,
    fitMetres: +Math.max(...size).toFixed(4), clips: report.skin.clips.map((c) => c.name), rights, provenance, ...(derivedFrom ? { derivedFrom } : {}), ...(retargeted ? { retargeted } : {}), ...extra };
  const roleGroups = fingers ? Object.fromEntries(SIDES.flatMap(([S]) => [[`thumb${S}`, [1, 2, 3].map((n) => `thumb${n}${S}`)], [`fingers${S}`, ['index', 'middle', 'ring', 'pinky'].flatMap((f) => [1, 2, 3].map((n) => `${f}${n}${S}`))]])) : undefined;
  const profile = { schema: 'vession.rig-profile/1', rigId, roleSet: 'humanoid', assetId, assetRevision: 1, units: 'metres', axes: { up: '+y', forward: '+z' }, rootMotion: 'in-place: root joint translation is dropped at load',
    requiredRoles: maleProfile.requiredRoles, roles, ...(roleGroups ? { roleGroups } : {}), anchors, collisionProxies: proxies,
    jointLimitProfile: { profileId: limits.profileId, revision: limits.revision, status: limits.anatomicalAccuracy }, jointLimits: jointLimits(rigId, rig, world, radial),
    restPose: Object.fromEntries(s.joints.map((j) => [j.getName(), { t: r6(j.getTranslation()), r: r6(j.getRotation()) }])) };
  const bad = checkRigProfile(profile, report.skin);
  if (bad.length) throw new Error(`${rigId}: ${bad.map((b) => b.message).join('; ')}`);
  records.push({ asset, profile, rig, world, roles });
  return asset;
}

// ---------- male desktop: the pinned GLB, profile enriched ----------
const maleDoc = await io.readBinary(new Uint8Array(maleBytes));
const maleRig = Rig.from(rigSpec('male', maleDoc, maleProfile.roles));
const maleRoles = maleProfile.roles;
{
  const { anchors, proxies, world } = measure(maleDoc, maleRoles);
  const groups = Object.fromEntries(SIDES.flatMap(([S]) => [[`thumb${S}`, [1, 2, 3].map((n) => `thumb${n}${S}`)], [`fingers${S}`, ['index', 'middle', 'ring', 'pinky'].flatMap((f) => [1, 2, 3].map((n) => `${f}${n}${S}`))]]));
  Object.assign(maleProfile, { roleGroups: groups, anchors: { ...maleProfile.anchors, ...anchors }, collisionProxies: proxies,
    jointLimitProfile: { profileId: limits.profileId, revision: limits.revision, status: limits.anatomicalAccuracy }, jointLimits: jointLimits(maleProfile.rigId, maleRig, world) });
  delete maleProfile.jointLimitsNote;
  writeJson(join(KB, 'humanoid-ubc65.rig.json'), maleProfile);
  records.push({ asset: { ...male, family: 'humanoid', quality: 'desktop', fingers: true, fitMetres: 1.8 }, profile: maleProfile, rig: maleRig, world, roles: maleRoles });
  writeJson(join(KB, 'character-ubc-ual-humanoid.asset.json'), records[0].asset);
}

// ---------- female desktop ----------
const lib = await io.read(join(src, 'UAL1_Standard.glb'));
const femaleDoc = await io.read(join(src, 'Superhero_Female_FullBody.gltf'));
if (JSON.stringify(skeleton(femaleDoc).names) !== JSON.stringify(skeleton(maleDoc).names)) throw new Error('the female skeleton does not have the male joint list');
for (const m of femaleDoc.getRoot().listMaterials()) {
  const base = m.getBaseColorTexture(), name = base?.getURI() || base?.getName() || '';
  if (!/Superhero_Female_Dark|Eye_Brown/.test(name)) m.setBaseColorTexture(null);
  m.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setMetallicFactor(0).setRoughnessFactor(0.7);
}
await femaleDoc.transform(prune());
for (const t of femaleDoc.getRoot().listTextures()) t.setImage(new Uint8Array(await sharp(Buffer.from(t.getImage())).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer())).setMimeType('image/png');
// One binary chunk: everything in the first buffer.
const buffer = femaleDoc.getRoot().listBuffers()[0];
for (const a of femaleDoc.getRoot().listAccessors()) a.setBuffer(buffer);
for (const extra of femaleDoc.getRoot().listBuffers().slice(1)) extra.dispose();
trimAttributes(femaleDoc);
await reduce(femaleDoc, 14000);
const femaleRig = Rig.from(rigSpec('female', femaleDoc, maleRoles));
const libRig = Rig.from(rigSpec('library', lib, maleRoles));
for (const name of CLIPS) addClip(femaleDoc, name, retargetClip(channelsOf(lib.getRoot().listAnimations().find((a) => a.getName() === name)), libRig, femaleRig));
const fileSha = (n) => sha(readFileSync(join(src, n)));
const femaleProvenance = { sources: [
  { name: 'Universal Base Characters[Standard].zip', author: 'Quaternius', page: 'https://quaternius.itch.io/universal-base-characters', licence: 'CC0-1.0', files: Object.fromEntries(['Superhero_Female_FullBody.gltf', 'Superhero_Female_FullBody.bin', 'T_Superhero_Female_Dark_BaseColor.png', 'T_Eye_Brown.png', 'License_Standard.txt'].map((n) => [n, fileSha(n)])) },
  male.provenance.sources[1]],
  conversion: 'Normal, roughness and hair maps and extra UV/colour sets dropped; textures <= 1024 px; simplified to the desktop budget; clips retargeted from the library rest pose to this rest pose (pelvis motion scaled by height).' };
const rights = (approvedBy) => ({ ...male.rights, approvedBy });
const female = await emit({ assetId: 'character-ubc-female', rigId: 'humanoid-ubc65f', doc: femaleDoc, roles: maleRoles, quality: 'desktop', dir: 'character-ubc-female', rights: rights('KAI decision 2026-12-07 (AD05)'), provenance: femaleProvenance, retargeted: { from: 'humanoid-ubc65', review: 'unreviewed' } });

// ---------- mobile variants ----------
const handRadial = Object.fromEntries(records.map((r) => [r.asset.assetId, { L: radialOf(r.rig, r.world, 'L'), R: radialOf(r.rig, r.world, 'R') }]));
const mobileRoles = Object.fromEntries(Object.entries(maleRoles).filter(([, j]) => !FINGER.test(j)));
for (const [base, bytes, assetId, rigId] of [[male, maleBytes, 'character-ubc-male-mobile', 'humanoid-ubc23m'], [female, readFileSync(female.file), 'character-ubc-female-mobile', 'humanoid-ubc23f']]) {
  const doc = await io.readBinary(new Uint8Array(bytes));
  dropJoints(doc, (n) => FINGER.test(n) || /_leaf/.test(n));
  trimAttributes(doc);
  await reduce(doc, 7000);
  await emit({ assetId, rigId, doc, roles: mobileRoles, quality: 'mobile', dir: assetId, rights: rights('KAI decision 2026-12-07 (AD05)'), provenance: base.provenance, radial: handRadial[base.assetId],
    derivedFrom: { assetId: base.assetId, revision: base.revision, sha256: base.sha256, steps: 'finger and leaf joints removed, weights merged into the hand; mesh simplified' } });
}

// ---------- dressed variants (CC0 outfit pack + head-rigged hair) ----------
// The outfits ship without a head ("only the head of the model is required"): the base character's head, eyes and eyebrows are cut at
// the neck and rebound from the base bind pose onto the outfit's, joint by joint, so they sit where the outfit's skeleton puts them.
// Same 65 joint names, so weights and joint indices carry over unchanged. Clothing alone is simplified; the face keeps its geometry.
const mat4mul = (a, b) => Array.from({ length: 16 }, (_, i) => { const c = Math.floor(i / 4), r = i % 4; return a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; });
function affineInverse(m) { // column-major affine: inverse of the 3x3 block, then the translation
  const [a, b, c, , d, e, f, , g, h, i] = m, det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  const r = [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det, 0, (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det, 0, (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det, 0, 0, 0, 0, 1];
  for (let k = 0; k < 3; k++) r[12 + k] = -(r[k] * m[12] + r[4 + k] * m[13] + r[8 + k] * m[14]);
  return r;
}
const textureFrom = (doc, srcTexture, name) => doc.createTexture(name).setImage(srcTexture.getImage()).setMimeType(srcTexture.getMimeType());
function piece(srcDoc, meshName, keep = () => true) {
  const prims = srcDoc.getRoot().listNodes().filter((n) => n.getMesh() && (n.getName() === meshName || n.getMesh().getName() === meshName)).flatMap((n) => n.getMesh().listPrimitives());
  if (!prims.length) throw new Error(`no mesh "${meshName}" in the source`);
  const names = skeleton(srcDoc).names;
  return prims.map((p) => {
    const idx = p.getIndices().getArray(), jn = p.getAttribute('JOINTS_0'), wt = p.getAttribute('WEIGHTS_0');
    const ok = Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, v) => keep(jn.getElement(v, []).map((j) => names[j]), wt.getElement(v, [])));
    const tris = []; for (let t = 0; t < idx.length; t += 3) if (ok[idx[t]] && ok[idx[t + 1]] && ok[idx[t + 2]]) tris.push(idx[t], idx[t + 1], idx[t + 2]);
    return { srcDoc, prim: p, tris };
  });
}
/** Copy the kept triangles of a skinned primitive into `doc`, moving every vertex from the source bind pose to the target's. */
function addPiece(doc, mesh, { srcDoc, prim, tris }, material) {
  const src = skeleton(srcDoc), dst = skeleton(doc);
  if (JSON.stringify(src.names) !== JSON.stringify(dst.names)) throw new Error('a dressed piece does not use the outfit skeleton');
  const sIbm = src.skin.getInverseBindMatrices().getArray(), dIbm = dst.skin.getInverseBindMatrices().getArray();
  const M = src.names.map((_, j) => mat4mul(affineInverse([...dIbm.slice(j * 16, j * 16 + 16)]), [...sIbm.slice(j * 16, j * 16 + 16)]));
  const order = [...new Set(tris)], at = new Map(order.map((v, i) => [v, i]));
  const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), UV = prim.getAttribute('TEXCOORD_0'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
  const pos = [], nor = [], uv = [], joints = [], weights = [];
  for (const v of order) {
    const p = P.getElement(v, []), n = N.getElement(v, []), j = J.getElement(v, []), w = W.getElement(v, []);
    const bp = [0, 0, 0], bn = [0, 0, 0];
    for (let k = 0; k < 4; k++) if (w[k] > 0) {
      const m = M[j[k]], q = xform(m, p), r = [0, 1, 2].map((row) => m[row] * n[0] + m[4 + row] * n[1] + m[8 + row] * n[2]);
      for (let c = 0; c < 3; c++) { bp[c] += w[k] * q[c]; bn[c] += w[k] * r[c]; }
    }
    pos.push(...bp); nor.push(...unit(bn)); if (UV) uv.push(...UV.getElement(v, [])); joints.push(...j); weights.push(...w);
  }
  const buf = doc.getRoot().listBuffers()[0], acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buf);
  const out = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor)))
    .setAttribute('JOINTS_0', acc('VEC4', new Uint16Array(joints))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(weights)))
    .setIndices(acc('SCALAR', new Uint16Array(tris.map((v) => at.get(v))))).setMaterial(material);
  if (UV) out.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)));
  mesh.addPrimitive(out);
}
const HEAD_JOINTS = new Set(['Head', 'neck_01']);
const headOnly = (names, w) => names.reduce((s, n, k) => s + (HEAD_JOINTS.has(n) ? w[k] : 0), 0) >= 0.5;
const pieceTris = (ps) => ps.reduce((n, p) => n + p.tris.length / 3, 0);
async function dressed({ outfit, base, baseMesh, skin, hair, hairTint, browTint }) {
  const doc = await io.read(join(OUTFIT, `${outfit}.gltf`)), baseDoc = await io.read(join(src, `${base}.gltf`)), hairDoc = await io.read(join(OUTFIT, `${hair}.gltf`));
  const buffer = doc.getRoot().listBuffers()[0];
  for (const a of doc.getRoot().listAccessors()) a.setBuffer(buffer);
  for (const extra of doc.getRoot().listBuffers().slice(1)) extra.dispose();
  // Materials: base colour only, flat factors for the rest (as the other variants).
  for (const m of doc.getRoot().listMaterials()) m.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setMetallicFactor(0).setRoughnessFactor(0.85);
  // The pieces that keep their geometry: the head cut at the neck, eyes, eyebrows and hair.
  const pieces = [piece(baseDoc, baseMesh, headOnly), piece(baseDoc, 'Eyes'), piece(baseDoc, 'Eyebrows'), piece(hairDoc, hair)];
  // Clothing (and hands) to the desktop budget less the head pieces. reduce() prunes, so the new materials come after it.
  trimAttributes(doc);
  await reduce(doc, 14000 - pieces.reduce((n, ps) => n + pieceTris(ps), 0));
  const skinImage = readFileSync(join(OUTFIT, `T_Regular_${skin}_Dark_BaseColor.png`));
  let skinMat = doc.getRoot().listMaterials().find((m) => /^MI_Regular_/.test(m.getName()));
  if (!skinMat) skinMat = doc.createMaterial(`MI_Regular_${skin}`).setMetallicFactor(0);
  skinMat.setBaseColorTexture(doc.createTexture('skin').setImage(new Uint8Array(skinImage)).setMimeType('image/png')).setRoughnessFactor(0.6);
  const baseColour = (ps) => ps[0].prim.getMaterial().getBaseColorTexture(); // the piece's own base colour map, never a normal map
  const eyeTex = baseColour(pieces[1]), hairTex = baseColour(pieces[3]);
  const hairMat = doc.createMaterial('MI_Hair').setBaseColorTexture(textureFrom(doc, hairTex, 'hair')).setBaseColorFactor([...hairTint, 1]).setMetallicFactor(0).setRoughnessFactor(0.7);
  const browMat = doc.createMaterial('MI_Brows').setBaseColorTexture(textureFrom(doc, hairTex, 'brows')).setBaseColorFactor([...browTint, 1]).setMetallicFactor(0).setRoughnessFactor(0.75);
  const eyeMat = doc.createMaterial('MI_Eyes').setBaseColorTexture(textureFrom(doc, eyeTex, 'eyes')).setMetallicFactor(0).setRoughnessFactor(0.3);
  const materials = [skinMat, eyeMat, browMat, hairMat];
  const mesh = doc.createMesh('Head'), node = doc.createNode('Head').setMesh(mesh).setSkin(skeleton(doc).skin);
  doc.getRoot().listScenes()[0].addChild(node);
  pieces.forEach((ps, i) => { for (const p of ps) addPiece(doc, mesh, p, materials[i]); });
  for (const t of doc.getRoot().listTextures()) {
    const side = /skin|eyes|hair|brows/.test(t.getName()) ? 1024 : 2048;
    t.setImage(new Uint8Array(await sharp(Buffer.from(t.getImage())).resize(side, side, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer())).setMimeType('image/png');
  }
  await doc.transform(prune());
  return { doc, hairFiles: [`${hair}.gltf`, `${hair}.bin`, hairTex.getURI()] };
}
const OUTFIT = process.argv[3];
if (!OUTFIT) throw new Error('usage: node tools/assets/build-character-family.mjs <extracted-dir> <outfit-dir>');
const outfitSha = (n) => sha(readFileSync(join(OUTFIT, n)));
const outfitSource = (files) => ({ name: 'Modular Character Outfits - Fantasy[Standard].zip', author: 'Quaternius', page: 'https://quaternius.itch.io/modular-character-outfits-fantasy', licence: 'CC0-1.0', files: Object.fromEntries([...files, 'License_Standard.txt'].map((n) => [n, outfitSha(n)])) });
const hairSource = (files) => ({ name: 'Universal Base Characters[Standard].zip (Hairstyles/Rigged to Head Bone)', author: 'Quaternius', page: 'https://quaternius.itch.io/universal-base-characters', licence: 'CC0-1.0', files: Object.fromEntries(files.map((n) => [n, outfitSha(n)])) });
const DRESSED_NOTE = 'Head, eyes and eyebrows cut at the neck from the base character and rebound onto the outfit bind pose; hair rigged to the head bone; clothing simplified to the desktop budget; base colour textures only (skin and hair <= 1024 px, clothing <= 2048 px).';
{
  const { doc, hairFiles } = await dressed({ outfit: 'Male_Peasant', base: 'Superhero_Male_FullBody', baseMesh: 'SuperHero_Male', skin: 'Male', hair: 'Hair_SimpleParted', hairTint: [0.2, 0.12, 0.07], browTint: [0.16, 0.1, 0.06] });
  for (const name of CLIPS) addClip(doc, name, channelsOf(lib.getRoot().listAnimations().find((a) => a.getName() === name))); // same skeleton as the library: copied by joint name, as the base male
  await emit({ assetId: 'character-ubc-male-dressed', rigId: 'humanoid-ubc65d', doc, roles: maleRoles, quality: 'desktop', dir: 'character-ubc-male-dressed', rights: rights('KAI decision 2026-12-08 (AD05 dressed default)'),
    provenance: { sources: [male.provenance.sources[0], outfitSource(['Male_Peasant.gltf', 'Male_Peasant.bin', 'T_Peasant_BaseColor.png', 'T_Regular_Male_Dark_BaseColor.png']), hairSource(hairFiles), male.provenance.sources[1]], conversion: `${DRESSED_NOTE} Clips copied by joint name from the in-place library.` },
    extra: { outfit: 'peasant', default: true } });
}
{
  const { doc, hairFiles } = await dressed({ outfit: 'Female_Peasant', base: 'Superhero_Female_FullBody', baseMesh: 'Superhero_Female', skin: 'Female', hair: 'Hair_Buns', hairTint: [0.34, 0.16, 0.08], browTint: [0.24, 0.12, 0.06] });
  const rig = Rig.from(rigSpec('female-dressed', doc, maleRoles));
  for (const name of CLIPS) addClip(doc, name, retargetClip(channelsOf(lib.getRoot().listAnimations().find((a) => a.getName() === name)), libRig, rig));
  await emit({ assetId: 'character-ubc-female-dressed', rigId: 'humanoid-ubc65fd', doc, roles: maleRoles, quality: 'desktop', dir: 'character-ubc-female-dressed', rights: rights('KAI decision 2026-12-08 (AD05 dressed default)'),
    provenance: { sources: [femaleProvenance.sources[0], outfitSource(['Female_Peasant.gltf', 'Female_Peasant.bin', 'T_Peasant_BaseColor.png', 'T_Regular_Female_Dark_BaseColor.png']), hairSource(hairFiles), male.provenance.sources[1]], conversion: `${DRESSED_NOTE} Clips retargeted from the library rest pose to this rest pose (as the female).` },
    retargeted: { from: 'humanoid-ubc65', review: 'unreviewed' }, extra: { outfit: 'peasant' } });
}

// ---------- original robot ----------
const ROBOT_RADIAL = { L: [0, 0, 1], R: [0, 0, 1] }; // thumbs forward, palms down
{
  const spec = humanoidRig({ id: 'robot' }), robot = Rig.from(spec), rw = worldOf(robot);
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene('robot');
  const root = doc.createNode('root'); scene.addChild(root);
  const nodes = new Map([['root', root]]);
  for (const b of spec.bones) { const n = doc.createNode(b.id).setTranslation(b.pos); nodes.set(b.id, n); nodes.get(b.parent ?? 'root').addChild(n); }
  const names = ['root', ...spec.bones.map((b) => b.id)], jointPos = (n) => (n === 'root' ? [0, 0, 0] : rw.get(n).p);
  const parts = { body: [], trim: [] };
  const box = (bone, centre, size, group = 'body') => parts[group].push({ joint: names.indexOf(bone), centre: add(jointPos(bone), centre), size });
  box('hips', [0, 0, 0], [0.26, 0.12, 0.16], 'trim'); box('spine', [0, 0.09, 0], [0.18, 0.18, 0.12]); box('chest', [0, 0.12, 0], [0.36, 0.26, 0.2]);
  box('neck', [0, 0.05, 0], [0.07, 0.1, 0.07], 'trim'); box('head', [0, 0.1, 0], [0.19, 0.19, 0.18]); box('head', [0.045, 0.12, 0.095], [0.04, 0.03, 0.01], 'trim'); box('head', [-0.045, 0.12, 0.095], [0.04, 0.03, 0.01], 'trim');
  for (const [S, x] of [['L', 1], ['R', -1]]) {
    box(`upperArm${S}`, [x * 0.14, 0, 0], [0.25, 0.09, 0.09]); box(`forearm${S}`, [x * 0.13, 0, 0], [0.23, 0.075, 0.075], 'trim'); box(`hand${S}`, [x * 0.035, 0, 0], [0.07, 0.035, 0.08]);
    box(`fingers${S}`, [x * 0.035, 0, 0], [0.07, 0.025, 0.075], 'trim'); box(`thumb${S}`, [x * 0.025, 0, 0.02], [0.055, 0.025, 0.025], 'trim');
    box(`thigh${S}`, [0, -0.22, 0], [0.12, 0.4, 0.12]); box(`shin${S}`, [0, -0.22, 0], [0.095, 0.4, 0.095], 'trim'); box(`foot${S}`, [0, -0.025, 0.05], [0.11, 0.05, 0.22]);
  }
  const mesh = doc.createMesh('robot');
  for (const [group, colour] of [['body', [0.75, 0.78, 0.82, 1]], ['trim', [0.09, 0.2, 0.35, 1]]]) {
    const pos = [], nor = [], joints = [], weights = [], idx = [];
    for (const part of parts[group]) for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3, first = pos.length / 3;
      for (const [a, b] of sign > 0 ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
        const p = [0, 0, 0], n = [0, 0, 0]; p[axis] = sign; p[u] = a; p[v] = b; n[axis] = sign;
        pos.push(...p.map((c, k) => part.centre[k] + (c * part.size[k]) / 2)); nor.push(...n); joints.push(part.joint, 0, 0, 0); weights.push(1, 0, 0, 0);
      }
      idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buf);
    mesh.addPrimitive(doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor)))
      .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(joints))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(weights))).setIndices(acc('SCALAR', new Uint16Array(idx)))
      .setMaterial(doc.createMaterial(group).setBaseColorFactor(colour).setMetallicFactor(0.4).setRoughnessFactor(0.45)));
  }
  const skin = doc.createSkin('robot').setSkeleton(root).setInverseBindMatrices(doc.createAccessor().setType('MAT4').setBuffer(buf).setArray(new Float32Array(names.flatMap((n) => { const p = jointPos(n); return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1]; }))));
  for (const n of names) skin.addJoint(nodes.get(n));
  scene.addChild(doc.createNode('body').setMesh(mesh).setSkin(skin));

  // Shared roles: the same library motion drives the robot through camelCase roles, clamped to the robot's own mechanical limits.
  const sw = worldOf(libRig), limited = jointLimits('robot-mk1', robot, rw, ROBOT_RADIAL);
  const limitedRig = Rig.from({ ...spec, bones: spec.bones.map((b) => (b.role && limited[b.role] ? { ...b, limit: limited[b.role].runtime } : b)) });
  const sourceRole = (role) => (role.startsWith('fingers') ? `middle1${role.at(-1)}` : /^thumb[LR]$/.test(role) ? `thumb1${role.at(-1)}` : role);
  const child = { upperArmL: 'forearmL', forearmL: 'handL', handL: 'middle1L', thighL: 'shinL', shinL: 'footL', upperArmR: 'forearmR', forearmR: 'handR', handR: 'middle1R', thighR: 'shinR', shinR: 'footR' };
  const robotChild = { handL: [1, 0, 0], handR: [-1, 0, 0] };
  const align = (role) => { // rotate the robot's rest segment onto the source's rest segment, so differing rest poses do not add up
    const c = child[role]; if (!c) return [0, 0, 0, 1];
    const from = robotChild[role] ?? unit(sub(rw.get(robot.boneOfRole(c)).p, rw.get(robot.boneOfRole(role)).p));
    return qfromTo(from, unit(sub(sw.get(libRig.boneOfRole(c)).p, sw.get(libRig.boneOfRole(role)).p)));
  };
  const ratio = rw.get('hips').p[1] / sw.get('pelvis').p[1];
  for (const name of CLIPS) {
    const channels = channelsOf(lib.getRoot().listAnimations().find((a) => a.getName() === name));
    const end = Math.max(...channels.map((c) => c.times.at(-1))), frames = Math.round(end * 30) + 1;
    const times = Array.from({ length: frames }, (_, i) => (end * i) / (frames - 1));
    const tracks = new Map(spec.bones.map((b) => [b.id, []])), hip = [];
    for (const t of times) {
      const pose = { rot: {} }; let pelvis = libRig.bone('pelvis').pos;
      for (const c of channels) {
        if (c.path === 'rotation') pose.rot[c.joint] = qnorm(qmul(qconj(libRig.bone(c.joint).rot), qnorm(sample(c, t))));
        if (c.path === 'translation' && c.joint === 'pelvis') pelvis = sample(c, t);
      }
      const at = libRig.world(pose), q = (id) => { const x = at.get(id); return [x.qx, x.qy, x.qz, x.qw]; };
      const world = new Map(), local = {};
      for (const id of robot.order) {
        const b = robot.bone(id), s = libRig.boneOfRole(sourceRole(b.role));
        const parent = b.parent ? world.get(b.parent) : [0, 0, 0, 1];
        const wanted = s ? qmul(qmul(q(s), qconj(libRig.restWorldQ(s))), align(sourceRole(b.role))) : parent;
        local[id] = limitedRig.clamp({ rot: { [id]: qnorm(qmul(qconj(parent), wanted)) } }).rot[id];
        world.set(id, qnorm(qmul(parent, local[id])));
        tracks.get(id).push(...local[id]);
      }
      const root = libRig.bone('root');
      hip.push(...add(robot.bone('hips').pos, mul(qrot(root.rot, sub(pelvis, libRig.bone('pelvis').pos)), ratio)));
    }
    addClip(doc, name, [...[...tracks].map(([joint, values]) => ({ joint, path: 'rotation', mode: 'LINEAR', times, values })), { joint: 'hips', path: 'translation', mode: 'LINEAR', times, values: hip }]);
  }
  const roles = { root: 'root', ...Object.fromEntries(spec.bones.map((b) => [b.role, b.id])) };
  await emit({ assetId: 'character-vession-robot', rigId: 'robot-mk1', doc, roles, quality: 'desktop', dir: 'character-vession-robot',
    rights: { sourceLicence: 'original (generated by this script)', commercialUse: 'owned by the project', trainingUse: 'not assessed', consent: 'not applicable', approvedForUse: true, approvedBy: 'KAI decision 2026-12-07 (AD05)' },
    provenance: { sources: [male.provenance.sources[1]], conversion: 'Mesh and skeleton generated here from humanoidRig(); motion retargeted from the CC0 library through shared roles and clamped to the robot limits.' },
    retargeted: { from: 'humanoid-ubc65', review: 'unreviewed' }, extra: { fingers: false, quality: 'both' }, radial: ROBOT_RADIAL });
}

// ---------- compatibility and manifest ----------
const core = maleProfile.requiredRoles.filter((r) => r !== 'root');
const compat = (r) => compatibilityFromRig(r.rig.spec, { rigFamily: r.profile.rigId, referenceDimensions: ROBOT_DIMENSIONS(r.world, r.roles), jointRoles: r === records[0] ? core : r.rig.roles(), contactAnchors: Object.keys(r.profile.anchors).filter((a) => /^(palm|heel)/.test(a)), minScale: 0.7, maxScale: 1.3 });
const motion = compat(records[0]);
const classes = records.map((r) => {
  const scene = compat(r);
  if (r === records[0]) scene.jointRoles = r.rig.roles();
  const draft = { ...motion, retargetProfiles: [{ profileId: `${motion.rigFamily}-to-${scene.rigFamily}`, targetFamily: scene.rigFamily, targetRevision: scene.rigRevision, targetHierarchy: scene.hierarchy, targetRestPose: scene.restPose, minScale: 0.7, maxScale: 1.3 }] };
  return { assetId: r.asset.assetId, rigId: r.profile.rigId, direct: classifyRig(motion, scene).class, withDraftRetargetProfile: classifyRig(draft, scene).class };
});
for (const r of records.slice(1)) {
  writeJson(join(KB, `${r.asset.assetId}.asset.json`), r.asset);
  writeJson(join(KB, `${r.profile.rigId}.rig.json`), r.profile);
}
const manifest = { schema: 'vession.character-family/1', family: 'humanoid', note: 'One character family; other articulated bodies get their own families and limit profiles.', limitProfile: 'humanoid-limits-v1.json',
  defaultAssetId: records.find((r) => r.asset.default)?.asset.assetId ?? records[0].asset.assetId,
  variants: records.map((r) => ({ assetId: r.asset.assetId, rigId: r.profile.rigId, quality: r.asset.quality, fingers: r.asset.fingers, joints: r.asset.joints, triangles: r.asset.triangles, bytes: r.asset.bytes, sha256: r.asset.sha256 })),
  compatibilityFromMale: classes, retargetReview: 'draft profiles; unreviewed, so not approved reuse' };
writeJson(join(KB, 'family-humanoid.json'), manifest);
console.log(JSON.stringify({ variants: manifest.variants.map((v) => v.assetId), classes }));
