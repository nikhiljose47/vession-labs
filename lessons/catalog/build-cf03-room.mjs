// CF03 film 1: "The Missing Notebook", 30 s, same room, Maya and notebook as CF02/CF02.5, retimed to the five-beat table in the CF03 pack.
//   blender -b --factory-startup -P lessons/catalog/cf03-maya-blender.py -- local/cf02/assets-src local/cf03/maya Angry,A
//   node lessons/catalog/build-cf02-pack.mjs maya-cf03 && npm run build && node lessons/catalog/build-cf03-room.mjs
//   then compile and export (see local/cf03/export.sh).  Outputs: local/cf03/film/room30-{16x9,9x16}.{json,production.json}
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { mix, narrationCues, sha256, wavBytes } from './cf03-soundtrack.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = async (p) => JSON.parse(await readFile(root(p), 'utf8'));
await mkdir(root('local/cf03/film'), { recursive: true });
await mkdir(root('local/cf03/assets'), { recursive: true });
const packed = await json('local/cf02/packed.json');
const maya = packed['maya-cf03'];
const SRC = (id) => root(`local/cf03/src/fs/${id}-hq.mp3`);

// ---- the five beats (film seconds); GRASP and LIFT come from the solved clip (cf03-maya-blender.py prints them) ----
export const BEATS = { searchEnd: 5, gazeEnd: 11, insertEnd: 17, liftCutEnd: 24, end: 30, grasp: 13.5, lift: 15.8 };

export function roomSound(seconds = BEATS.end) {
  return {
    seconds,
    beds: [{ file: SRC('761024'), level: -33, start: 0, end: seconds, fadeIn: 0.8, fadeOut: 2.5 }],
    cues: [
      // paper sound on contact: the loudest point of the recording lands on the grasp event
      { id: 'paper-contact', file: SRC('749880'), at: BEATS.grasp, level: -9, align: 'peak' },
      { id: 'cover-touch', file: SRC('382231'), from: 2.7, len: 1.0, at: BEATS.grasp - 0.05, level: -15, align: 'peak' },
      { id: 'book-lift', file: SRC('382231'), from: 4.1, len: 1.0, at: BEATS.lift - 0.35, level: -12, align: 'peak' },
      { id: 'carry-handling', file: SRC('481077'), from: 38.2, len: 1.4, at: 18.2, level: -24, align: 'peak' },
    ],
    duck: [],
  };
}

const audio = mix(roomSound());
const wav = wavBytes(audio.samples), wavSha = sha256(wav);
await writeFile(root(`local/cf03/assets/${wavSha}`), wav);
await writeFile(root('local/cf03/film/room30-sound.json'), JSON.stringify({ assetSha256: wavSha, peak: audio.peak, events: audio.events }, null, 1));

