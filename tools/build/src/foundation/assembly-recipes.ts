/** I05 — private semantic assembly recipes (development tooling; never shipped). Each entry names component roles, units, constraints, parameter
 *  ranges, detail tiers, collision proxy and evidence, and expands through the EXISTING authoring helpers; no geometry or motion is re-implemented.
 *  Records produced here are DRAFTS: a person reviews and approves them through the normal Studio path. */
import {
  CUBE_LIMITS, VEHICLE_LIMITS, applyMoves, crankSliderMachine, cubeGraspAnchors, cubeRecipe, gearPair, solvedCube, vehicleRecipe,
  type DrivePlan, type Recipe3d,
} from '@vession/authoring';
import { KNOWLEDGE_SCHEMA_VERSION, type KnowledgeRecord, type Param } from './knowledge.js';

export type AssemblyId = 'gear-pair' | 'crank-slider' | 'vehicle-lowspeed' | 'twisty-cube';
export type Tier = 'low' | 'high';
export interface ParamSpec { min: number; max: number; unit: Param['unit']; default: number; integer?: boolean }
export interface AssemblyDefinition {
  id: AssemblyId; name: string;
  /** semantic role -> key in the expanded recipe's `parts` */
  roles: Record<string, string>;
  params: Record<string, ParamSpec>;
  constraints: string[];
  /** tiers that really differ in drawing; a recipe with one tier draws the same for both */
  tiers: Tier[];
  evidence: string[];
}
export interface Box { centre: [number, number, number]; half: [number, number, number] }
export interface ExpandedAssembly {
  id: AssemblyId; tier: Tier; params: Record<string, number>; recipe: Recipe3d;
  /** every family is analytic: no dynamics, rig or deformation module is requested */
  capabilities: ['spatial3d'];
  /** semantic anchor -> object id */
  anchors: Record<string, string>;
  collisionProxies: Box[];
  preconditions: { kind: 'has-part'; partId: string }[];
  approximation: string;
}

const p = (min: number, max: number, unit: ParamSpec['unit'], d: number, integer = false): ParamSpec => ({ min, max, unit, default: d, ...(integer ? { integer } : {}) });
const EVIDENCE = ['docs/decisions/0088-i05-vehicle-family-and-puzzle-anchors.md', 'tools/build/test/assembly-recipes.test.ts'];

export const ASSEMBLIES: Readonly<Record<AssemblyId, AssemblyDefinition>> = {
  'gear-pair': {
    id: 'gear-pair', name: 'External spur gear pair', roles: { driver: 'driver', driven: 'driven' }, tiers: ['low'],
    params: { driverTeeth: p(6, 80, 'unitless', 12, true), drivenTeeth: p(6, 80, 'unitless', 36, true), module: p(0.001, 0.2, 'm', 0.01) },
    constraints: ['shared module', 'centre distance = module x (z1 + z2) / 2', 'driven speed = -z1/z2 x driver speed', 'axes parallel to Z', 'schematic: tooth clearance and contact are not modelled'],
    evidence: EVIDENCE,
  },
  'crank-slider': {
    id: 'crank-slider', name: 'In-line crank-slider compressor', roles: { crank: 'crank', 'crank-pin': 'crankPin', bed: 'bed' }, tiers: ['low'],
    params: { crankRadius: p(0.04, 0.3, 'm', 0.12), rodLength: p(0.1, 2, 'm', 0.45) },
    constraints: ['rodLength >= 2.5 x crankRadius', 'stroke = 2 x crankRadius', 'x = r cos(a) + sqrt(L^2 - r^2 sin^2(a))', 'schematic: no clearance, load or valve model'],
    evidence: EVIDENCE,
  },
  'vehicle-lowspeed': {
    id: 'vehicle-lowspeed', name: 'Low-speed kinematic road vehicle', roles: { body: 'body', wheels: 'wheels', anchors: 'anchors' }, tiers: ['low', 'high'],
    params: {
      wheelbase: p(...VEHICLE_LIMITS.wheelbase, 'm', 2.6), trackWidth: p(...VEHICLE_LIMITS.trackWidth, 'm', 1.5), wheelRadius: p(...VEHICLE_LIMITS.wheelRadius, 'm', 0.32),
    },
    constraints: [`speed <= ${VEHICLE_LIMITS.maxSpeed} m/s, forward only`, `steering <= ${VEHICLE_LIMITS.maxSteerDeg} deg`, 'flat ground, rolling without slip', 'no traction, suspension or crash model'],
    evidence: EVIDENCE,
  },
  'twisty-cube': {
    id: 'twisty-cube', name: 'Twisty cube (3x3x3)', roles: { cube: 'cube' }, tiers: ['low', 'high'],
    params: { size: p(CUBE_LIMITS.sizeMin, CUBE_LIMITS.sizeMax, 'm', 0.3) },
    constraints: ['face turns only (U D L R F B, prime, 2)', 'four quarter turns restore the state', 'solving = inverse of a known scramble; not a solver'],
    evidence: EVIDENCE,
  },
};

export interface ExpandOptions {
  params?: Record<string, number>; tier?: Tier; id?: string;
  /** vehicle only */ drive?: DrivePlan;
  /** cube only: moves already applied, and the face move whose grasp anchors are wanted */ scramble?: string; nextMove?: string;
}

const boxOf = (centre: [number, number, number], half: [number, number, number]): Box => ({ centre, half });

