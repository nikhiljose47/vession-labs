// V02 — the person's own pictures as an illustrated story, on the SAME scene-plan layer as every other 2D route (pure: no DOM, storage or network).
// One picture per story scene (a complete still that shows the event), gentle camera moves and fades from the existing 2.5D camera and transition
// expanders, caption and narration cues from the story's own words. There is no second image store and no new renderer: uploads go through the existing
// /api/image-upload hash store, and the plan is lowered by planToLesson like any other. Nothing here can say that a picture SHOWS an event: only the
// person can, so a scene is covered only after they confirm it, and an unconfirmed or missing picture stops the build (nothing is substituted).
import { FPS, scenesOf } from './sceneroute.mjs';

export const PICTURE_LIMITS = Object.freeze({ max: 24, label: 80, shows: 200, credit: 160, bytes: 8_000_000, side: 4096 });
const SLUG = /^[a-z][a-z0-9-]{0,38}$/;
const clean = (v, n) => String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const int = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
export const pictureId = (sha) => `pic-${String(sha).slice(0, 12)}`;

/** Untrusted list -> the pictures a project may hold. Only a hash, a type, bounded numbers and short plain text survive; rights must be declared. */
export function sanitizePictures(list) {
  const seen = new Set(), out = [];
  for (const p of Array.isArray(list) ? list : []) {
    if (out.length >= PICTURE_LIMITS.max) break;
    const sha = /^[0-9a-f]{64}$/.test(p?.sha ?? '') ? p.sha : null, mime = ['image/png', 'image/jpeg'].includes(p?.mime) ? p.mime : null;
    const size = int(p?.size, 1, PICTURE_LIMITS.bytes), w = int(p?.w, 1, PICTURE_LIMITS.side), h = int(p?.h, 1, PICTURE_LIMITS.side);
    if (!sha || !mime || !size || !w || !h || seen.has(sha)) continue; seen.add(sha);
    out.push({ id: pictureId(sha), sha, mime, size, w, h, label: clean(p.label, PICTURE_LIMITS.label), credit: clean(p.credit, PICTURE_LIMITS.credit), rights: p.rights === true,
      scene: SLUG.test(p.scene ?? '') ? p.scene : null, shows: clean(p.shows, PICTURE_LIMITS.shows), confirmed: p.confirmed === true && p.rights === true });
  }
  return out;
}

/** The `assets` map scenes.mjs reads, for THIS project's pictures only (ids are derived from the project's own hashes; no other hash is reachable). */
export const pictureAssets = (pictures) => Object.fromEntries(sanitizePictures(pictures).filter((p) => p.rights).map((p) => [p.id, { sha: p.sha, bytes: p.size, mime: p.mime, w: p.w, h: p.h, label: p.label || p.id, credit: p.credit, own: true }]));

/** Assign (or replace) the picture of one scene. Every other picture and its confirmation stay exactly as they were. */
export function assignPicture(pictures, sceneId, picture) {
  const rest = sanitizePictures(pictures).map((p) => (p.scene === sceneId ? { ...p, scene: null, confirmed: false } : p)).filter((p) => p.sha !== picture?.sha);
  return sanitizePictures([...rest, { ...picture, scene: sceneId, confirmed: false }]);
}
/** The person says: this picture shows what scene N needs, and I may use it. */
export const confirmPicture = (pictures, sceneId, shows, confirmed = true) => sanitizePictures(sanitizePictures(pictures).map((p) => (p.scene === sceneId ? { ...p, shows: shows ?? p.shows, confirmed } : p)));

/** Coverage per story scene. Only a rights-declared, confirmed picture counts. A missing one is a plain next step, never a stand-in. */
export function coverage(story, pictures) {
  const ps = sanitizePictures(pictures);
  const rows = story.scenes.map((s) => {
    const p = ps.find((x) => x.scene === s.id);
    return { sceneId: s.id, purpose: clean(s.purpose, 160), seconds: s.seconds, pictureId: p?.id ?? null, status: !p ? 'missing' : !p.rights ? 'no-rights' : !p.confirmed ? 'unconfirmed' : 'covered' };
  });
  return { rows, ready: rows.every((r) => r.status === 'covered'), covered: rows.filter((r) => r.status === 'covered').length, total: rows.length };
}

