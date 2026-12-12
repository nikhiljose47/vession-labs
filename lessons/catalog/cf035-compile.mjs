// CF03.5 story-to-native compiler. A CF03.5 production is lowered to the CF03 direction file (one clock, no new opcode) and composed by
// cf03-film.mjs; the result is an ordinary lesson. Only shots whose every requirement is READY can compile: nothing is substituted.
// Today the one baked Maya clip (CLIP_ACTIONS) is the only READY motion, so a shot compiles when its action's clip window covers its time.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PROFILE_PARAMS, getProfile } from './cf035-profiles.mjs';
import { buildFilm, root } from './cf03-film.mjs';
import { CLIP_ACTIONS, frameFor } from './cf03-direct.mjs';
import { coverage, defaultInventory, dependencyReport, totalSeconds, validate } from './cf035-core.mjs';

const WORLD = { room: 'room', courtyard: 'yard' };
// Where a camera may stand. The room is a cut-away box: the camera may stand at its open +Z side but never behind a wall.
const CAMERA_BOX = { room: { min: [-1.9, 0.6, -2.1], max: [2.8, 2.3, 2.9] } };
/** Pull a camera's eye toward its target until it stands inside the world's box (never moves the target, never leaves the lens). */
export function fitCamera(cam, world) {
  const box = CAMERA_BOX[world];
  if (!box) return cam;
  const fit = (f) => {
    for (let k = 1; k > 0.15; k -= 0.05) {
      const eye = f.target.map((t, i) => +(t + (f.eye[i] - t) * k).toFixed(3));
      if (eye.every((v, i) => v >= box.min[i] && v <= box.max[i])) return { ...f, eye };
    }
    // no scale fits (side shot from outside the room): stand in front, on the open side
    return { ...f, eye: [Math.min(box.max[0], Math.max(box.min[0], f.target[0] + 0.3)), Math.min(box.max[1], Math.max(f.eye[1], box.min[1])), Math.min(box.max[2], f.target[2] + 2.4)] };
  };
  const a = fit(cam);
  return cam.to ? { ...a, to: fit(cam.to) } : a;
}
/** The requested side if the camera can stand there; otherwise the nearest side that fits the world (never behind a wall), then pulled in. */
function cameraFor(h, a, b, world) {
  const box = CAMERA_BOX[world], want = h.camera?.side ?? 'side', move = h.camera?.move ?? 'static';
  const inside = (c) => !box || [c, c.to].filter(Boolean).every((f) => f.eye.every((v, i) => v >= box.min[i] && v <= box.max[i]));
  for (const side of [want, 'three-quarter', 'front']) { const c = frameFor(h.subject, h.framing, side, move, a, b); if (inside(c)) return c; }
  return fitCamera(frameFor(h.subject, h.framing, 'front', move, a, b), world);
}
const ORIGIN_NOTE = 'compiled from a CF03.5 production';

/** Lower a production to a CF03 direction file, or explain exactly what blocks it. Scene seconds are story-clip seconds for baked motion. */
export function toDirection(d, inv = defaultInventory()) {
  const cov = coverage(d, inv);
  const blocked = cov.shots.filter((r) => r.status !== 'READY');
  const errors = validate(d, inv).errors;
  if (!d.scenes.length || !cov.total) return { ok: false, reasons: ['No shots: complete stages 1-3 first.'] };
  if (blocked.length || errors.length) return { ok: false, reasons: [...blocked.slice(0, 6).map((r) => `${r.shot}: ${r.status} (${r.need.filter((x) => x.status !== 'READY').map((x) => `${x.kind}:${x.id}`).join(', ')})`), ...errors.map((e) => `${e.code} ${e.path}: ${e.message}`)], blocked: blocked.length, report: dependencyReport(d, inv) };
  const ref = JSON.parse(readFileSync(root('local/cf03/film/story.direction.json'), 'utf8'));
  let t = 0; const worlds = {}; const reasons = [];
  const scenes = d.scenes.map((s, si) => {
    const w = WORLD[s.world];
    if (!w) reasons.push(`${s.id}: world ${s.world} has no native 3D scene yet`);
    worlds[w] ??= { label: s.location ?? s.world, origin: t, assets: [w === 'room' ? 'room' : 'courtyard', 'maya-story'] };
    const shots = s.shots.map((h) => {
      const a = t + (h.start - (s.shots[0]?.start ?? 0)), b = t + (h.end - (s.shots[0]?.start ?? 0));
      if (h.action && !CLIP_ACTIONS[h.action]) reasons.push(`${h.id}: action ${h.action} is made by the motion baker (build-cf035-delivery.mjs), which Create does not run yet; nothing is substituted`);
      const win = CLIP_ACTIONS[h.action]?.at;
      if (win && !(a < win[1] && b > win[0])) reasons.push(`${h.id}: action ${h.action} happens at ${win[0]}-${win[1]} s of the clip; the shot is at ${a}-${b} s (UNVERIFIED)`);
      return { id: h.id, purpose: h.purpose, subject: h.subject, framing: h.framing, phase: h.action ?? 'search', source: [a, b], camera: cameraFor(h, a, b, w) };
    });
    const t0 = t; t += s.shots.at(-1).end - s.shots[0].start;
    return { id: s.id, world: w, predecessor: si ? d.scenes[si - 1].id : null, time: s.time ?? '', purpose: s.purpose, entry: s.entry ?? {}, exit: s.exit ?? {}, actions: [...new Set(shots.map((h) => h.phase))], continuity: [], shots, origin: t0 };
  });
  if (reasons.length) return { ok: false, reasons };
  // environment profile: world parameters pinned on courtyard scenes build ONE courtyard variant (same builder, parameters only)
  const pinned = [...new Set(d.scenes.filter((s) => s.world === 'courtyard' && s.profile && Object.keys(s.worldParams ?? {}).length).map((s) => `${s.profile.id}-v${s.profile.version}`))];
  let variants;
  if (pinned.length > 1) return { ok: false, reasons: [`Courtyard scenes pin different profile versions (${pinned.join(', ')}); one film currently uses one courtyard variant.`] };
  if (pinned.length) {
    const sc = d.scenes.find((s) => s.profile && `${s.profile.id}-v${s.profile.version}` === pinned[0]);
    const v = ensureCourtyardVariant(sc);
    if (!v.ok) return { ok: false, reasons: [v.reason] };
    variants = { yard: v.tag };
  }
  const end = t;
  const sound = { ...ref.sound, beds: ref.sound.beds.filter((b) => b.start < end).map((b) => ({ ...b, end: Math.min(b.end, end) })), cues: ref.sound.cues.filter((c) => c.at < end - 0.5) };
  return { ok: true, direction: { schemaVersion: 1, kind: 'vession.cf03.direction', productionId: d.productionId.slice(0, 30), revision: d.revision, title: d.title, goal: d.script.text.slice(0, 200) || d.title, resolution: d.brief.ending || '', renderingIntent: { requested: d.mode, note: ORIGIN_NOTE }, ...(variants ? { variants } : {}), look: ref.look, context: { ...ref.context, props: ref.context.props }, worlds, holds: [], sound, scenes } };
}

