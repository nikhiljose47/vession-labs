import type { IrSimulation } from './ir.js';
import { BindableProperty as P, SimTemplate } from './objects.js';

/**
 * ADR 0048: bounded passive DC resistor network. Fixed-slot netlist on the existing simulation
 * record; the protocol validates topology and bounds but never solves (the runtime does).
 *
 * Variables (all fixed: min = max = initial, step 1):
 *   1            source voltage in millivolts, 1..100000 (+ terminal node 1, - terminal node 0)
 *   10k+1,2,3    resistor slot k (1..6): node A, node B (0..4), ohms (1..1000000)
 *   output slots 0 = min = max = initial, written only by the runtime, never authored:
 *   100+n        node n voltage in mV (n = 1..4)
 *   110+k        current in slot k from A to B in microamperes (signed)
 *   120          current delivered by the source in microamperes
 */
export const CircuitParameter = { SOURCE_MV: 1, SLOT_STRIDE: 10, NODE_OUT: 100, CURRENT_OUT: 110, SOURCE_OUT: 120 } as const;
export const CIRCUIT_MAX_SLOTS = 6;
export const CIRCUIT_MAX_NODE = 4;
export const CIRCUIT_MAX_SOURCE_MV = 100_000;
export const CIRCUIT_MIN_OHMS = 1;
export const CIRCUIT_MAX_OHMS = 1_000_000;

export const isCircuit = (template: number): boolean => template === SimTemplate.CIRCUIT_DC;

export interface CircuitResistor { slot: number; a: number; b: number; ohms: number }
export interface CircuitNetlist {
  sourceMilliVolts: number;
  resistors: CircuitResistor[];
  /** Declared output slot ids, in declaration order. */
  outputs: number[];
}

function fixedInt(sim: IrSimulation, id: number, min: number, max: number, what: string): number {
  const v = sim.variables.find((item) => item.varId === id);
  if (!v) throw new Error(`Circuit is missing ${what} (variable ${id})`);
  if (!Number.isSafeInteger(v.initialMilli) || v.initialMilli < min || v.initialMilli > max
    || v.minMilli !== v.initialMilli || v.maxMilli !== v.initialMilli || v.stepMilli !== 1) {
    throw new Error(`Circuit ${what} (variable ${id}) must be a fixed integer in ${min}..${max}, step 1`);
  }
  return v.initialMilli;
}

/** The output ids a netlist offers: node voltages 1..maxNode, slot currents, source current. */
export function circuitOutputIds(slots: number, maxNode: number): number[] {
  const ids: number[] = [];
  for (let n = 1; n <= maxNode; n++) ids.push(CircuitParameter.NODE_OUT + n);
  for (let k = 1; k <= slots; k++) ids.push(CircuitParameter.CURRENT_OUT + k);
  ids.push(CircuitParameter.SOURCE_OUT);
  return ids;
}

/** Shared semantic rule: parse, bound and topology-check one circuit; throws a readable Error. */
export function circuitNetlist(sim: IrSimulation): CircuitNetlist {
  if (!isCircuit(sim.templateId)) throw new Error('Unknown circuit template');
  const sourceMilliVolts = fixedInt(sim, CircuitParameter.SOURCE_MV, 1, CIRCUIT_MAX_SOURCE_MV, 'source voltage in millivolts');
  const stride = CircuitParameter.SLOT_STRIDE;
  const resistors: CircuitResistor[] = [];
  for (let k = 1; k <= CIRCUIT_MAX_SLOTS; k++) {
    const present = [1, 2, 3].filter((j) => sim.variables.some((v) => v.varId === stride * k + j));
    if (present.length === 0) continue;
    if (resistors.length !== k - 1) throw new Error(`Circuit resistor slots must be contiguous from 1; slot ${k} follows a gap`);
    const a = fixedInt(sim, stride * k + 1, 0, CIRCUIT_MAX_NODE, `resistor ${k} node A`);
    const b = fixedInt(sim, stride * k + 2, 0, CIRCUIT_MAX_NODE, `resistor ${k} node B`);
    const ohms = fixedInt(sim, stride * k + 3, CIRCUIT_MIN_OHMS, CIRCUIT_MAX_OHMS, `resistor ${k} ohms`);
    if (a === b) throw new Error(`Circuit resistor ${k} connects node ${a} to itself`);
    resistors.push({ slot: k, a, b, ohms });
  }
  if (resistors.length === 0) throw new Error('Circuit needs at least one resistor');

  const used = new Set<number>([0, 1]);
  for (const r of resistors) { used.add(r.a); used.add(r.b); }
  const maxNode = Math.max(...used);
  for (let n = 0; n <= maxNode; n++) {
    if (!used.has(n)) throw new Error(`Circuit node ${n} is unused; nodes must be numbered 0..${maxNode} without gaps`);
  }
  if (!resistors.some((r) => r.a === 1 || r.b === 1)) throw new Error('Circuit source (node 1) has no resistor attached: open circuit');
  // Floating check: every node must reach ground (0) through resistors or the source (1-0).
  const parent = Array.from({ length: maxNode + 1 }, (_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) i = parent[i]!; return i; };
  const join = (x: number, y: number): void => { parent[find(x)] = find(y); };
  join(1, 0);
  for (const r of resistors) join(r.a, r.b);
  for (let n = 1; n <= maxNode; n++) {
    if (find(n) !== find(0)) throw new Error(`Circuit node ${n} is floating: not connected to ground through the network`);
  }

  const allowed = new Set(circuitOutputIds(resistors.length, maxNode));
  const expected = new Set<number>([CircuitParameter.SOURCE_MV]);
  for (const r of resistors) for (let j = 1; j <= 3; j++) expected.add(stride * r.slot + j);
  const outputs: number[] = [];
  for (const v of sim.variables) {
    if (expected.has(v.varId)) continue;
    if (!allowed.has(v.varId)) throw new Error(`Circuit variable ${v.varId} is not a parameter or an output of this network`);
    if (v.minMilli !== 0 || v.maxMilli !== 0 || v.initialMilli !== 0 || v.stepMilli !== 1) {
      throw new Error(`Circuit output ${v.varId} must be declared fixed at 0 (min 0, max 0, step 1); the runtime fills it`);
    }
    outputs.push(v.varId);
  }

  if (sim.bindings.length < 1 || sim.bindings.length > allowed.size) throw new Error('Circuit needs between one and one binding per output');
  const targets = new Set<number>();
  for (const b of sim.bindings) {
    if (b.propertyId !== P.NUMERIC_VALUE_MILLI) throw new Error('Circuit bindings must drive the numeric value of a numeric label (property 13)');
    const id = Array.isArray(b.expr) && b.expr.length === 2 && b.expr[0] === 1 ? b.expr[1] : undefined;
    if (typeof id !== 'number' || !outputs.includes(id)) throw new Error('Circuit binding expression must be [1, outputId] for a declared output');
    if (targets.has(b.objectId)) throw new Error('Circuit binds each label at most once');
    targets.add(b.objectId);
  }
  return { sourceMilliVolts, resistors, outputs };
}
