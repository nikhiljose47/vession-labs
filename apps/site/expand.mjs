// Expands the optional authoring layer of a scene plan into plain P01 objects and tracks before the check and the lowering run:
//   1. scene.recipes[]  -> typed recipe output (P03 diagrams, P05 environments), 2. plan.mode "2.5d" -> camera + depth lowering (P05).
// Pure and deterministic; never mutates its input. A refusal is a structured error, never a silent repair.
import { FORMATS } from './registry.mjs';
import { DIAGRAM_RECIPES } from './diagrams.mjs';
import { SCIENCE_RECIPES } from './science.mjs';
import { MATH_RECIPES } from './math.mjs';
import { LAYER_RECIPES, LAYER_LIMITS, lowerLayeredScene } from './layers.mjs';
import { RIG_RECIPES, RIG } from './rig2d.mjs';
import { COMPOSE_RECIPES } from './compose.mjs';
import { ANCHOR_POINTS, resolveAttachments } from './attach.mjs';
import { PROMO_RECIPES, STYLE_CONTROLS, applyTransitions, applyShadows } from './promo.mjs';

const RECIPES = Object.freeze({ ...DIAGRAM_RECIPES, ...SCIENCE_RECIPES, ...MATH_RECIPES, ...LAYER_RECIPES, ...COMPOSE_RECIPES, ...PROMO_RECIPES, ...RIG_RECIPES });
const REC_ID = /^[a-z][a-z0-9-]{0,11}$/;
export const EXPANDER_CAPABILITIES = () => ({
  recipes: Object.fromEntries(Object.entries(RECIPES).map(([id, r]) => [id, { title: r.title, params: r.params.map((p) => ({ ...p })), example: JSON.parse(JSON.stringify(r.example)) }])),
  rig: { id: RIG.id, parts: RIG.parts, actions: RIG.actions, anchors: RIG.anchors, jointLimitsDeg: RIG.jointLimitsDeg, notSupported: RIG.notSupported },
  recipeFields: ['id', 'recipeId', 'params', 'fixed'], style: STYLE_CONTROLS, transitions: { types: ['fade', 'wipe'], field: 'scene.transition { type, color, frames }', note: 'Declared on the later scene; both scenes keep their exact frame counts.' },
  attach: { objectField: 'attach { to, anchor, dx?, dy?, from?, until? }', anchors: Object.keys(ANCHOR_POINTS), note: 'Follows the parent position between from and until; an anchor beyond these must be declared by the parent picture.' },
  layered: { mode: '2.5d', depth: '0 far .. 1 near', planeMultiplier: LAYER_LIMITS.multiplier, camera: { pan: `-${LAYER_LIMITS.panMax}..${LAYER_LIMITS.panMax}`, zoom: `${LAYER_LIMITS.zoomMin}..${LAYER_LIMITS.zoomMax}`, interpolation: ['linear', 'ease-in-out'] }, objectFlags: { fixed: 'screen-space, not moved by the camera', span: "'x' | 'xy': checked to cover the frame at every camera position" }, maxKeysPerTrack: LAYER_LIMITS.maxObjectKeys, maxCameraKeys: LAYER_LIMITS.maxKeys, environments: ['garden', 'classroom', 'mountain-path'] },
});

