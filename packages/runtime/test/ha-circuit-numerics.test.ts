/**
 * H-A bounded DC circuit playback (ADR 0048): independent hand-solved references, KCL/KVL residuals
 * with stated tolerances, and the shared topology/bounds diagnostics.
 *
 * Tolerances: unrounded solver vs hand solution 1e-9 (A, V); a rounded output is within 0.5 of the
 * exact value in its own unit (mV or microampere) plus 1e-6 for double arithmetic.
 */
import { circuitNetlist, circuitOutputIds, CircuitParameter as C, type IrSimulation } from '@vession/protocol';
import { describe, expect, it } from 'vitest';
import { kclResiduals, solveDC, type Component } from '../src/circuit.js';
import { circuitOutputs, simulationInitialValues } from '../src/simulation.js';

type Slot = [number, number, number];
const fixed = (varId: number, value: number) => ({ varId, nameStringId: 0, minMilli: value, maxMilli: value, stepMilli: 1, initialMilli: value });

/** Build a circuit simulation: source mV, resistor slots, every output declared, one binding each. */
export function circuit(mv: number, slots: Slot[], maxNode = 4): IrSimulation {
  const variables = [fixed(C.SOURCE_MV, mv)];
  slots.forEach(([a, b, ohms], i) => variables.push(fixed(10 * (i + 1) + 1, a), fixed(10 * (i + 1) + 2, b), fixed(10 * (i + 1) + 3, ohms)));
  const nodes = new Set<number>([0, 1]); slots.forEach(([a, b]) => { nodes.add(a); nodes.add(b); });
  const outputs = circuitOutputIds(slots.length, Math.max(...nodes, 0) > maxNode ? maxNode : Math.max(...nodes));
  for (const id of outputs) variables.push({ varId: id, nameStringId: 0, minMilli: 0, maxMilli: 0, stepMilli: 1, initialMilli: 0 });
  const bindings = outputs.map((id, i) => ({ objectId: i + 1, propertyId: 13, expr: [1, id] as never }));
  return { id: 1, templateId: 15, variables, bindings, descriptionStringId: 0 };
}

const near = (actual: number | undefined, exact: number) => expect(Math.abs((actual ?? NaN) - exact)).toBeLessThanOrEqual(0.5 + 1e-6);
const mv = (out: Map<number, number>, node: number) => out.get(C.NODE_OUT + node);
const ua = (out: Map<number, number>, slot: number) => out.get(C.CURRENT_OUT + slot);

describe('hand-solved circuits (independent of the solver)', () => {
  it('series divider: 10 V, 100 + 200 ohm', () => {
    // I = 10/300 A = 33333.33 uA; V2 = I*200 = 6.6667 V = 6666.67 mV.
    const out = circuitOutputs(circuit(10000, [[1, 2, 100], [2, 0, 200]]));
    near(mv(out, 1), 10000); near(mv(out, 2), 20000 / 3);
    near(ua(out, 1), 1e5 / 3); near(ua(out, 2), 1e5 / 3); near(out.get(C.SOURCE_OUT), 1e5 / 3);
  });
  it('parallel pair: 10 V across 100 and 200 ohm', () => {
    // I1 = 10/100 = 0.1 A, I2 = 10/200 = 0.05 A, source supplies 0.15 A.
    const out = circuitOutputs(circuit(10000, [[1, 0, 100], [1, 0, 200]]));
    expect(ua(out, 1)).toBe(100000); expect(ua(out, 2)).toBe(50000); expect(out.get(C.SOURCE_OUT)).toBe(150000);
    expect(mv(out, 1)).toBe(10000);
  });
  it('unbalanced bridge, hand elimination: 12 V', () => {
    // R1 1-2 100, R2 2-0 300, R3 1-3 200, R4 3-0 200, R5 2-3 100. KCL at nodes 2 and 3 (x300, x200):
    //  7*V2 - 3*V3 = 36 ; -2*V2 + 4*V3 = 12  =>  V2 = 90/11 V, V3 = 78/11 V.
    const out = circuitOutputs(circuit(12000, [[1, 2, 100], [2, 0, 300], [1, 3, 200], [3, 0, 200], [2, 3, 100]]));
    near(mv(out, 2), 90000 / 11); near(mv(out, 3), 78000 / 11);
    near(ua(out, 5), 12e6 / 1100);          // (90/11 - 78/11)/100 A, flowing 2 -> 3
    near(ua(out, 1), 42e6 / 1100);          // (12 - 90/11)/100 A
    near(ua(out, 2), 90e6 / 3300);          // (90/11)/300 A
    near(ua(out, 3), 54e6 / 2200);          // (12 - 78/11)/200 A
    near(ua(out, 4), 78e6 / 2200);          // (78/11)/200 A
    near(out.get(C.SOURCE_OUT), 69e6 / 1100); // I1 + I3 = 69/1100 A
  });
  it('balanced Wheatstone bridge carries no bridge current, and never -0', () => {
    const out = circuitOutputs(circuit(10000, [[1, 2, 100], [2, 0, 200], [1, 3, 100], [3, 0, 200], [2, 3, 1000]]));
    expect(mv(out, 2)).toBe(mv(out, 3)); near(mv(out, 2), 20000 / 3);
    expect(Object.is(ua(out, 5), 0)).toBe(true);
  });
  it('reversed resistor node order gives the opposite sign for the same current', () => {
    const forward = circuitOutputs(circuit(6000, [[1, 2, 100], [2, 0, 200]]));
    const reversed = circuitOutputs(circuit(6000, [[1, 2, 100], [0, 2, 200]]));
    // Slot 2 now points 0 -> 2, so its current from A to B is negative while node voltages agree.
    expect(ua(reversed, 2)).toBe(-(ua(forward, 2) as number)); expect(mv(reversed, 2)).toBe(mv(forward, 2));
  });
  it('declared domain corners stay finite and exact', () => {
    // 100 V across 1 ohm: 100 A = 1e8 uA. 1 mV over 1 Mohm: 1e-9 A rounds to 0.
    expect(ua(circuitOutputs(circuit(100000, [[1, 0, 1]])), 1)).toBe(1e8);
    expect(ua(circuitOutputs(circuit(1, [[1, 0, 1000000]])), 1)).toBe(0);
    // 1 ohm in series with 1 Mohm: V2 = V * 1e6 / (1e6 + 1).
    const out = circuitOutputs(circuit(100000, [[1, 2, 1], [2, 0, 1000000]]));
    near(mv(out, 2), 100000 * 1e6 / (1e6 + 1));
    const six = circuitOutputs(circuit(48000, [[1, 2, 10], [2, 3, 20], [3, 4, 30], [4, 0, 40], [1, 3, 500], [2, 4, 600]]));
    expect(six.size).toBe(11);
  });
});

