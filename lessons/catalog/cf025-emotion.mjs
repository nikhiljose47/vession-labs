// CF02.5 emotions (build time only): face morphs, posture, arm gesture, breathing and tears recorded as one ordinary clip.
// Written for the CF02 Maya rig (VRoid, packed with `maya-faces`): she faces +Z, her left is +X, morph targets are named
// target_<VRM blend shape index>. Playback only plays the clip, so seek and replay are deterministic.
import { writeFile, rm } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { add, axisAngle, mix, mul, openRig, qinv, qrot, smooth, sub } from './cf025-contact.mjs';
import { sphere } from './cf025-mesh.mjs';

const MORPH = { angry: 'target_0', fun: 'target_1', joy: 'target_2', sorrow: 'target_3', surprised: 'target_4', blink: 'target_12', aah: 'target_29' };
const HEAD = 'J_Bip_C_Head';
const wave = (t, hz, phase = 0) => Math.sin(Math.PI * 2 * hz * t + phase);
const burst = (t, hz) => Math.max(0, wave(t, hz)) ** 2;

// Angles in degrees: lean and nod are forward positive, shake is a head turn, shrug raises both shoulders.
// Hands are wrist offsets from where they hang, in metres: [outwards, up, forward]; a `face` hand goes to the eye.
export const EMOTIONS = Object.freeze({
  angry: {
    face: (t) => ({ angry: 1, aah: 0.45 * burst(t, 1.1) }),
    lean: (t) => 9 + 2 * wave(t, 0.9), nod: () => 9, shake: (t) => 5 * wave(t, 2.2), shrug: (t) => 7 + 3 * wave(t, 0.9),
    hands: { L: [0.09, 0.1, 0.12], R: [0.09, 0.1, 0.12] }, fist: 1,
  },
  sad: {
    face: () => ({ sorrow: 1, blink: 0.28 }),
    lean: (t) => 10 + 1.5 * wave(t, 0.28), nod: () => 15, shake: (t) => 2 * wave(t, 0.2), shrug: () => -5,
    hands: { L: [-0.03, 0.02, 0.07], R: [-0.03, 0.02, 0.07] },
  },
  crying: {
    face: (t) => ({ sorrow: 1, blink: 0.55 + 0.35 * burst(t, 0.45), aah: 0.5 * burst(t, 2.4) * burst(t + 0.3, 0.4) }),
    lean: (t) => 10 + 4 * burst(t, 2.4) * burst(t + 0.3, 0.4), nod: (t) => 15 + 3 * burst(t, 2.4), shake: (t) => 3 * wave(t, 0.35), shrug: (t) => 10 * burst(t, 2.4),
    hands: { L: [-0.1, 0.22, 0.16], R: 'face' }, tears: true,
  },
  joy: {
    face: (t) => ({ joy: 1, aah: 0.12 + 0.12 * burst(t, 1.6) }),
    lean: () => -3, nod: (t) => -7 + 3 * wave(t, 1.6), shake: (t) => 4 * wave(t, 0.8), shrug: (t) => 4 * burst(t, 1.6),
    hands: { L: [-0.1, 0.34, 0.17], R: [-0.1, 0.34, 0.17] }, bounce: (t) => 0.022 * burst(t, 1.6),
  },
  surprised: {
    face: () => ({ surprised: 1, aah: 0.35 }),
    lean: () => -7, nod: () => -5, shake: () => 0, shrug: () => 9,
    hands: { L: [0.05, 0.3, 0.2], R: [0.05, 0.3, 0.2] },
  },
});

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** The node that carries the face's morph targets. */
const faceOf = (root) => root.listNodes().find((n) => n.getMesh()?.listPrimitives()[0].listTargets().length);

