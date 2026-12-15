// Unified Create: the LIVE capability report the four-stage journey offers choices from. Nothing here is a second source of truth:
// every row is derived from the consumer that would do the work -
//   native2d     the browser Create pipeline (apps/site project + recipes; limits from apps/site/project.mjs)
//   character3d  the CF04 lowering (cf04-lower.mjs worlds/actions/duration) x the story catalogue tiers x the local files the baker reads
//   object3d     the approved external asset listing (IntelService state) and the production composer limits (apps/site/production.mjs)
//   mechanism    the reusable mechanism lessons (cf04-route.mjs MECHANISMS) that are actually built on this computer
//   blender      the optional professional renderer (tools/assets/blender-render.mjs) and what its snapshot path carries
// A route is "available" only when it can run end to end here; otherwise it carries the reasons. Unsupported modes are listed with why.
import { existsSync, readdirSync } from 'node:fs';
import { CHARACTER_SECONDS, LOWERED_ACTIONS, SHAS } from './cf04-lower.mjs';
import { MECHANISMS } from './cf04-route.mjs';
import { root } from './cf03-film.mjs';
import { defaultInventory } from './cf035-core.mjs';
import { PROJECT_LIMITS } from '../../apps/site/project.mjs';
import { PRODUCTION_LIMITS } from '../../apps/site/production.mjs';

const has = (rel) => existsSync(root(rel));
const nonEmpty = (rel) => { try { return readdirSync(root(rel)).length > 0; } catch { return false; } };
/** What each world's baker template reads from local/ (git-ignored data built by the CF02/CF03 asset scripts). */
const WORLD_FILES = {
  room: ['local/cf025/demos/room-16x9.production.json', 'local/cf02/packed.json', 'local/cf02/flat'],
  courtyard: ['local/cf03/yard.json', 'local/cf03/garden'],
  street: ['local/cf02/packed.json', 'local/cf02/surfaces'],
};
const COMMON_FILES = [`local/cf03/assets/${SHAS.maya}`, 'local/cf03/src/fs', 'local/cf035/assets/parcel-m.json'];

export function characterRoute(inv = defaultInventory()) {
  const missingCommon = COMMON_FILES.filter((f) => !has(f));
  const worlds = {};
  for (const [id, files] of Object.entries(WORLD_FILES)) {
    const cat = inv.worlds[id];
    const missing = [...missingCommon, ...files.filter((f) => (f.includes('.') ? !has(f) : !nonEmpty(f)))];
    const actions = (LOWERED_ACTIONS[id] ?? []).filter((a) => inv.actions[a]?.status === 'READY');
    worlds[id] = { tier: cat?.tier ?? 'missing', ready: cat?.status === 'READY' && !missing.length, missing, actions, limits: cat?.limits ?? [] };
  }
  const characters = Object.fromEntries(Object.entries(inv.characters).filter(([, v]) => v.status === 'READY' && v.rig).map(([k, v]) => [k, { tier: v.tier, present: Boolean(SHAS[k]) && has(`local/cf03/assets/${SHAS[k]}`) }]));
  const ready = Object.values(worlds).some((w) => w.ready);
  const missing = [...new Set(Object.values(worlds).flatMap((w) => w.missing))];
  const reasons = ready ? [] : ['The 3D rooms, garden, street and character files are not installed on this computer.'];
  const detail = ready ? '' : `Missing local files: ${missing.join(', ')}. They are built by the CF02/CF03 asset scripts (lessons/catalog/build-cf03-*.mjs), which need their CC0 sources and Blender.`;
  return { id: 'character3d', label: '3D characters in a scene', available: ready, reasons, detail, missing, seconds: [...CHARACTER_SECONDS], worlds, characters,
    props: Object.fromEntries(Object.entries(inv.props).map(([k, v]) => [k, v.tier])),
    sound: 'recorded CC0 room, garden and street ambience plus a few recorded cues (experimental); no voice narration',
    captions: 'none: the character films carry no on-screen text' };
}