/** Compile to a native lesson under local/cf03/film (served by the review server). Returns the film name for the native preview. */
const sorted = (o) => JSON.stringify(Object.keys(o ?? {}).sort().map((k) => [k, o[k]]));
/** Courtyard variant tag for a scene that pins world values. A pure pin keeps its historical tag (profile id + version), so old films reuse
 *  their built variant; when the scene's world values differ from that version's own (two pins merged, or a preview profile outside the
 *  store), a digest of the values is appended so two different value sets never share a cached variant. */
export function courtyardTag(sc) {
  const base = `${sc.profile.id}-v${sc.profile.version}`.replace(/[^a-z0-9]+/g, '').slice(0, 30);
  const own = getProfile(root('.'), sc.profile.id)?.versions.find((v) => v.version === sc.profile.version)?.params ?? {};
  const world = Object.fromEntries(Object.entries(own).filter(([k]) => PROFILE_PARAMS[k]?.scope === 'world'));
  if (sorted(world) === sorted(sc.worldParams)) return base;
  return `${base.slice(0, 23)}x${createHash('sha256').update(sorted(sc.worldParams)).digest('hex').slice(0, 6)}`;
}
/** Builds the courtyard variant for this scene's world values if it is not built yet (same builder, parameters only). */
export function ensureCourtyardVariant(sc) {
  const tag = courtyardTag(sc);
  if (!existsSync(root(`local/cf03/yard-${tag}.json`))) {
    const r = spawnSync('node', ['lessons/catalog/build-cf03-courtyard.mjs'], { cwd: root('.'), encoding: 'utf8', env: { ...process.env, C35_TAG: tag, C35_PROFILE: JSON.stringify(sc.worldParams) }, timeout: 280000 });
    if (r.status !== 0) return { ok: false, tag, reason: `environment build failed: ${(r.stdout + r.stderr).slice(-400)}` };
  }
  return { ok: true, tag };
}

export async function compileNative(d, inv) {
  const low = toDirection(d, inv);
  if (!low.ok) return { ok: false, reasons: low.reasons, report: low.report };
  const name = `c35-${d.productionId}`.slice(0, 36);
  await buildFilm(low.direction, 'local/cf03/film', name);
  writeFileSync(root(`local/cf03/film/${name}.direction.json`), JSON.stringify(low.direction, null, 1));
  for (const tag of ['16x9', '9x16']) {
    const l = `local/cf03/film/${name}-${tag}`;
    const r = spawnSync('node', ['tools/build/dist/cli.js', 'compile', `${l}.json`, '--out', `${l}.ves`, '--manifest', `${l}.manifest.json`], { cwd: root('.'), encoding: 'utf8' });
    if (r.status !== 0) return { ok: false, reasons: [`native compile failed: ${(r.stdout + r.stderr).slice(-500)}`] };
  }
  return { ok: true, variants: low.direction.variants ?? null, film: `${name}-16x9`, name, seconds: totalSeconds(d), compiledRevision: d.revision, scenes: d.scenes.length };
}