/** The copyable brief for ONE missing picture, from the approved story: no paid call, no private text beyond the scene itself. */
export function pictureBrief(story, sceneId, { aspect = '16:9', style = '' } = {}) {
  const i = story.scenes.findIndex((s) => s.id === sceneId); if (i < 0) return '';
  const s = story.scenes[i], prev = story.scenes[i - 1];
  const cast = Object.values(story.bible?.characters ?? {}).map((c) => `${clean(c.name, 40)}${c.identity ? `: ${clean(c.identity, 200)}` : ''}`).filter(Boolean);
  const place = s.location ? clean(story.bible?.locations?.[s.location]?.name ?? s.location, 60) : '';
  return [`Draw ${style ? `a ${clean(style, 80)}` : 'an original, clean, colourful storybook'} illustration for scene ${i + 1} of ${story.scenes.length}.`,
    `Show: ${clean(s.purpose || (s.events ?? []).join('; '), 300)}${place ? ` Place: ${place}.` : ''}`,
    cast.length ? `Reuse these characters exactly (same size, colours, faces and tails): ${cast.join(' | ')}.` : '',
    prev ? `The previous scene was: ${clean(prev.purpose, 160)}. Keep the same style and colours.` : '',
    `${aspect === '9:16' ? 'Tall portrait composition (9:16)' : 'Wide landscape composition (16:9)'}, subject easy to read, keep the lower fifth clear for captions.`,
    'No text, logos or watermarks. Do not copy a known character or an artist.',
    'Deliver one PNG or JPEG. Say who made it and what licence applies; being AI-generated is not itself a licence.'].filter(Boolean).join('\n');
}

const MOVES = Object.freeze(['push', 'pan-right', 'pull', 'pan-left']);
/** Camera for one scene, inside what the layered expander can prove covers the frame (no empty edge ever shows). */
function camera(move, start, end) {
  const a = start, b = end - 1;
  if (move === 'push') return { zoom: [{ frame: a, value: 1 }, { frame: b, value: 1.15 }], interpolation: 'ease-in-out' };
  if (move === 'pull') return { zoom: [{ frame: a, value: 1.15 }, { frame: b, value: 1 }], interpolation: 'ease-in-out' };
  const s = move === 'pan-right' ? -0.08 : 0.08;
  return { zoom: [{ frame: a, value: 1.2 }, { frame: b, value: 1.2 }], pan: [{ frame: a, value: s }, { frame: b, value: -s }], interpolation: 'ease-in-out' };
}

/**
 * Story + pictures -> ONE scene plan (2.5D camera, fades between scenes, narration cues from the story's words). Refuses if any scene is not covered.
 * `narration`: true to attach one cue per sentence (recordings come from the existing audio import; sync is cue-level).
 */
export function illustratedPlan(story, pictures, { aspect = '16:9', narration = false, fades = true } = {}) {
  const cov = coverage(story, pictures); if (!cov.ready) return { ok: false, errors: cov.rows.filter((r) => r.status !== 'covered').map((r) => `Scene ${r.sceneId}: ${r.status === 'missing' ? 'add a picture' : r.status === 'unconfirmed' ? 'confirm that the picture shows this scene' : 'declare that you may use this picture'}.`) };
  const ps = sanitizePictures(pictures), want = scenesOf(story), cues = [];
  const scenes = want.map((w, i) => {
    const p = ps.find((x) => x.scene === w.id), move = MOVES[i % MOVES.length], frames = w.end - w.start;
    if (narration && w.narration) {
      const sents = (w.narration.match(/[^.?!]+[.?!]*/g) ?? [w.narration]).map((x) => x.trim()).filter(Boolean), room = frames - 12, total = sents.reduce((n, x) => n + x.length + 12, 0); let at = w.start + 6;
      sents.forEach((text, k) => { const last = k === sents.length - 1, len = last ? w.end - 6 - at : Math.max(9, Math.floor((((text.length + 12) / total) * room) / 3) * 3); cues.push({ id: `c-${w.id}-${k + 1}`.slice(0, 38), scene: w.id, start: at, end: at + len, text: clean(text, 400), source: 'recording' }); at += len; });
    }
    return { id: w.id, title: w.purpose.slice(0, 60) || w.id, start: w.start, end: w.end, background: '#000000', objects: [{ id: 'pic', type: 'image', assetId: p.id, x: 0.5, y: 0.5, w: 1, h: 1, depth: 1, span: 'xy' }], camera: camera(move, w.start, w.end),
      ...(fades && i > 0 && frames >= 36 && want[i - 1].end - want[i - 1].start >= 36 ? { transition: { type: 'fade', color: '#000000', frames: 9 } } : {}) };
  });
  return { ok: true, plan: { id: `story-${String(story.id ?? 'pictures').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`, title: clean(story.title, 80), revision: 1, mode: '2.5d', aspect, fps: FPS, language: story.language ?? 'en-IN', durationFrames: scenes.at(-1)?.end ?? 0, audio: cues.length ? { mode: 'narration', cues } : { mode: 'none' }, scenes } };
}