// ---- production: the CF02.5 room set with the 30 s clip ----
const p = await json('local/cf025/demos/room-16x9.production.json');
p.id = 'cf03-room30';
p.title = 'The Missing Notebook';
Object.assign(p.assets.find((a) => a.id === 'maya'), { sha256: maya.sha256, sizeBytes: maya.sizeBytes, alt: 'Maya, a student (VRoid sample, CC0)' });
const world = p.worlds[0];
world.motion = [{ tick: 0, op: 'SPATIAL_TRACK', id: 'maya', track: 'CLIP', duration: 300, params: [0, 1000, 0, 0] }];
const T = (s) => Math.round(s * 10);
// wide, medium, insert, cut on the lift, medium reaction. The cameras are the verified CF02 framings; the fourth keeps the insert's side
// (screen direction) and height so the cut on the lift matches hand and direction.
const cam = {
  wide: { eye: [0.55, 1.5, 2.55], target: [0.35, 0.92, -0.5], fov: 40, to: { eye: [0.35, 1.48, 2.3], target: [0.2, 0.95, -0.5], fov: 39 } },
  medium: { eye: [-0.42, 1.42, 1.15], target: [0.02, 1.17, -0.43], fov: 32, to: { eye: [-0.36, 1.4, 1.05], target: [0.02, 1.15, -0.43], fov: 31 } },
  insert: { eye: [-1.05, 1.42, 0.8], target: [-0.05, 0.92, -0.2], fov: 32, to: { eye: [-0.9, 1.36, 0.72], target: [-0.08, 0.92, -0.18], fov: 30 } },
  lift: { eye: [-0.8, 1.38, 0.95], target: [-0.04, 1.08, -0.3], fov: 32, to: { eye: [-0.55, 1.36, 1.0], target: [-0.02, 1.12, -0.38], fov: 31 } },
  reaction: { eye: [0.3, 1.36, 1.2], target: [0.02, 1.12, -0.42], fov: 30, to: { eye: [0.16, 1.37, 0.72], target: [0.02, 1.2, -0.42], fov: 28 } },
};
const tallOf = {
  wide: { eye: [0.55, 2.3, 2.55], target: [0.35, 0.55, -0.5], fov: 40, to: { eye: [0.35, 2.25, 2.3], target: [0.2, 0.55, -0.5], fov: 39 } },
};
const cuts = [['wide', 0, BEATS.searchEnd], ['medium', BEATS.searchEnd, BEATS.gazeEnd], ['insert', BEATS.gazeEnd, BEATS.insertEnd], ['lift', BEATS.insertEnd, BEATS.liftCutEnd], ['reaction', BEATS.liftCutEnd, BEATS.end]];
p.scenes = [{
  id: 'story', worldId: world.id, purpose: 'Maya looks for her notebook, finds it and holds it close',
  shots: cuts.map(([id, a, b]) => ({ id, source: [T(a), T(b)], camera: cam[id], ...(tallOf[id] ? { tall: tallOf[id] } : {}), ...(id === 'reaction' ? { text: '“There it is.” (caption only; no voice recorded)' } : {}) })),
}];

const tall = (c) => {
  const f = (frame) => ({ ...frame, eye: frame.target.map((t, i) => +(t + (frame.eye[i] - t) * 1.12).toFixed(3)), fov: Math.min(80, +((2 * Math.atan(Math.tan((frame.fov * Math.PI) / 360) * 1.5) * 180) / Math.PI).toFixed(1)) });
  return { ...f(c), ...(c.to ? { to: f(c.to) } : {}) };
};

for (const aspect of ['16:9', '9:16']) {
  const q = structuredClone(p);
  q.id = `cf03-room30-${aspect.replace(':', 'x')}`;
  q.output = { aspect };
  if (aspect === '9:16') for (const shot of q.scenes[0].shots) shot.camera = tall(shot.tall ?? shot.camera);
  const made = composeProduction(q);
  if (!made.ok) { console.error(made.diagnostics); process.exit(1); }
  const lesson = made.lesson;
  // one continuous mixed track sliced per scene: ambience is never restarted at a shot boundary
  lesson.assets.push({ id: 'film-sound', kind: 2, sha256: wavSha, sizeBytes: wav.length, mime: 'audio/wav', width: 0, height: 0, durationTicks: 300, alt: 'Room ambience and handling sounds (CC0 recordings, mixed)' });
  let start = 0;
  const scenes = lesson.scenes.map((s) => { const r = { id: s.id, startTick: start, durationTicks: s.durationTicks }; start += s.durationTicks; return r; });
  lesson.narration = narrationCues('film-sound', scenes).map((c, i) => ({ ...c, id: `snd${i + 1}` }));
  lesson.scenes.forEach((s, i) => s.events.unshift({ tick: 0, op: 'NARRATE', cue: `snd${i + 1}` }));
  await writeFile(root(`local/cf03/film/room30-${aspect.replace(':', 'x')}.json`), JSON.stringify(lesson));
  await writeFile(root(`local/cf03/film/room30-${aspect.replace(':', 'x')}.production.json`), JSON.stringify(q, null, 1));
}
console.log('cf03 room30 composed; sound', wavSha.slice(0, 12), JSON.stringify(audio.events.filter((e) => e.kind === 'cue').map((e) => [e.id, e.eventAt, e.peakAt])));
