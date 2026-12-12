// CF03 film builder: one editable direction file -> Production -> ordinary lesson (+ one mixed CC0 sound asset) and a shot manifest.
// The direction file keeps story time; `holds` (a pause inserted into the baked clip at a story instant) shift everything after it,
// so action-linked sound cues and later cuts move with the action. Nothing here adds an opcode, a clock or a renderer.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { levelTo, mix, narrationCues, sha256, wavBytes } from './cf03-soundtrack.mjs';

export const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = async (p) => JSON.parse(await readFile(root(p), 'utf8'));
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const tick = (s) => Math.round(s * 10);
const SRC = (id) => root(`local/cf03/src/fs/${id}-hq.mp3`);

/** Story time -> film time: every hold at or before the instant pushes it later. */
export const filmTime = (d, s) => s + (d.holds ?? []).filter((h) => h.at <= s).reduce((n, h) => n + h.seconds, 0);
export const totalSeconds = (d) => filmTime(d, d.scenes.at(-1).shots.at(-1).source[1]);

const tall = (c) => {
  const f = (frame) => ({ ...frame, eye: frame.target.map((t, i) => +(t + (frame.eye[i] - t) * 1.12).toFixed(3)), fov: Math.min(80, +((2 * Math.atan(Math.tan((frame.fov * Math.PI) / 360) * 1.5) * 180) / Math.PI).toFixed(1)) });
  return { ...f(c), ...(c.to ? { to: f(c.to) } : {}) };
};

/** CLIP track segments for one world: rate 1 except across holds, where the pose is held (rate 0). */
function clipTrack(d, world) {
  const end = filmTime(d, d.scenes.at(-1).shots.at(-1).source[1]);
  const origin = filmTime(d, d.worlds[world].origin);
  const storyStart = d.worlds[world].origin;
  const cuts = [{ story: storyStart, film: origin }, ...(d.holds ?? []).filter((h) => h.at > storyStart).flatMap((h) => [{ story: h.at, film: filmTime(d, h.at) - h.seconds, hold: h.seconds }])];
  const out = [];
  let story = storyStart, film = origin;
  for (const h of (d.holds ?? []).filter((x) => x.at > storyStart).sort((a, b) => a.at - b.at)) {
    const runFilm = filmTime(d, h.at) - h.seconds;
    if (runFilm > film) out.push({ tick: tick(film - origin), op: 'SPATIAL_TRACK', id: 'maya', track: 'CLIP', duration: tick(runFilm - film), params: [0, 1000, 0, Math.round(story * 1000)] });
    out.push({ tick: tick(runFilm - origin), op: 'SPATIAL_TRACK', id: 'maya', track: 'CLIP', duration: tick(h.seconds), params: [0, 0, 0, Math.round(h.at * 1000)] });
    story = h.at; film = runFilm + h.seconds;
  }
  out.push({ tick: tick(film - origin), op: 'SPATIAL_TRACK', id: 'maya', track: 'CLIP', duration: Math.max(1, tick(end - film)), params: [0, 1000, 0, Math.round(story * 1000)] });
  void cuts;
  return out;
}

export async function composeFilm(d) {
  const packed = await json('local/cf02/packed.json');
  const yardInfo = await json(d.variants?.yard ? `local/cf03/yard-${d.variants.yard}.json` : 'local/cf03/yard.json');
  const maya = packed['maya-story'];
  const yardAsset = { sha256: yardInfo.sha256, sizeBytes: yardInfo.sizeBytes, triangles: yardInfo.triangles, min: yardInfo.min, max: yardInfo.max };
  const base = await json('local/cf025/demos/room-16x9.production.json');
  const roomEvent = base.worlds[0].events.find((e) => e.id === 'room');
  const centre = (a) => a.min.map((v, i) => (v + a.max[i]) / 2);
  const largest = (a) => Math.max(...a.max.map((v, i) => v - a.min[i]));
  const place = (p) => [...um(p), 0, 0, 0, 1000, 1000, 1000];
  const mayaEvent = { tick: 0, op: 'SPATIAL_OBJECT', id: 'maya', generator: 'MODEL', version: 3, params: [3, um([largest(maya)])[0], maya.triangles, maya.joints], parent: null, transform: place(centre(maya)) };
  const assets = [
    base.assets.find((a) => a.id === 'room'),
    { id: 'courtyard', kind: 3, sha256: yardInfo.sha256, sizeBytes: yardInfo.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'a garden courtyard (Poly Haven CC0 geometry and PBR maps)' },
    { id: 'maya', kind: 3, sha256: maya.sha256, sizeBytes: maya.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'Maya, a student (VRoid sample, CC0)' },
  ];
  const yardEvent = { tick: 0, op: 'SPATIAL_OBJECT', id: 'courtyard', generator: 'MODEL', version: 2, params: [2, um([largest(yardAsset)])[0], yardAsset.triangles], parent: null, transform: place(centre(yardAsset)) };
  const worlds = [
    { id: 'room', mode: '3d', events: [{ ...roomEvent, params: [1, roomEvent.params[1], roomEvent.params[2]] }, mayaEvent], motion: clipTrack(d, 'room') },
    { id: 'yard', mode: '3d', events: [yardEvent, mayaEvent], motion: clipTrack(d, 'yard') },
  ];
  const scenes = d.scenes.map((s) => ({
    id: s.id, worldId: s.world, purpose: s.purpose,
    shots: s.shots.map((h) => {
      const origin = filmTime(d, d.worlds[s.world].origin);
      const a = filmTime(d, h.source[0]) - origin, b = filmTime(d, h.source[1]) - origin;
      return { id: h.id, source: [tick(a), tick(b)], camera: h.camera, ...(h.tall ? { tall: h.tall } : {}), ...(h.text ? { text: h.text } : {}) };
    }),
  }));
  return {
    production: 1, id: d.productionId.slice(0, 30), revision: d.revision, title: d.title, output: { aspect: '16:9' }, assets,
    facts: [{ text: 'Illustrative and fictional.', source: 'Fictional student; assets listed in docs/creator/cf03-assets.json and cf02-assets.json' }],
    worlds, scenes,
  };
}

