// Semantic object catalog (A04 v0.1). Authoring-time only: stable ids, synonyms, bounded parameters, named parts and
// anchors over the existing catalog entries. Output is ordinary schemaVersion 1 ADD data; the validator is the check.
//   import { listObjects, lookup, instantiateObject } from './semantic.mjs';
import { readFileSync } from 'node:fs';
import { instantiate } from './instantiate.mjs';
import { centrifugalFan, pistonCrank } from './build-semantic-entries.mjs';
import { partBounds } from '../../tools/quality/catalog-manifest.mjs';

const num = (def, min, max, integer = false) => ({ type: 'number', default: def, min, max, integer });
const COMMON = { scale: num(1, 0.25, 2), ox: num(0, -2000, 2000), oy: num(0, -2000, 2000) };

/** Scale each wheel about its ground contact point (y = 150), so the car stays on the road. */
function carWheels(entry, { wheelRadius }) {
  const k = wheelRadius / 30;
  const centres = { 'wheel-front': 310, 'wheel-rear': 90 };
  const T = (cx, x, y) => [Math.round(cx + (x - cx) * k), Math.round(150 + (y - 150) * k)];
  const parts = entry.parts.map((p) => {
    const cx = centres[p.region];
    if (cx === undefined) return p;
    if (p.kind === 'circle') return { ...p, geom: [...T(cx, p.geom[0], p.geom[1]), Math.round(p.geom[2] * k)] };
    return { ...p, geom: [p.geom[0].map((c) => {
      const out = [c[0]];
      for (let i = 1; i + 1 < c.length; i += 2) out.push(...T(cx, c[i], c[i + 1]));
      return out;
    })] };
  });
  const ports = { ...entry.ports, frontWheelCenter: [310, 150 - wheelRadius], rearWheelCenter: [90, 150 - wheelRadius] };
  return { ...entry, parts, ports };
}

const O = (id, name, category, synonyms, extra = {}) => ({ id, revision: 1, name, category, synonyms, entry: id, params: {}, ...extra });

export const OBJECTS = [
  O('car-side', 'Car (side view)', 'vehicles', ['car', 'automobile', 'vehicle'], { params: { wheelRadius: num(30, 24, 34, true) }, build: carWheels }),
  O('aircraft-top-view', 'Aircraft (top view)', 'vehicles', ['aircraft', 'aeroplane', 'airplane', 'plane']),
  O('gear-pair', 'Gear pair', 'mechanical', ['gears', 'gear train', 'spur gear']),
  O('piston-crank', 'Piston and crank', 'mechanical', ['piston', 'crankshaft', 'slider-crank', 'engine'], {
    params: { crankRadius: num(50, 30, 60, true), rodLength: num(140, 110, 180, true), crankAngleDeg: num(60, 0, 359) },
    build: (entry, p) => ({ ...entry, ...pistonCrank(p) }), models: ['assets/models/piston-rod.glb'],
  }),
  O('centrifugal-fan', 'Centrifugal fan', 'mechanical', ['fan', 'blower', 'impeller'], {
    params: { blades: num(8, 4, 12, true) }, build: (entry, p) => ({ ...entry, ...centrifugalFan(p) }),
  }),
  O('water-molecule', 'Water molecule', 'science', ['molecule', 'H2O', 'atom', 'bond']),
  O('electric-motor', 'DC electric motor', 'science', ['motor', 'rotor', 'stator', 'commutator']),
  O('heart-cross-section', 'Heart (schematic section)', 'biology', ['heart', 'chambers', 'ventricle', 'atrium']),
  O('lung-schematic', 'Lungs (schematic)', 'biology', ['lungs', 'respiratory', 'lobes', 'bronchi']),
  O('beaker', 'Beaker', 'laboratory', ['beaker', 'glassware', 'vessel']),
  O('microscope-schematic', 'Microscope (schematic)', 'laboratory', ['microscope', 'lens', 'optical instrument']),
];