describe('KCL/KVL residuals with stated tolerances', () => {
  const nets: [string, number, Slot[]][] = [
    ['series', 10000, [[1, 2, 100], [2, 0, 200]]],
    ['bridge', 12000, [[1, 2, 100], [2, 0, 300], [1, 3, 200], [3, 0, 200], [2, 3, 100]]],
    ['ladder', 48000, [[1, 2, 10], [2, 3, 20], [3, 4, 30], [4, 0, 40], [1, 3, 500], [2, 4, 600]]],
    ['wide range', 100000, [[1, 2, 1], [2, 0, 1000000], [2, 0, 7]]],
  ];
  it.each(nets)('%s: unrounded solution residuals <= 1e-9, rounded outputs within rounding', (_name, volts, slots) => {
    const parts: Component[] = [{ id: 'V', kind: 'V', from: 1, to: 0, value: volts / 1000 },
      ...slots.map(([a, b, ohms], i): Component => ({ id: `R${i + 1}`, kind: 'R', from: a, to: b, value: ohms }))];
    const solution = solveDC(parts);
    for (const [node, residual] of kclResiduals(parts, solution)) {
      // The source row carries its own current; a node's residual is its KCL sum including V.
      expect(Math.abs(residual), `node ${node}`).toBeLessThanOrEqual(1e-9);
    }
    slots.forEach(([a, b, ohms], i) => {
      const drop = (solution.nodeVoltages.get(a) ?? 0) - (solution.nodeVoltages.get(b) ?? 0);
      expect(Math.abs(drop - solution.branchCurrents.get(`R${i + 1}`)! * ohms)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(drop)));
    });

    const out = circuitOutputs(circuit(volts, slots));
    // Rounded KCL at every non-ground node: sum of attached currents <= 0.5 uA per attached slot (+ source at node 1).
    for (let node = 1; node <= Math.max(...slots.flat().slice(0, 0), ...slots.map((s) => Math.max(s[0], s[1]))); node++) {
      let sum = node === 1 ? (out.get(C.SOURCE_OUT) ?? 0) : 0, attached = node === 1 ? 1 : 0;
      slots.forEach(([a, b], i) => { if (a === node) { sum -= ua(out, i + 1)!; attached++; } if (b === node) { sum += ua(out, i + 1)!; attached++; } });
      expect(Math.abs(sum), `rounded KCL node ${node}`).toBeLessThanOrEqual(0.5 * attached + 1e-6);
    }
    // Rounded KVL per resistor: |dV(mV) - I(uA) R / 1000| <= 1 mV (two rounded voltages) + 0.5 uA * R / 1000.
    slots.forEach(([a, b, ohms], i) => {
      const va = a === 0 ? 0 : mv(out, a)!, vb = b === 0 ? 0 : mv(out, b)!;
      expect(Math.abs(va - vb - ua(out, i + 1)! * ohms / 1000)).toBeLessThanOrEqual(1 + 0.5 * ohms / 1000 + 1e-6);
    });
  });
  it('source current from KCL equals the MNA source branch current (sign check)', () => {
    const slots: Slot[] = [[1, 2, 100], [2, 0, 300], [1, 3, 200], [3, 0, 200], [2, 3, 100]];
    const parts: Component[] = [{ id: 'V', kind: 'V', from: 1, to: 0, value: 12 },
      ...slots.map(([a, b, ohms], i): Component => ({ id: `R${i + 1}`, kind: 'R', from: a, to: b, value: ohms }))];
    const mna = -solveDC(parts).branchCurrents.get('V')! * 1e6;
    near(circuitOutputs(circuit(12000, slots)).get(C.SOURCE_OUT), mna);
  });
});

