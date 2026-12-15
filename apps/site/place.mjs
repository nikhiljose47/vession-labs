// V03 — meaning, not a preset name: which reusable components a story's place or prop is built from. Pure and closed: a word outside these tables is
// NOT recognised and stays visible as "unknown" (a person confirms its category or adds a picture); nothing is inferred from a similar word.
// Every component named here is a recipe of compose.mjs (original typed drawings) or an approved picture chosen by the person; coverage never counts a
// still picture as natural walking or eating (see `representation`).
const stem = (w) => w.replace(/ies$/, 'y').replace(/(?<=[^s])s$/, '');
const toks = (t) => String(t ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);

/** Place words -> the components that together draw that place. Several matching words add their components (fair lane = village + road + stalls). */
const PLACE_PARTS = Object.freeze({
  village: ['landscape', 'building', 'tree', 'road'], town: ['landscape', 'building', 'tree', 'road'], fair: ['landscape', 'stall', 'road', 'tree'], market: ['landscape', 'stall', 'road'], bazaar: ['landscape', 'stall', 'road'],
  lane: ['landscape', 'road', 'tree'], road: ['landscape', 'road', 'tree'], street: ['landscape', 'building', 'road'], path: ['landscape', 'road', 'tree'], trail: ['landscape', 'road', 'tree'],
  fountain: ['landscape', 'fountain', 'building', 'tree'], square: ['landscape', 'building', 'tree'], plaza: ['landscape', 'building', 'tree'],
  stall: ['landscape', 'stall'], shop: ['landscape', 'building'], house: ['landscape', 'building'], home: ['landscape', 'building'], cottage: ['landscape', 'building'],
  school: ['landscape', 'building', 'gate'], gate: ['landscape', 'gate'], playground: ['landscape', 'tree', 'bench'],
  park: ['landscape', 'tree', 'bench'], garden: ['landscape', 'tree', 'bench'], meadow: ['landscape', 'tree'], field: ['landscape', 'tree'], countryside: ['landscape', 'tree', 'road'], country: ['landscape', 'tree', 'road'],
  // a teaching surface is a plain page: diagrams, labels and formulas are drawn on it, so no place pieces are needed
  board: [], whiteboard: [], blackboard: [], chalkboard: [], page: [], slide: [], screen: [], diagram: [], worksheet: [], canvas: [], studio: [],
  forest: ['landscape', 'tree'], wood: ['landscape', 'tree'], woodland: ['landscape', 'tree'], hill: ['landscape', 'tree'], bridge: ['landscape', 'bridge'], bench: ['landscape', 'bench'],
});
/** Props that are drawn as a component, and which one. */
const PROP_PARTS = Object.freeze({ balloon: 'balloon', kite: 'kite', apple: 'fruit-basket', banana: 'fruit-basket', orange: 'fruit-basket', fruit: 'fruit-basket', basket: 'fruit-basket', bench: 'bench', gate: 'gate', bridge: 'bridge', stall: 'stall', fountain: 'fountain', tree: 'tree', house: 'building', building: 'building' });
/** Props a cutout figure really handles (existing rig): only these are covered without a picture or a component. */
const RIG_PROPS = new Set(['notebook', 'book', 'copybook']);

/** Components for one place label, or null when no word of it is recognised. */
export function placeParts(text) {
  const hit = toks(text).filter((w) => PLACE_PARTS[w]), parts = [];
  for (const w of hit) for (const p of PLACE_PARTS[w]) if (!parts.includes(p)) parts.push(p);
  return hit.length ? { terms: [...new Set(hit)], parts } : null;
}
/** The component that draws a prop, `rig` when the cutout figure handles it, or null (unknown: a picture, or a stated gap). */
export function propPart(name) {
  const w = toks(name);
  if (w.some((x) => RIG_PROPS.has(x))) return { kind: 'rig' };
  const t = w.find((x) => PROP_PARTS[x]);
  return t ? { kind: 'component', recipe: PROP_PARTS[t], term: t } : null;
}
export const PLACE_WORDS = Object.freeze(Object.keys(PLACE_PARTS));
export const PROP_WORDS = Object.freeze(Object.keys(PROP_PARTS));