export function expandPlan(plan, { assets = {} } = {}) {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.scenes)) return { ok: true, plan };
  const f = FORMATS.find((x) => x.id === plan.aspect);
  if (!f || !Number.isInteger(plan.fps) || (plan.mode !== '2d' && plan.mode !== '2.5d')) return { ok: true, plan };
  const next = JSON.parse(JSON.stringify(plan)), errors = [], [W, H] = f.view, layered = plan.mode === '2.5d';
  next.scenes.forEach((sc, si) => {
    const sid = sc?.id ?? `#${si + 1}`, bad = (object, field, expected, actual, remedy) => { if (errors.length < 40) errors.push({ scene: sid, object, field, expected, actual, remedy }); };
    if (!sc || typeof sc !== 'object') return;
    const timed = Number.isInteger(sc.start) && Number.isInteger(sc.end) && sc.end - sc.start >= 2;
    if (sc.recipes !== undefined) {
      if (!Array.isArray(sc.recipes) || sc.recipes.length > 12) { bad(null, 'recipes', 'a list of at most 12 recipes', typeof sc.recipes, 'Give a short list.'); return; }
      if (!timed) { bad(null, 'recipes', 'a scene with valid start and end frames', `${sc.start}..${sc.end}`, 'Set whole frame numbers first.'); return; }
      const seen = new Set(); sc.objects = Array.isArray(sc.objects) ? sc.objects : []; sc.tracks = Array.isArray(sc.tracks) ? sc.tracks : [];
      sc.recipes.forEach((rec, ri) => {
        const rid = rec?.id ?? `#${ri + 1}`, def = RECIPES[rec?.recipeId];
        for (const k of Object.keys(rec ?? {})) if (!['id', 'recipeId', 'params', 'fixed'].includes(k)) bad(rid, k, 'id | recipeId | params | fixed', 'unknown field', 'Remove the field; unsupported fields are never ignored.');
        if (!REC_ID.test(rec?.id ?? '') || seen.has(rec.id)) { bad(rid, 'id', 'unique lowercase slug up to 12 characters', rec?.id, 'Give every recipe its own short id.'); return; } seen.add(rec.id);
        if (!def) { bad(rid, 'recipeId', Object.keys(RECIPES).join(' | '), rec?.recipeId, 'Use a registered recipe; free drawing code is not accepted.'); return; }
        const total = sc.end - sc.start, at = (frac) => Math.max(sc.start + 1, Math.min(sc.end - 1, sc.start + Math.round(frac * total)));
        try {
          const allowed = new Set(def.params.map((p) => p.name)); for (const k of Object.keys(rec.params ?? {})) if (!allowed.has(k)) bad(rid, `params.${k}`, [...allowed].join(', '), 'unknown parameter', 'Remove it; unknown parameters are never ignored.');
          for (const p of def.params) if (p.required && rec.params?.[p.name] === undefined) bad(rid, `params.${p.name}`, 'required', 'missing', `Give "${p.name}".`);
          if (errors.some((e) => e.scene === sid && e.object === rid)) return;
          const out = def.build({ id: rec.id, W, H, fps: plan.fps, start: sc.start, end: sc.end, at, stack: H > W, fixed: rec.fixed === true, layered }, rec.params ?? {});
          sc.objects.push(...out.objects); sc.tracks.push(...out.tracks); (next.recipeFacts ??= {})[`${sc.id}/${rec.id}`] = out.facts;
        } catch (e) { if (!e.rec) throw e; bad(rid, e.rec.field, e.rec.expected, e.rec.actual, e.rec.remedy); }
      });
      delete sc.recipes;
    }
  });
  next.scenes.forEach((sc) => { // generic attachment (V03): resolved to plain x / y tracks before the camera and the checks run
    if (!sc || typeof sc !== 'object' || !Number.isInteger(sc.start) || !Number.isInteger(sc.end) || sc.end - sc.start < 2) return;
    resolveAttachments(sc, { assets, bad: (object, field, expected, actual, remedy) => { if (errors.length < 40) errors.push({ scene: sc.id ?? '?', object, field, expected, actual, remedy }); } });
  });
  const timedAll = next.scenes.every((sc) => Number.isInteger(sc?.start) && Number.isInteger(sc?.end) && sc.end - sc.start >= 2);
  if (timedAll) applyTransitions(next.scenes, plan.fps, (scene, object, field, expected, actual, remedy) => { if (errors.length < 40) errors.push({ scene, object, field, expected, actual, remedy }); }, layered);
  next.scenes.forEach((sc) => {
    const sid = sc?.id ?? '?', bad = (object, field, expected, actual, remedy) => { if (errors.length < 40) errors.push({ scene: sid, object, field, expected, actual, remedy }); };
    if (!sc || typeof sc !== 'object') return;
    const timed = Number.isInteger(sc.start) && Number.isInteger(sc.end) && sc.end - sc.start >= 2;
    applyShadows(sc, W, H, bad);
    if (layered) { if (timed) lowerLayeredScene(sc, W, H, bad); }
    else {
      if (sc.camera !== undefined) bad(null, 'camera', 'a 2.5d plan', 'camera', 'A camera needs mode "2.5d"; switch the plan mode first so it can be previewed.');
      for (const o of sc.objects ?? []) for (const k of ['fixed', 'span']) if (o?.[k] !== undefined) bad(o.id, k, 'a 2.5d plan', k, `"${k}" belongs to layered 2.5D; switch the plan mode first.`);
    }
  });
  if (errors.length) return { ok: false, errors };
  if (layered) { next.mode = '2d'; next.layered = true; }
  return { ok: true, plan: next };
}
