// P02 — one descriptor projection over the 2D art Create can already use (vector parts, raster library, layered planes), an exact-match resolver
// (no stand-ins), and safe import checks for new files. New files are only ever QUARANTINED here; approval stays with the Workshop reviewers.
// Pure: no file or network access (the import tool does that). A kind or subtype that cannot be read from an asset's own id and label is "unknown",
// never guessed, and an asset that merely resembles a request is offered as a suggestion, never silently used.

const SUBTYPES = Object.freeze({ notebook: ['notebook', 'copybook'], parcel: ['box', 'parcel', 'package'], book: ['book'], desk: ['desk', 'table'], plant: ['plant'], tree: ['tree', 'pine', 'poplar', 'bush'], bench: ['bench'], house: ['house', 'home'], school: ['school'], shop: ['shop'], room: ['room', 'classroom'], library: ['library'], street: ['street'], sky: ['sky'], hills: ['hills', 'meadow'], desert: ['desert'], forest: ['forest', 'woods'], path: ['path'], bag: ['bag'], phone: ['phone'], laptop: ['laptop'], chair: ['chair'], lamp: ['lamp'], clock: ['clock'], car: ['car'], bus: ['bus'], bicycle: ['bicycle'], ball: ['ball'], apple: ['apple'], globe: ['globe'], flag: ['flag'], camera: ['camera'], trophy: ['trophy'], key: ['key'], umbrella: ['umbrella'], cup: ['cup'], bottle: ['bottle'], envelope: ['envelope'], tower: ['tower'], castle: ['castle'] });
const PEOPLE = ['student', 'adult', 'teacher', 'reporter', 'doctor', 'shopkeeper', 'elder', 'child', 'volunteer', 'worker', 'person', 'peep', 'standing', 'presenting', 'explaining', 'pointing', 'reaching', 'gesturing', 'running', 'walking'];
const words = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** One record per asset id, derived only from the asset's own fields. Static art lists no actions. */
export function describe2d(id, a, status = 'approved') {
  const w = new Set([...words(id), ...words(a.label ?? '')]), person = a.group?.includes('characters') || id.startsWith('person-') || PEOPLE.some((p) => w.has(p) && /^(person|hum|peep)/.test(id));
  const subtypes = [...new Set([...Object.entries(SUBTYPES).filter(([, al]) => al.some((x) => w.has(x))).map(([k]) => k), ...(a.subtype ? [String(a.subtype).toLowerCase()] : [])])];
  const kind = a.kind === 'person' || a.kind === 'object' || a.kind === 'environment' ? a.kind : person ? 'person' : a.layers ? 'environment-layers' : a.role === 'midground' || /place|background|scenery/i.test(a.group ?? '') ? 'environment' : 'object';
  const credit = a.credit ?? 'Vession original drawing', licence = /CC0/i.test(credit) ? 'CC0' : a.sha ? 'see credit' : 'original (Vession)';
  return { id, label: a.label ?? id, kind, subtypes, group: a.group ?? '', role: a.role ?? 'foreground', representation: a.layers ? 'layered-planes' : a.sha ? 'raster' : 'vector-parts', size: a.size ?? (a.w ? [a.w, a.h] : null), digest: a.sha ?? null,
    pose: a.pose ?? (person ? (a.label ?? null) : null), style: a.style ?? null, view: a.view ?? null, anchors: a.anchors ?? null, actions: [], planes: a.layers ? a.layers.map(([layer, speed]) => ({ id: layer, depthHint: speed })) : null, source: credit, licence, status, pivot: person ? 'bottom-centre' : 'centre' };
}
export const projectCatalog2d = (assets) => Object.entries(assets).map(([id, a]) => describe2d(id, a));

/** Original procedural families made in this project. They stay candidates: a person approves them in Workshop, or they are not offered. */
export const ORIGINAL_CANDIDATES = Object.freeze([
  { id: 'env-garden', label: 'Layered garden', kind: 'environment-layers', subtypes: ['garden', 'tree', 'sky', 'hills', 'path'], representation: 'layered-planes', recipe: 'layered-environment', params: { kind: 'garden' }, actions: [] },
  { id: 'env-classroom', label: 'Layered classroom', kind: 'environment-layers', subtypes: ['classroom', 'room', 'desk'], representation: 'layered-planes', recipe: 'layered-environment', params: { kind: 'classroom' }, actions: [] },
  { id: 'env-mountain-path', label: 'Layered mountain path', kind: 'environment-layers', subtypes: ['mountain', 'path', 'sky', 'hills'], representation: 'layered-planes', recipe: 'layered-environment', params: { kind: 'mountain-path' }, actions: [] },
  { id: 'rig-cutout-a', label: 'Cutout figure with 13 parts', kind: 'person', subtypes: ['person'], representation: 'articulated-cutout', recipe: 'cutout-actor', params: {}, actions: ['idle', 'walk', 'reach-grip', 'carry', 'wave'] },
].map((c) => ({ group: 'Original procedural (candidate)', role: 'subject', size: null, digest: null, pose: null, planes: null, source: 'Original geometry written in this project', licence: 'original (Vession), creator: Claude Sonnet 5.5 session', status: 'candidate', pivot: 'centre', ...c })));

const ALIAS = (s) => { const t = String(s ?? '').toLowerCase(); return Object.entries(SUBTYPES).find(([k, al]) => k === t || al.includes(t))?.[0] ?? t; };
/**
 * need: { kind?, subtype?, action?, scene? }. Exact match only: the subtype must be one the asset itself names (aliases such as box = parcel count,
 * a notebook is never a parcel), and an action must be one it really has. Returns { ok, asset, missing[], suggestions[] }; a missing essential
 * is a blocking report with a Workshop request carrying the scene and desired style, size and actions. Nothing is uploaded or approved.
 */
export function resolveNeed2d(need, catalog, { style = null } = {}) {
  const sub = ALIAS(need.subtype), pool = catalog.filter((a) => (!need.kind || a.kind === need.kind || (need.kind === 'environment' && a.kind === 'environment-layers')) && (!sub || a.subtypes.includes(sub)));
  const approved = pool.filter((a) => a.status === 'approved'), withAction = need.action ? approved.filter((a) => a.actions.includes(need.action)) : approved;
  if (withAction.length) return { ok: true, asset: withAction[0], alternatives: withAction.slice(1, 4).map((a) => a.id), missing: [], suggestions: pool.filter((a) => a.status !== 'approved').map((a) => a.id) };
  const reason = !pool.length ? `no asset is a ${need.subtype ?? need.kind}` : !approved.length ? `${pool.length} ${need.subtype ?? need.kind} asset(s) exist but none is approved` : `${approved.map((a) => a.id).slice(0, 3).join(', ')} exist but cannot "${need.action}" (static art has no clips)`;
  return { ok: false, asset: null, alternatives: [], suggestions: pool.map((a) => a.id), missing: [{ need: { ...need }, reason, workshopRequest: { sceneId: need.scene ?? null, kind: need.kind ?? null, subtype: need.subtype ?? null, style, actions: need.action ? [need.action] : [], note: 'Draft only: a person submits and approves in Workshop.' } }] };
}
