// CF04 second character: Quaternius "Universal Base Characters" (CC0) retargeted onto the baker's rig contract.
// Not a recolour: a different mesh, body proportions, skeleton and hair. What this does, once, at build time:
//   1. renames the UE-style joints to the J_Bip_* names the baker, emotion tables and contact surfaces use;
//   2. adds the Root / shadow / prop nodes the baker moves;
//   3. writes a 'story' clip by transferring Maya's world-space joint rotations (delta from rest) onto this rest pose, hips travel
//      scaled by the leg-length ratio, so the existing locomotion (stride phase locked to distance) and IK work unchanged;
//   4. attaches a static hair mesh to the head joint, and tints the hair.
// Usage: node build-cf04-character.mjs <pack dir> <out name> [female|male] [hair file]   -> local/cf03/assets/<sha256>, local/cf04/assets/<name>.json
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, textureCompress, unpartition } from '@gltf-transform/functions';
import sharp from 'sharp';
import { openRig, qinv, qmul, qrot } from './cf025-contact.mjs';
import { MAYA_SHA } from './cf035-delivery-plan.mjs';
import { root } from './cf03-film.mjs';

const [pack, outName = 'quat-female', sex = 'female', hairFile = 'Hair_Buns'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
// `pack` may also be a dressed UBC humanoid .glb (local/assets-prepared/character-ubc-female-dressed, CC0 Quaternius outfit already on the 65-joint skeleton): then the clothing and hair it carries are kept and no hair is added (hair file 'none')
const DRESSED = pack.toLowerCase().endsWith('.glb');
const BASE = DRESSED ? pack : join(pack, 'Base Characters', 'Godot - UE', `Superhero_${sex === 'male' ? 'Male' : 'Female'}_FullBody.gltf`);
const HAIR = join(pack, 'Hairstyles', 'Origin at 0', 'glTF (Godot)', `${hairFile}.gltf`);

const NAMES = { pelvis: 'J_Bip_C_Hips', spine_01: 'J_Bip_C_Spine', spine_02: 'J_Bip_C_Chest', spine_03: 'J_Bip_C_UpperChest', neck_01: 'J_Bip_C_Neck', Head: 'J_Bip_C_Head' };
for (const [s, S] of [['l', 'L'], ['r', 'R']]) {
  Object.assign(NAMES, { [`clavicle_${s}`]: `J_Bip_${S}_Shoulder`, [`upperarm_${s}`]: `J_Bip_${S}_UpperArm`, [`lowerarm_${s}`]: `J_Bip_${S}_LowerArm`, [`hand_${s}`]: `J_Bip_${S}_Hand`, [`thigh_${s}`]: `J_Bip_${S}_UpperLeg`, [`calf_${s}`]: `J_Bip_${S}_LowerLeg`, [`foot_${s}`]: `J_Bip_${S}_Foot`, [`ball_${s}`]: `J_Bip_${S}_ToeBase` });
  for (const [f, F] of [['index', 'Index'], ['middle', 'Middle'], ['ring', 'Ring'], ['pinky', 'Little']]) for (const k of [1, 2, 3]) NAMES[`${f}_0${k}_${s}`] = `J_Bip_${S}_${F}${k}`;
  for (const k of [1, 2, 3]) NAMES[`thumb_0${k}_${s}`] = `J_Bip_${S}_Thumb${k}`;
}

// ---- small transform helpers (position p, rotation quaternion q; no scale on joints)
const comp = (a, b) => ({ p: [0, 1, 2].map((i) => a.p[i] + qrot(a.q, b.p)[i]), q: qmul(a.q, b.q) });
const worlds = (nodes, pose) => { const out = new Map(); for (const n of nodes) { const par = n.getParentNode(); out.set(n, par && out.has(par) ? comp(out.get(par), pose.get(n)) : { ...pose.get(n) }); } return out; };
const preorder = (n, out = []) => { out.push(n); n.listChildren().forEach((c) => preorder(c, out)); return out; };

const maya = await openRig(root(`local/cf03/assets/${MAYA_SHA}`), 30);
const mRest = new Map(maya.order.map((n) => [n, { p: [...n.getTranslation()], q: [...n.getRotation()] }]));
const mRestW = maya.world(mRest);

const doc = await io.read(BASE);
const rootNode = doc.getRoot();
const scene = rootNode.listScenes()[0];
const ue = rootNode.listNodes().find((n) => n.getName() === 'root');
console.log('ue root parent:', ue.getParentNode()?.getName() ?? 'scene', 'scene children:', scene.listChildren().map((n) => n.getName()).join(','));
// 1. new Root node with Maya's rest orientation; the UE root joint keeps its world rest transform below it
const Root = doc.createNode('Root').setRotation([0, 1, 0, 0]);
// like Maya's file: the skeleton's Root sits beside the skinned meshes under one Armature node
const arm = scene.listChildren().find((n) => n.getName() === 'Armature') ?? scene;
(arm === scene ? scene : arm).addChild(Root);
const ueRestQ = ue.getRotation();
(ue.getParentNode() ?? scene).removeChild(ue); Root.addChild(ue);
// the baker expects Hips to be a direct child of Root (it writes hips travel in Root's frame): fold the UE root's rotation into the pelvis and re-parent it
const pelvis = ue.listChildren().find((n) => n.getName() === 'pelvis');
const yaw = qinv([0, 1, 0, 0]), pq = pelvis.getRotation(), pt = pelvis.getTranslation();
// (the UE root joint stays as the single skin root, with an identity transform, so Hips still sees Root's frame)
pelvis.setRotation(qmul(yaw, qmul(ueRestQ, pq))).setTranslation(qrot(yaw, qrot(ueRestQ, pt)));
ue.setRotation([0, 0, 0, 1]).setName('ue_root');
for (const n of preorder(Root)) if (NAMES[n.getName()]) n.setName(NAMES[n.getName()]);
// baker-owned helper nodes
for (const nm of ['shadow', 'prop']) Root.addChild(doc.createNode(nm));
// skinned meshes may sit at the scene root: they do not move with Root (skin joints do)
let nodes = preorder(Root);
const rest = new Map(nodes.map((n) => [n, { p: [...n.getTranslation()], q: [...n.getRotation()] }]));
let nRestW = worlds(nodes, rest);
const J = (name) => nodes.find((n) => n.getName() === name);
// facing check: left shoulder must be on +X (character faces +Z); otherwise turn the Root by 180 degrees
if (nRestW.get(J('J_Bip_L_Shoulder')).p[0] < nRestW.get(J('J_Bip_R_Shoulder')).p[0]) { Root.setRotation([0, 0, 0, 1]); ue.setRotation(ueRestQ); nodes = preorder(Root); for (const n of nodes) rest.set(n, { p: [...n.getTranslation()], q: [...n.getRotation()] }); nRestW = worlds(nodes, rest); }
console.log('left shoulder x', nRestW.get(J('J_Bip_L_Shoulder')).p[0].toFixed(3), 'right', nRestW.get(J('J_Bip_R_Shoulder')).p[0].toFixed(3));

// 2. leg-length ratio (hips to ankle height)
const legM = mRestW.get(maya.node('J_Bip_C_Hips')).p[1] - mRestW.get(maya.node('J_Bip_L_Foot')).p[1];
const legN = nRestW.get(J('J_Bip_C_Hips')).p[1] - nRestW.get(J('J_Bip_L_Foot')).p[1];
const ratio = legN / legM;
console.log('leg length: maya', legM.toFixed(3), 'new', legN.toFixed(3), 'ratio', ratio.toFixed(3));

// 3. clip 'story': stand pose around 3.35 s and the long walk 30-42 s (the two ranges the baker reads), 30 fps
const times = []; for (let t = 3.0; t <= 3.7; t += 1 / 30) times.push(+t.toFixed(4)); for (let t = 29.8; t <= 42.2; t += 1 / 30) times.push(+t.toFixed(4));
const mapped = new Map(nodes.map((n) => [n, maya.order.find((m) => m.getName() === n.getName())]).filter(([, m]) => m));
// rest-pose correction: the UE rest has bent knees and an A-pose, Maya's rest is straight; a world-space swing per bone maps
// this rig's rest bone direction onto Maya's, so a Maya delta of identity gives Maya's straight stance, not the bent UE rest
const fromTo = (a, b) => { const la = Math.hypot(...a), lb = Math.hypot(...b); const u = a.map((x) => x / la), v = b.map((x) => x / lb); const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const q = [c[0], c[1], c[2], 1 + d]; const l = Math.hypot(...q) || 1; return d < -0.9999 ? [0, 0, 1, 0] : q.map((x) => x / l); };
const corr = new Map();
for (const [n, m] of mapped) {
  if (!/Leg|Foot|Arm|Hand|Spine|Chest|Neck/.test(n.getName())) continue;
  const c = n.listChildren().find((k) => mapped.has(k)); if (!c) continue;
  const dN = [0, 1, 2].map((i) => nRestW.get(c).p[i] - nRestW.get(n).p[i]), dM = [0, 1, 2].map((i) => mRestW.get(mapped.get(c)).p[i] - mRestW.get(m).p[i]);
  corr.set(n, fromTo(dN, dM));
}
const frames = times.map((t) => {
  const mw = maya.world(maya.sample('story', t)), W = new Map(), local = new Map();
  for (const n of nodes) {
    const par = n.getParentNode(), pw = par && W.get(par), m = mapped.get(n);
    let q;
    if (m) q = qmul(qmul(mw.get(m).q, qinv(mRestW.get(m).q)), qmul(corr.get(n) ?? [0, 0, 0, 1], nRestW.get(n).q));
    else q = pw ? qmul(pw.q, qmul(qinv(nRestW.get(par).q), nRestW.get(n).q)) : nRestW.get(n).q;
    let p = rest.get(n).p;
    if (n.getName() === 'J_Bip_C_Hips') { const dm = [0, 1, 2].map((i) => mw.get(m).p[i] - mRestW.get(m).p[i]); const wp = [0, 1, 2].map((i) => nRestW.get(n).p[i] + ratio * dm[i]); p = qrot(qinv(pw.q), [0, 1, 2].map((i) => wp[i] - pw.p[i])); }
    const lq = pw ? qmul(qinv(pw.q), q) : q;
    local.set(n, { p, q: lq }); W.set(n, pw ? comp(pw, { p, q: lq }) : { p, q: lq });
  }
  return local;
});
// grounding: straightened legs are longer than the bent rest legs, so lift the hips track until the stand pose's lowest ankle
// sits at the rest ankle height (the sole stays on the floor, no feet in the ground)
{ const restAnk = Math.min(nRestW.get(J('J_Bip_L_Foot')).p[1], nRestW.get(J('J_Bip_R_Foot')).p[1]);
  const hipsN = J('J_Bip_C_Hips'), si = times.findIndex((t) => t >= 3.35);
  const W = worlds(nodes, frames[si]); const ank = Math.min(W.get(J('J_Bip_L_Foot')).p[1], W.get(J('J_Bip_R_Foot')).p[1]);
  const dy = restAnk - ank, pw = nRestW.get(hipsN.getParentNode()), up = qrot(qinv(pw.q), [0, dy, 0]);
  for (const f of frames) { const h = f.get(hipsN); h.p = h.p.map((x, i) => x + up[i]); }
  console.log('stand ankle', ank.toFixed(3), 'rest ankle', restAnk.toFixed(3), 'hips lift', dy.toFixed(3)); }
const buffer = rootNode.listBuffers()[0];
const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times.map((t) => t))).setBuffer(buffer);
const clip = doc.createAnimation('story');
for (const n of nodes) {
  const mk = (path, type, data) => { const s = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer)).setInterpolation('LINEAR'); clip.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(n).setTargetPath(path).setSampler(s)); };
  let prev = null; const rot = [];
  for (const f of frames) { let q = f.get(n).q; if (prev && prev.reduce((s, c, i) => s + c * q[i], 0) < 0) q = q.map((c) => -c); prev = q; rot.push(...q); }
  mk('rotation', 'VEC4', rot);
  if (n.getName() === 'J_Bip_C_Hips') mk('translation', 'VEC3', frames.flatMap((f) => f.get(n).p));
}