// ---- V03: the person's own cut-out pictures of ONE subject (a dog, a kite, a fountain) ---------------------------------------------------------
// A scene picture (above) is a complete still. A cut-out is a single subject on a transparent background that a plan may place as an `image` object, so a
// genuinely missing subject need not block a whole story. It is private to this project: usable only after the person states the rights and that the
// picture really shows that subject; it is never promoted to the shared library, and nothing is substituted when it is absent.
export const CUTOUT_LIMITS = Object.freeze({ max: 24, subtype: 30, pose: 80 });
const KIND = new Set(['object', 'person']);
export function sanitizeCutouts(list) {
  const seen = new Set(), out = [];
  for (const p of Array.isArray(list) ? list : []) {
    if (out.length >= CUTOUT_LIMITS.max) break;
    const sha = /^[0-9a-f]{64}$/.test(p?.sha ?? '') ? p.sha : null, mime = ['image/png', 'image/jpeg'].includes(p?.mime) ? p.mime : null;
    const size = int(p?.size, 1, PICTURE_LIMITS.bytes), w = int(p?.w, 1, PICTURE_LIMITS.side), h = int(p?.h, 1, PICTURE_LIMITS.side), subtype = clean(p?.subtype, CUTOUT_LIMITS.subtype).toLowerCase().replace(/[^a-z0-9 -]/g, '');
    if (!sha || !mime || !size || !w || !h || !subtype || seen.has(sha)) continue; seen.add(sha);
    out.push({ id: `own-${String(sha).slice(0, 12)}`, sha, mime, size, w, h, subtype, kind: KIND.has(p.kind) ? p.kind : 'object', pose: clean(p.pose, CUTOUT_LIMITS.pose), label: clean(p.label, PICTURE_LIMITS.label) || subtype, credit: clean(p.credit, PICTURE_LIMITS.credit), rights: p.rights === true, confirmed: p.confirmed === true && p.rights === true });
  }
  return out;
}
/** The `assets` entries a plan and the resolver may use from these cut-outs: rights stated AND "this shows <subject>" confirmed. */
export const cutoutAssets = (list) => Object.fromEntries(sanitizeCutouts(list).filter((p) => p.rights && p.confirmed).map((p) => [p.id, { sha: p.sha, bytes: p.size, mime: p.mime, w: p.w, h: p.h, label: `${p.subtype} — ${p.pose || p.label}`, credit: p.credit, own: true, kind: p.kind, subtype: p.subtype, pose: p.pose || null }]));
export const addCutout = (list, picture) => sanitizeCutouts([...sanitizeCutouts(list).filter((p) => p.sha !== picture?.sha), { ...picture, rights: false, confirmed: false }]);

/** The copyable illustration brief for ONE missing subject (a character such as Pip, a prop, a place), from the approved story's own identity text. */
export function subjectBrief(story, gap, { style = '' } = {}) {
  const chars = Object.values(story.bible?.characters ?? {}), who = chars.find((c) => gap.name && clean(c.name, 60) === clean(gap.name, 60));
  const look = who?.identity ? clean(who.identity, 200) : '', base = style ? `a ${clean(style, 80)}` : 'an original children\'s storybook illustration set, soft flat colours, clean outlines, consistent proportions';
  if (gap.kind === 'character') return [`Create ${base}.`, `A full-body ${clean(gap.subject, 30)}${gap.name ? ` for the character ${clean(gap.name, 40)}` : ''}${look ? `, matching this identity: ${look}` : ''}, in separate side-view standing, walking-stride, sitting, and looking-up illustrations, same markings, ears, colours and body size.`,
    'Separate transparent PNGs, no text, no objects fused to the animal or person, full paws or feet and tail visible, nothing cropped.', 'No copyrighted characters or logos. Do not copy a known character or an artist.'].join('\n');
  return [`Create ${base}.`, `A single ${clean(gap.need, 60)} (${gap.kind === 'environment' ? 'a background place, wide' : 'one object'}), side view, matching the same style as the other pictures.`, 'A transparent PNG, no text, nothing cropped.', 'No copyrighted characters or logos.'].join('\n');
}