export function soundSpec(d) {
  const f = (s) => filmTime(d, s), end = totalSeconds(d);
  const s = d.sound;
  return {
    seconds: end,
    beds: s.beds.map((b) => ({ file: SRC(b.src), level: b.level + (s.level?.ambience ?? 0) + 33, start: f(b.start), end: Math.min(end, f(b.end)), fadeIn: b.fadeIn, fadeOut: b.fadeOut })),
    cues: s.cues.map((c) => ({ id: c.id, file: SRC(c.src), from: c.from, len: c.len, at: f(c.at), level: c.level + (s.level?.cues ?? 0), align: c.align })),
    duck: (s.duck ?? []).map((x) => ({ start: f(x.start), end: f(x.end), by: x.by })),
  };
}

/** Compose both aspects and write lessons, production files, the mixed sound and the shot manifest into `out`. */
export async function buildFilm(d, out, name) {
  await mkdir(root(out), { recursive: true });
  await mkdir(root('local/cf03/assets'), { recursive: true });
  const spec = soundSpec(d);
  const audio = levelTo(mix(spec), -16);
  const wav = wavBytes(audio.samples), wavSha = sha256(wav);
  await writeFile(root(`local/cf03/assets/${wavSha}`), wav);
  const production = await composeFilm(d);
  const result = { name, seconds: spec.seconds, soundSha256: wavSha, files: [] };
  for (const aspect of ['16:9', '9:16']) {
    const q = structuredClone(production);
    q.id = `${production.id}-${aspect.replace(':', 'x')}`.slice(0, 40);
    q.output = { aspect };
    if (aspect === '9:16') for (const scene of q.scenes) for (const shot of scene.shots) shot.camera = tall(shot.tall ?? shot.camera);
    const made = composeProduction(q);
    if (!made.ok) throw new Error(JSON.stringify(made.diagnostics).slice(0, 1500));
    const lesson = made.lesson;
    lesson.assets.push({ id: 'film-sound', kind: 2, sha256: wavSha, sizeBytes: wav.length, mime: 'audio/wav', width: 0, height: 0, durationTicks: Math.round(spec.seconds * 10), alt: 'Recorded ambience and handling sounds (CC0), mixed' });
    let start = 0;
    const sceneList = lesson.scenes.map((s) => { const r = { id: s.id, startTick: start, durationTicks: s.durationTicks }; start += s.durationTicks; return r; });
    lesson.narration = narrationCues('film-sound', sceneList).map((c, i) => ({ ...c, id: `snd${i + 1}` }));
    lesson.scenes.forEach((s, i) => s.events.unshift({ tick: 0, op: 'NARRATE', cue: `snd${i + 1}` }));
    const tag = aspect.replace(':', 'x');
    await writeFile(root(`${out}/${name}-${tag}.json`), JSON.stringify(lesson));
    await writeFile(root(`${out}/${name}-${tag}.production.json`), JSON.stringify(q, null, 1));
    result.files.push(`${name}-${tag}`);
  }
  // shot manifest: timecode, scene, purpose, coverage, known defects
  const rows = [];
  for (const s of d.scenes) for (const h of s.shots) rows.push({ shot: h.id, scene: s.id, world: s.world, filmStart: +filmTime(d, h.source[0]).toFixed(2), filmEnd: +filmTime(d, h.source[1]).toFixed(2), purpose: h.purpose, subject: h.subject, framing: h.framing, actionPhase: h.phase, coverage: { model: 'ready', rig: 'ready', action: 'ready (baked clip)', environment: s.world === 'room' ? 'ready (painted room)' : 'ready (3D courtyard)', camera: 'ready', sound: 'ready (recorded CC0)' } });
  await writeFile(root(`${out}/${name}-sound.json`), JSON.stringify({ assetSha256: wavSha, peak: audio.peak, events: audio.events }, null, 1));
  await writeFile(root(`${out}/${name}-manifest.json`), JSON.stringify({ production: d.productionId, revision: d.revision, requested: d.renderingIntent.requested, effective: 'full3d', seconds: spec.seconds, scenes: d.scenes.map((s) => ({ id: s.id, purpose: s.purpose, predecessor: s.predecessor, world: s.world, time: s.time, entry: s.entry, exit: s.exit, actions: s.actions, continuity: s.continuity, shots: s.shots.map((h) => h.id) })), shots: rows, holds: d.holds }, null, 1));
  return result;
}
