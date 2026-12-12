// Shared typed-profile resolution interface (F04F). Pure functions: no file, network or model access, so Create, the dashboard and a
// future build step can all call the same code. It reuses the production contract (PROFILE_PARAMS in cf035-profiles) for validation
// and the production metadata (scene fields, locks, pinned profiles) as inputs; it never writes a production and never calls a baker.
import { readFileSync } from 'node:fs';
import { PROFILE_PARAMS, checkParams } from '../../lessons/catalog/cf035-profiles.mjs';

const ROUTING = JSON.parse(readFileSync(new URL('../../knowledge/profile-routing.json', import.meta.url), 'utf8'));
export const ROUTES = ROUTING.routes;
export const REGISTRY = ROUTING.params;
/** Highest priority first. A verified fact, rights or security gate sits above all of them: an excluded record never supplies a value. */
export const LAYERS = ['explicit edit', 'scoped override', 'production choice', 'approved reusable profile', 'template default'];
export const USABLE_STATES = ['approved', 'published'];
export const statusOf = (name) => REGISTRY[name]?.status ?? null;
export const paramsOfGroup = (group) => Object.entries(REGISTRY).filter(([, p]) => p.group === group).map(([name, p]) => ({ name, ...p }));

/** Validate typed values. implemented and recorded names go through the production contract; planned names are refused, never stored as operational. */
export function validateProfile(values) {
  const errors = [], clean = {}, production = {};
  for (const [k, v] of Object.entries(values && typeof values === 'object' && !Array.isArray(values) ? values : {})) {
    const def = REGISTRY[k];
    if (!def) errors.push(`${k}: not a known parameter`);
    else if (def.status === 'planned') errors.push(`${k}: planned, not operational yet (${def.note ?? 'no consumer exists'})`);
    else production[k] = v;
  }
  errors.push(...checkParams(production));
  for (const [k, v] of Object.entries(production)) if (PROFILE_PARAMS[k]?.check(v)) clean[k] = v;
  return { errors, clean };
}

/** Which execution system receives each value. Planned values never route; recorded ones go to metadata only; motion-baker gets nothing today. */
export function routeProfile(values, { world = null } = {}) {
  const byRoute = {}, skipped = [];
  for (const [k, v] of Object.entries(values)) {
    const def = REGISTRY[k];
    if (!def || def.status === 'planned') { skipped.push({ param: k, reason: 'planned, not operational' }); continue; }
    const only = ROUTES[def.route]?.appliesToWorld;
    if (only && world && world !== only) { skipped.push({ param: k, reason: `applies to ${only} scenes; this scene is ${world}` }); continue; }
    (byRoute[def.route] ??= { status: def.status, params: {} }).params[k] = v;
  }
  return { byRoute, skipped };
}

const sceneValue = (scene, name) => {
  if (!scene) return undefined;
  if (name === 'exposure') { const xs = [...new Set((scene.shots ?? []).map((h) => h.exposure).filter((x) => x !== undefined))]; return xs.length === 1 ? xs[0] : undefined; }
  return scene[name];
};

/**
 * Effective parameters for one scene.
 *  production: a Production document (or null for a reusable preview); sceneId; project: production id
 *  records: [{ key, state, tags, body, expired }]; pins: { pins: { 'project/group': { key } } }
 *  profileOf(id, version) -> { params, digest, review } | null  (the CF03.5 profile store, supplied by the caller)
 */