// 4. hair: skinned rigidly to the head joint in rest world space (like Maya's Hair001), so raw vertex bounds equal placed
// bounds: the composer measures raw POSITION bounds, the renderer measures placed ones, and they must agree
if (!DRESSED) mergeDocuments(doc, await io.read(HAIR)); // a dressed base already carries its hair
const head = J('J_Bip_C_Head');
const skin = rootNode.listSkins()[0], headIdx = skin.listJoints().indexOf(head);
const hairNodes = rootNode.listNodes().filter((n) => n.getName() === hairFile && n.getMesh() && !n.getSkin());
for (const h of hairNodes) {
  const T = h.getTranslation(), R = h.getRotation(), S = h.getScale();
  for (const prim of h.getMesh().listPrimitives()) {
    const pa = prim.getAttribute('POSITION'), a = pa.getArray().slice(), v = [0, 0, 0];
    for (let i = 0; i < a.length; i += 3) { const w = qrot(R, [a[i] * S[0], a[i + 1] * S[1], a[i + 2] * S[2]]); a[i] = w[0] + T[0]; a[i + 1] = w[1] + T[1]; a[i + 2] = w[2] + T[2]; }
    pa.setArray(a);
    const na = prim.getAttribute('NORMAL'); if (na) { const n = na.getArray().slice(); for (let i = 0; i < n.length; i += 3) { const w = qrot(R, [n[i], n[i + 1], n[i + 2]]); n[i] = w[0]; n[i + 1] = w[1]; n[i + 2] = w[2]; } na.setArray(n); }
    const cnt = pa.getCount(), jt = new Uint16Array(cnt * 4), wt = new Float32Array(cnt * 4);
    for (let i = 0; i < cnt; i++) { jt[i * 4] = headIdx; wt[i * 4] = 1; }
    prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(jt).setBuffer(rootNode.listBuffers()[0]));
    prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(wt).setBuffer(rootNode.listBuffers()[0]));
    const m = prim.getMaterial(); if (m) m.setBaseColorFactor([0.42, 0.22, 0.1, 1]);
  }
  for (const sc of rootNode.listScenes()) if (sc.listChildren().includes(h)) sc.removeChild(h);
  h.getParentNode()?.removeChild(h);
  h.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]).setSkin(skin);
  (arm === scene ? scene : arm).addChild(h);
}
console.log('hair meshes attached:', hairNodes.map((h) => h.getName()).join(', ') || 'NONE');
// the skinned body stays at the scene root; make sure every node of the skin's scene hierarchy is reachable from the scene
for (const sc of rootNode.listScenes()) if (sc !== scene) sc.dispose();
// the packaged model must stay small: drop unused and duplicated textures, resize to 1024 px (same format, no new decoder needed)
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, resize: [1024, 1024] }), unpartition());
const glb = await io.writeBinary(doc);
const sha = createHash('sha256').update(glb).digest('hex');
mkdirSync(root('local/cf03/assets'), { recursive: true }); mkdirSync(root('local/cf04/assets'), { recursive: true });
writeFileSync(root(`local/cf03/assets/${sha}`), glb);
writeFileSync(root(`local/cf04/assets/${outName}.json`), JSON.stringify({ sha256: sha, sizeBytes: glb.length, name: outName, source: 'Quaternius Universal Base Characters (Standard), CC0 1.0', pack: 'https://quaternius.itch.io/universal-base-characters', ...(DRESSED ? { dressed: true, outfit: { name: 'Female_Peasant', licence: 'CC0-1.0', author: 'Quaternius', page: 'https://quaternius.itch.io/modular-character-outfits-fantasy', via: 'local/assets-prepared/character-ubc-female-dressed (tools/assets/build-character-family.mjs)' } } : { dressed: false }), ratio, joints: nodes.length }, null, 1));
console.log('written', outName, sha, glb.length, 'bytes');