export async function objectRoute() {
  let assets = [], why = null;
  try { const { listExternalAssets } = await import('../../tools/assets/external-library.mjs'); assets = await listExternalAssets(); } catch (e) { why = `The 3D asset library could not be read (${String(e.message).slice(0, 120)}).`; }
  const usable = assets.filter((a) => a.selectable && !['motion', 'material'].includes(a.kind));
  return { id: 'object3d', label: '3D object or technical shot', available: usable.length > 0, reasons: usable.length ? [] : [why ?? 'No approved 3D object is in the library yet (approve one in Workshop).'],
    seconds: [2, PRODUCTION_LIMITS.ticks / 10], maxScenes: PRODUCTION_LIMITS.scenes,
    assets: usable.slice(0, 60).map((a) => ({ assetId: a.assetId, revision: a.revision, sha256: a.sha256, kind: a.kind, title: a.name ?? a.assetId, license: a.license ?? null, fitMetres: a.fitMetres ?? null, bounds: a.bounds ?? null, clips: Array.isArray(a.clips) ? a.clips : [], joints: a.joints ?? 0, tags: Array.isArray(a.tags) ? a.tags.slice(0, 12) : [] })),
    motion: ['hold', 'turntable (the object turns once)', 'camera push in', 'camera orbit'],
    sound: 'none: object shots are silent', captions: 'one caption card per shot (native export only)' };
}

export function mechanismRoute() {
  const lessons = Object.entries(MECHANISMS).map(([id, m]) => ({ id, title: m.alt, built: has(`${m.lesson}.json`), builder: m.builder }));
  const built = lessons.filter((l) => l.built);
  return { id: 'mechanism', label: 'Reuse a finished mechanism demonstration', available: built.length > 0, reasons: built.length ? [] : ['No mechanism lesson is built here (run npm run build, then the builder named per lesson).'],
    lessons, note: 'A fixed, finished lesson is reused unchanged with your title label; it does not follow your scenes, and its length is its own (never padded to your request).' };
}

export async function blenderBackend() {
  let found = null;
  try { const { findBlender, LIMITS } = await import('../../tools/assets/blender-render.mjs'); const p = findBlender(); found = { path: Boolean(p), version: p ? (/Blender (\d+\.\d+)/.exec(p)?.[1] ?? 'installed') : null, maxFrames: LIMITS.maxFrames }; } catch { found = { path: false, version: null, maxFrames: 0 }; }
  return { id: 'blender', label: 'Professional (Blender)', available: found.path, version: found.version, reasons: found.path ? [] : ['Blender is not installed or not found on this computer.'],
    maxSeconds: Math.floor(found.maxFrames / 30), fps: 30, carries: { sound: false, captions: false, objects: 'pinned approved models and boxes; character films are not supported' },
    eligible: 'object3d only, at most the frame limit, and only when you accept a silent picture without caption cards' };
}

/** The report the journey shows. `inv` may be passed in (tests); the default reads the story catalogue. */
export async function capabilityReport(inv = defaultInventory()) {
  const rendering = inv.rendering ?? {};
  return {
    routes: {
      native2d: { id: 'native2d', label: 'Illustrated 2D', available: true, reasons: [], seconds: [2, PROJECT_LIMITS.maxTotalMs / 1000], maxScenes: PROJECT_LIMITS.scenes,
        sound: 'none: on-screen text carries the words', captions: 'yes', note: 'Pictures come from the built-in 2D recipes; a story about a place or vehicle is shown as illustration, never as 3D.' },
      native25d: { id: 'native25d', label: 'Scene plan: flat 2D or layered 2.5D', available: true, reasons: [], seconds: [2, 300], maxScenes: 60, sound: 'none, or narration cues you supply (local recordings only)', captions: 'yes',
        note: 'Built only from the scene recipes this computer can run (graphs, diagrams, equations, layered garden/classroom/mountain places, a cutout person, promo text). Anything else is reported, never substituted.' },
      character3d: characterRoute(inv),
      object3d: await objectRoute(),
      mechanism: mechanismRoute(),
    },
    unavailable: [
      { id: 'hybrid', label: 'Hybrid 2D and 3D', reason: `Catalogue tier: ${rendering.hybrid?.tier ?? 'unsupported'}. One film cannot mix the 2D and 3D pipelines yet.` },
    ],
    backends: { native: { id: 'native', label: 'Standard (built in)', available: true }, blender: await blenderBackend() },
  };
}