describe('topology and bounds diagnostics', () => {
  const ok: Slot[] = [[1, 2, 100], [2, 0, 200]];
  const reject = (sim: IrSimulation, text: RegExp) => expect(() => circuitNetlist(sim)).toThrow(text);
  it('accepts the baseline', () => { expect(circuitNetlist(circuit(10000, ok)).resistors).toHaveLength(2); });
  it('rejects a floating subnetwork, naming the node', () => { reject(circuit(10000, [[1, 0, 100], [2, 3, 100]]), /node 2 is floating/); });
  it('rejects unused (gapped) node numbers', () => { reject(circuit(10000, [[1, 0, 100], [1, 3, 100]]), /node 2 is unused/); });
  it('rejects a resistor shorted to itself', () => { reject(circuit(10000, [[1, 2, 100], [2, 2, 100]]), /connects node 2 to itself/); });
  it('rejects an open source (no resistor on node 1)', () => { reject(circuit(10000, [[2, 0, 100]]), /open circuit/); });
  it('rejects values and nodes outside the bounds', () => {
    reject(circuit(0, ok), /source voltage/); reject(circuit(100001, ok), /source voltage/);
    reject(circuit(10000, [[1, 0, 0]]), /ohms/); reject(circuit(10000, [[1, 0, 1000001]]), /ohms/);
    reject(circuit(10000, [[1, 5, 100]]), /node B/); reject(circuit(10000, [[1, 0, 1.5 as never]]), /ohms/);
  });
  it('rejects more than six slots, gaps in slot order and partial slots', () => {
    const seven = circuit(10000, ok); seven.variables.push(fixed(71, 1), fixed(72, 0), fixed(73, 100));
    reject(seven, /not a parameter or an output/);
    const gap = circuit(10000, ok); gap.variables = gap.variables.filter((v) => ![21, 22, 23].includes(v.varId)); gap.variables.push(fixed(31, 1), fixed(32, 0), fixed(33, 50));
    reject(gap, /contiguous/);
    const partial = circuit(10000, ok); partial.variables = partial.variables.filter((v) => v.varId !== 23);
    reject(partial, /resistor 2 ohms/);
  });
  it('rejects adjustable parameters, authored outputs and unknown variables', () => {
    const slider = circuit(10000, ok); slider.variables[0]!.maxMilli = 20000; reject(slider, /fixed integer/);
    const authored = circuit(10000, ok); authored.variables.find((v) => v.varId === C.NODE_OUT + 1)!.initialMilli = 5; authored.variables.find((v) => v.varId === C.NODE_OUT + 1)!.maxMilli = 5; reject(authored, /declared fixed at 0/);
    const unknown = circuit(10000, ok); unknown.variables.push(fixed(114, 0)); reject(unknown, /not a parameter or an output/);
  });
  it('rejects bad bindings: property, expression, duplicate target, none', () => {
    const wrongProperty = circuit(10000, ok); wrongProperty.bindings[0]!.propertyId = 1; reject(wrongProperty, /property 13/);
    const wrongExpr = circuit(10000, ok); wrongExpr.bindings[0]!.expr = [1, 1] as never; reject(wrongExpr, /\[1, outputId\]/);
    const arithmetic = circuit(10000, ok); arithmetic.bindings[0]!.expr = [2, [1, 101], [0, 1]] as never; reject(arithmetic, /\[1, outputId\]/);
    const dup = circuit(10000, ok); dup.bindings[1]!.objectId = dup.bindings[0]!.objectId; reject(dup, /at most once/);
    const none = circuit(10000, ok); none.bindings = []; reject(none, /between one/);
  });
  it('initial values carry the solved outputs and are deterministic', () => {
    const sim = circuit(10000, ok);
    expect(simulationInitialValues(sim)).toEqual(simulationInitialValues(structuredClone(sim)));
    expect(simulationInitialValues(sim).get(C.NODE_OUT + 2)).toBe(6667);
    expect(sim.variables.find((v) => v.varId === C.NODE_OUT + 2)!.initialMilli).toBe(0); // wire stays 0
  });
});