export function resolveEffective({ production = null, sceneId = '', project = '', records = [], pins = { pins: {} }, profileOf = () => null } = {}) {
  const scene = production?.scenes?.find((s) => s.id === sceneId) ?? null, world = scene?.world ?? null;
  const locked = (production?.locks ?? []).some((l) => `/scenes/${sceneId}`.startsWith(l) || l.startsWith(`/scenes/${sceneId}`));
  const excluded = [], layers = Object.fromEntries(LAYERS.map((l) => [l, {}])), refs = {};
  const supply = (layer, values, ref) => { for (const [k, v] of Object.entries(values)) if (REGISTRY[k] && REGISTRY[k].status !== 'planned' && !(k in layers[layer])) { layers[layer][k] = v; refs[`${layer}/${k}`] = ref; } };
  const usable = (r) => {
    if (!USABLE_STATES.includes(r.state)) { excluded.push({ key: r.key, reason: `state ${r.state}` }); return false; }
    if (r.expired) { excluded.push({ key: r.key, reason: 'rights expired' }); return false; }
    return true;
  };
  const typedOf = (b) => Object.fromEntries(Object.entries(b ?? {}).filter(([k]) => k.startsWith('p_')).map(([k, v]) => [k.slice(2), v]));
  const pinnedProfile = scene?.profile ? profileOf(scene.profile.id, scene.profile.version) : null;
  const pinnedOk = pinnedProfile && pinnedProfile.digest === scene.profile.digest && pinnedProfile.review !== 'rejected';
  if (scene?.profile && !pinnedOk) excluded.push({ key: `${scene.profile.id} v${scene.profile.version}`, reason: pinnedProfile ? 'digest differs from the pinned one or version rejected' : 'pinned profile version not found' });

  // 1. explicit edits: a locked field, or a scene value that differs from what the pinned profile set (edited after pinning)
  for (const name of Object.keys(REGISTRY)) {
    const v = sceneValue(scene, name);
    if (v === undefined || REGISTRY[name].status === 'planned') continue;
    const fromPin = pinnedOk && pinnedProfile.params[name] === v;
    if (locked || !fromPin) supply('explicit edit', { [name]: v }, locked ? 'locked in the production' : 'set directly on the scene');
  }
  // 2. scoped overrides: approved records for this project whose scenes (if any are named) include this one
  for (const r of records.filter((x) => x.tags.includes('scope-project') || x.tags.includes('scope-upgrade'))) {
    if (!project || !r.tags.includes('proj-' + project)) continue;
    const named = r.body?.affectedScenes ?? [];
    if (named.length && sceneId && !named.includes(sceneId)) continue;
    if (usable(r)) supply('scoped override', typedOf(r.body), r.key);
  }
  // 3. production choice: the profile version this production pinned, with its recorded digest
  if (pinnedOk) supply('production choice', pinnedProfile.params, `${scene.profile.id} v${scene.profile.version}`);
  // 4. approved reusable profile: the revision this project opted into (a superseded pin keeps reproducing the original)
  for (const [slot, pin] of Object.entries(pins.pins ?? {})) {
    if (!slot.startsWith(project + '/')) continue;
    const r = records.find((x) => x.key === pin.key);
    if (!r) { excluded.push({ key: pin.key, reason: 'pinned record not visible' }); continue; }
    if (r.state === 'superseded' && !r.expired) supply('approved reusable profile', typedOf(r.body), `${r.key} (pinned, superseded)`);
    else if (usable(r)) supply('approved reusable profile', typedOf(r.body), r.key);
  }
  // 5. template defaults
  supply('template default', Object.fromEntries(Object.entries(REGISTRY).filter(([, p]) => p.default !== undefined && p.status !== 'planned').map(([k, p]) => [k, p.default])), 'built-in default');

  const effective = {};
  for (const name of Object.keys(REGISTRY)) {
    const hits = LAYERS.filter((l) => name in layers[l]);
    if (!hits.length) continue;
    const def = REGISTRY[name], only = ROUTES[def.route]?.appliesToWorld;
    effective[name] = { value: layers[hits[0]][name], layer: hits[0], ref: refs[`${hits[0]}/${name}`], route: def.route, status: def.status,
      applies: !(only && world && world !== only), overridden: hits.slice(1).map((l) => ({ layer: l, value: layers[l][name] })) };
  }
  const routed = routeProfile(Object.fromEntries(Object.entries(effective).filter(([, e]) => e.applies).map(([k, e]) => [k, e.value])), { world });
  return { effective, routed, excluded, locked };
}