/** Four tear drops, each on its own joint under the head, with the face surface they run down. */
async function addTears(inPath, outPath) {
  const document = await io.read(inPath), root = document.getRoot(), buffer = root.listBuffers()[0];
  const named = (n) => root.listNodes().find((x) => x.getName() === n);
  const head = named(HEAD), skin = root.listSkins()[0], faceNode = faceOf(root);
  const world = (n) => n.getWorldTranslation();
  // The head bone is turned at rest, so offsets from it have to be expressed in its own axes.
  const inHead = (p) => qrot(qinv(head.getWorldRotation()), sub(p, world(head)));
  const eyes = { L: world(named('J_Adj_L_FaceEye')), R: world(named('J_Adj_R_FaceEye')) };
  // Front of the face along a vertical line, from the face mesh itself, so a drop stays on the cheek.
  const points = faceNode.getMesh().listPrimitives().flatMap((p) => { const a = p.getAttribute('POSITION'); return Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])); });
  const front = (x, y) => Math.max(...points.filter((p) => Math.abs(p[0] - x) < 0.012 && Math.abs(p[1] - y) < 0.012).map((p) => p[2]), -Infinity);
  const material = document.createMaterial('tear').setBaseColorFactor([0.72, 0.87, 1, 0.9]).setAlphaMode('BLEND').setRoughnessFactor(0.1).setMetallicFactor(0);
  material.setExtension('KHR_materials_unlit', document.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === 'KHR_materials_unlit')).createUnlit());
  const old = skin.getInverseBindMatrices().getArray();
  const matrices = [...old];
  const drops = [];
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 'R' : 'L', eye = eyes[side];
    const x = eye[0] * 1.6, top = eye[1] - 0.018;
    const path = Array.from({ length: 9 }, (_, k) => {
      const y = top - (k / 8) * 0.075, z = front(x, y);
      return [x, y, z];
    }).filter((p) => Number.isFinite(p[2])).map(([px, py, pz]) => [px, py, pz + 0.006]);
    const joint = document.createNode(`tear${i}`).setTranslation(inHead(path[0]));
    head.addChild(joint);
    skin.addJoint(joint);
    const index = skin.listJoints().length - 1;
    const bind = path[0];
    matrices.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -bind[0], -bind[1], -bind[2], 1);
    const ball = sphere(0.0065, 8, 6);
    const positions = ball.positions.map((v, k) => bind[k % 3] + (k % 3 === 1 ? v * 1.5 : v));
    const count = positions.length / 3;
    const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    parts.push(document.createPrimitive().setMaterial(material)
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(positions)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(ball.positions.map((v) => v / 0.0065))))
      .setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(Array.from({ length: count }, () => [index, 0, 0, 0]).flat())))
      .setAttribute('WEIGHTS_0', accessor('VEC4', new Float32Array(Array.from({ length: count }, () => [1, 0, 0, 0]).flat())))
      .setIndices(accessor('SCALAR', new Uint16Array(ball.indices))));
    drops.push({ name: `tear${i}`, path: path.map(inHead), delay: [0, 0.55, 1.1, 1.65][i] });
  }
  skin.getInverseBindMatrices().setArray(new Float32Array(matrices));
  const mesh = document.createMesh('tears');
  parts.forEach((p) => mesh.addPrimitive(p));
  root.listScenes()[0].addChild(document.createNode('tears').setMesh(mesh).setSkin(skin));
  await writeFile(outPath, await io.writeBinary(document));
  return { drops, triangles: drops.length * 96 };
}

/**
 * Record `sequence` ([{ emotion, seconds, strength? }]) on the Maya rig as one clip.
 * Each part eases in from neutral, holds and eases out. Returns what was written and measured.
 */