const readEntry = (key) => JSON.parse(readFileSync(new URL(`./${key}/entry.json`, import.meta.url), 'utf8'));

/** Filter by category and/or a text matched against id, name and synonyms. */
export function listObjects({ category, query } = {}) {
  const q = query?.toLowerCase();
  return OBJECTS.filter((o) => (!category || o.category === category) &&
    (!q || [o.id, o.name, ...o.synonyms].some((s) => s.toLowerCase().includes(q))));
}

export function lookup(nameOrId) {
  const q = String(nameOrId).toLowerCase();
  return OBJECTS.find((o) => o.id === q) ?? OBJECTS.find((o) => o.synonyms.some((s) => s.toLowerCase() === q) || o.name.toLowerCase() === q);
}

function parameters(object, given) {
  const spec = { ...COMMON, ...object.params };
  for (const key of Object.keys(given)) if (!Object.hasOwn(spec, key)) throw new RangeError(`${object.id}: unknown parameter "${key}" (allowed: ${Object.keys(spec).join(', ')})`);
  const out = {};
  for (const [key, s] of Object.entries(spec)) {
    const v = given[key] ?? s.default;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < s.min || v > s.max || (s.integer && !Number.isInteger(v))) {
      throw new RangeError(`${object.id}: ${key} must be ${s.integer ? 'an integer' : 'a number'} ${s.min}..${s.max}`);
    }
    out[key] = v;
  }
  return out;
}

/** Part metadata with stable paths (`object/region/part`), instance object ids and a bounds-centre anchor point. */
function partTable(object, parts, prefix) {
  return parts.map((p) => {
    const b = partBounds(p);
    const partId = p.id.slice(prefix.length);
    return { path: `${object.id}/${p.region}/${partId}`, partId, region: p.region, objectId: p.id,
      bounds: b, anchor: b && [Math.round((b.x0 + b.x1) / 2), Math.round((b.y0 + b.y1) / 2)] };
  });
}

/** Declared metadata for one object, measured from its default build. */
export function describe(nameOrId) {
  const object = lookup(nameOrId);
  if (!object) return undefined;
  const { id, revision, name, category, synonyms } = object;
  const entry = readEntry(object.entry);
  return { id, revision, name, category, synonyms, purpose: entry.purpose, units: entry.units, reviewStatus: entry.reviewStatus,
    representations: ['vector-2d', ...(object.models ?? []).map((m) => `glb-model:${m}`)],
    parameters: { ...COMMON, ...object.params }, regions: entry.regions, ports: entry.ports ?? {},
    parts: partTable(object, entry.parts.map((p) => ({ ...p })), '').map(({ path, bounds, anchor }) => ({ path, bounds, anchor })) };
}

/**
 * Build one instance. `prefix` keeps object ids distinct between instances; part paths do not change.
 * Returns `{ events, parts, ports, anchors }`; events are plain `ADD`s at `tick`.
 */
export function instantiateObject(nameOrId, { prefix = '', tick = 0, params = {} } = {}) {
  const object = lookup(nameOrId);
  if (!object) throw new RangeError(`unknown object "${nameOrId}"`);
  if (!/^([A-Za-z0-9][A-Za-z0-9_-]{0,23})?$/.test(prefix)) throw new RangeError('prefix must be a slug of at most 24 characters');
  if (!Number.isInteger(tick) || tick < 0) throw new RangeError('tick must be a non-negative integer');
  const values = parameters(object, params);
  let entry = readEntry(object.entry);
  if (object.build) entry = object.build(entry, values);
  const { parts, ports, anchors } = instantiate(entry, { prefix, scale: values.scale, ox: values.ox, oy: values.oy });
  return {
    object: { id: object.id, revision: object.revision }, params: values,
    events: parts.map(({ region: _region, ...p }) => ({ tick, op: 'ADD', ...p })),
    parts: partTable(object, parts, prefix), ports, anchors,
  };
}