export function expandAssembly(id: AssemblyId, o: ExpandOptions = {}): ExpandedAssembly {
  const def = Object.hasOwn(ASSEMBLIES, id) ? ASSEMBLIES[id] : undefined;
  if (!def) throw new RangeError(`unknown assembly ${String(id)}`);
  for (const k of Object.keys(o.params ?? {})) if (!Object.hasOwn(def.params, k)) throw new RangeError(`${id}: unknown parameter ${k}`);
  const v: Record<string, number> = {};
  for (const [name, s] of Object.entries(def.params)) {
    const x = o.params?.[name] ?? s.default;
    if (!Number.isFinite(x) || x < s.min || x > s.max || (s.integer && !Number.isInteger(x))) throw new RangeError(`${id}: ${name} must be ${s.integer ? 'a whole number ' : ''}${s.min}..${s.max} ${s.unit}`);
    v[name] = x;
  }
  const tier: Tier = o.tier ?? 'low'; const prefix = o.id ?? id.replace(/-/g, '');
  const base = { id, tier, params: v, capabilities: ['spatial3d'] as ['spatial3d'] };
  const needs = (anchors: Record<string, string>): ExpandedAssembly['preconditions'] => Object.values(anchors).map((partId) => ({ kind: 'has-part' as const, partId }));

  if (id === 'gear-pair') {
    const g = gearPair({ id: prefix, teeth: [v.driverTeeth!, v.drivenTeeth!], module: v.module! });
    const tip = (z: number): number => (v.module! * (z + 2)) / 2; const depth = v.module! * 3;
    const anchors = { driver: g.driver, driven: g.driven };
    return { ...base, recipe: g, anchors, preconditions: needs(anchors), approximation: 'schematic gear pair: ratio and centre distance are exact; contact is not simulated',
      collisionProxies: [boxOf([0, 0, 0], [tip(v.driverTeeth!), tip(v.driverTeeth!), depth / 2]), boxOf([g.centreDistance, 0, 0], [tip(v.drivenTeeth!), tip(v.drivenTeeth!), depth / 2])] };
  }
  if (id === 'crank-slider') {
    const m = crankSliderMachine({ id: prefix, crankRadius: v.crankRadius!, rodLength: v.rodLength! });
    const bed = m.events.find((e) => e.op === 'SPATIAL_OBJECT' && e.id === m.parts.bed![0]) as unknown as { params: number[]; transform: number[] };
    const metres = (a: number[]): [number, number, number] => [a[0]! / 1e6, a[1]! / 1e6, a[2]! / 1e6];
    const anchors = { root: m.root, crank: m.parts.crank![0]!, crankPin: m.parts.crankPin![0]! };
    return { ...base, recipe: m, anchors, preconditions: needs(anchors), approximation: 'ideal crank-slider: positions are analytic; only the bed has a collision proxy',
      collisionProxies: [boxOf(metres(bed.transform), metres(bed.params).map((n) => n / 2) as [number, number, number])] };
  }
  if (id === 'vehicle-lowspeed') {
    const drive = o.drive ?? { start: [0, 0] as const, segments: [{ fromTick: 0, toTick: 20, accel: 1, steerDeg: 0 }] };
    const r = vehicleRecipe({ wheelbase: v.wheelbase!, trackWidth: v.trackWidth!, wheelRadius: v.wheelRadius! }, drive, { id: prefix, detail: tier === 'high' ? 'high' : 'basic' });
    const anchors = Object.fromEntries(Object.entries(r.anchors).map(([k, a]) => [k, a.object]));
    return { ...base, recipe: r, anchors, preconditions: needs(anchors), approximation: r.approximation, collisionProxies: [boxOf(r.groundProxy.centre, r.groundProxy.half)] };
  }
  const state = applyMoves(solvedCube(), o.scramble ?? '');
  const c = cubeRecipe({ id: prefix, size: v.size!, variant: tier === 'high' ? 'rich' : 'schematic', state });
  const grasp = o.nextMove ? cubeGraspAnchors(state, o.nextMove, prefix) : null;
  const half = v.size! / 2;
  return { ...base, recipe: c, anchors: grasp ? { faceCentre: grasp.faceCentre } : {}, preconditions: grasp?.preconditions ?? [], collisionProxies: [boxOf([0, 0, 0], [half, half, half])],
    approximation: 'discrete cube state; finger contact is not simulated' };
}

/** The private knowledge record for a recipe, always a draft: it carries no approval and no reviewer. */
export function assemblyRecord(id: AssemblyId, authorId: string, createdAt: string): KnowledgeRecord {
  const d = ASSEMBLIES[id];
  return {
    recordId: `assembly.${id}`, revision: 1, schemaVersion: KNOWLEDGE_SCHEMA_VERSION, kind: 'object', name: d.name, aliases: [], tags: ['assembly-recipe'], domain: 'mechanics', language: 'en',
    provenanceRefs: ['original procedural geometry (packages/authoring)'], reviewState: 'draft', authorId, reviewerIds: [], createdAt, factStatus: 'illustrative', capabilities: ['spatial3d'], relations: [],
    parts: Object.entries(d.roles).map(([role, partId]) => ({ partId, role })),
    params: Object.entries(d.params).flatMap(([name, s]) => [{ name: `${name}.min`, value: s.min, unit: s.unit }, { name: `${name}.max`, value: s.max, unit: s.unit }]),
    body: { constraints: d.constraints, tiers: d.tiers },
    sourceEvidence: d.evidence,
  };
}