export async function emote(inPath, outPath, { sequence, from = { clip: 'story', second: 3.35 }, fps = 30 }) {
  const staged = `${outPath}.tears.glb`;
  const { drops, triangles } = await addTears(inPath, staged);
  const rig = await openRig(staged, fps);
  const base = rig.sample(from.clip, from.second);
  const baseWorld = rig.world(base);
  const node = rig.node;
  const at = (n, w = baseWorld) => w.get(node(n)).p;
  const face = faceOf(rig.document.getRoot());
  const targets = face.getMesh().getExtras().targetNames;
  const total = sequence.reduce((s, p) => s + p.seconds, 0);
  const frames = Math.round(total * fps) + 1;
  const poses = [], weights = [], tearScales = drops.map(() => []);
  let worstReachM = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    let start = 0, part = sequence[0];
    for (const p of sequence) { part = p; if (t < start + p.seconds) break; start += p.seconds; }
    const local = Math.min(part.seconds, t - start);
    const e = EMOTIONS[part.emotion];
    if (!e) throw new Error(`unknown emotion ${part.emotion}`);
    const strength = part.strength ?? 1;
    const k = strength * smooth(local, 0.25, 1.25) * (1 - smooth(local, part.seconds - 0.7, part.seconds));
    // The face leads the body slightly.
    const kf = strength * smooth(local, 0.1, 0.8) * (1 - smooth(local, part.seconds - 0.8, part.seconds - 0.1));

    const pose = new Map([...base].map(([n, v]) => [n, { p: [...v.p], q: [...v.q] }]));
    const turn = (n, axis, degrees) => rig.turn(pose, node(n), axisAngle(axis, degrees * Math.PI / 180));
    const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
    const breath = 0.8 * wave(t, 0.25);
    const lean = e.lean(local) * k;
    turn('J_Bip_C_Spine', X, lean * 0.4);
    turn('J_Bip_C_Chest', X, lean * 0.35 + breath);
    turn('J_Bip_C_UpperChest', X, lean * 0.25);
    turn('J_Bip_C_Neck', X, e.nod(local) * k * 0.45);
    turn(HEAD, X, e.nod(local) * k * 0.55 - lean * 0.2);
    turn(HEAD, Y, e.shake(local) * k);
    turn('J_Bip_L_Shoulder', Z, e.shrug(local) * k);
    turn('J_Bip_R_Shoulder', Z, -e.shrug(local) * k);
    if (e.bounce) pose.get(node('J_Bip_C_Hips')).p[1] += e.bounce(local) * k;

    for (const side of ['L', 'R']) {
      const out = side === 'L' ? 1 : -1;
      const chain = ['UpperArm', 'LowerArm', 'Hand'].map((b) => node(`J_Bip_${side}_${b}`));
      const hang = at(`J_Bip_${side}_Hand`);
      const want = e.hands[side];
      let goal, pole;
      if (want === 'face') {
        // Under the eye, in front of the cheek, with a small wiping motion.
        const w = rig.world(pose);
        const eye = w.get(node(`J_Adj_${side}_FaceEye`)).p;
        goal = add(eye, [out * (0.035 + 0.012 * wave(t, 0.8)), -0.1, 0.1]);
        pole = [out * 0.6, -1, 0.2];
      } else {
        goal = add(hang, [out * want[0], want[1], want[2]]);
        pole = [out, -0.4, -0.7];
      }
      if (k > 0.001) worstReachM = Math.max(worstReachM, rig.reach(pose, chain, mix(rig.world(pose).get(chain[2]).p, goal, k), pole));
      // Curl the fingers towards the palm.
      const curl = (e.fist ? 65 : 12) * k;
      for (const finger of ['Index', 'Middle', 'Ring', 'Little']) for (let j = 1; j <= 3; j++) {
        const joint = node(`J_Bip_${side}_${finger}${j}`);
        const hand = rig.world(pose).get(chain[2]).q;
        const restHand = baseWorld.get(chain[2]).q;
        const axis = qrot(hand, qrot(qinv(restHand), Z));
        rig.turn(pose, joint, axisAngle(axis, -out * curl * Math.PI / 180));
      }
    }

    // Tears: appear below the eye, run down the cheek, then drop.

    for (const [i, drop] of drops.entries()) {
      const age = e.tears ? (local - 0.9 - drop.delay) % 2.2 : -1;
      const alive = e.tears && local - 0.9 - drop.delay >= 0 && local < part.seconds - 0.9 && age < 2.0;
      const run = smooth(age, 0.2, 1.5) * (drop.path.length - 1);
      const j = Math.min(drop.path.length - 2, Math.floor(run));
      let p = mix(drop.path[j], drop.path[j + 1], run - j);
      const falling = Math.max(0, age - 1.5);
      p = add(p, mul([0, -1, 0], 0.5 * 4 * falling * falling));
      pose.get(node(drop.name)).p = p;
      const size = alive ? smooth(age, 0, 0.25) : 0;
      tearScales[i].push(size, size, size);
    }


    const mixWeights = e.face(local);
    const blink = Math.max(0, ...[0.15, 2.9].map((c) => 1 - Math.abs((local % 4.4) - c) / 0.1));
    const named = Object.fromEntries(Object.entries(mixWeights).map(([n, v]) => [MORPH[n], v * kf]));
    named[MORPH.blink] = Math.min(1, Math.max(named[MORPH.blink] ?? 0, mixWeights.surprised ? 0 : blink));
    weights.push(...targets.map((n) => named[n] ?? 0));
    poses.push(pose);
  }
  const glb = await rig.write('emotions', poses, null, {
    weights: new Map([[face, weights]]),
    scales: new Map(drops.map((d, i) => [node(d.name), tearScales[i]])),
  });
  const report = inspectGlb(glb, { skinned: true });
  if (!report.ok) throw new Error(`emotions: ${report.problem}`);
  await writeFile(outPath, glb);
  await rm(staged);
  return { seconds: total, addedTriangles: triangles, joints: report.skin.joints, bytes: glb.length, worstReachMm: Math.round(worstReachM * 1000), morphs: targets };
}

