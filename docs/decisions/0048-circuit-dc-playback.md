# ADR 0048 — Bounded passive DC circuit playback

Date: 2026-12-02. Status: implementation decision; no release approval.

## Decision

Allocate `SimTemplate.CIRCUIT_DC = 15` (the H4 reservation `DC_NETWORK`). Checked allocations:
1-10 are used (ADR 0045-0047), 11-14 stay reserved for joint chains, 16/17 stay reserved for RC/AC and
remain **rejected** by the validator. Append capability `circuit1`, derived from actual template use.
Wire stays 1.0 and authoring stays schemaVersion 1. No opcode, style flag, palette, section layout,
compiler default, lowering order or golden changes. An older supported-capability list refuses the
manifest before lesson bytes are fetched. Reuse the simulation record, lowerer, `SIM_START`/`SIM_END`,
the single scene clock and the renderer; no new clock, interaction mode, slider or renderer.

## Model (one network family, not SPICE)

One ideal DC voltage source (+ terminal node 1, - terminal node 0) and 1..6 linear resistors between
nodes 0..4. Nodes must be numbered 0..N without gaps. Series, parallel, divider, ladder and bridge
networks fit. No capacitors, inductors, switches, current sources, diodes or time dependence; no claim
of general circuit simulation. Ideal source and ideal wires; resistors are exact and constant (no heating,
tolerance or internal resistance).

All variables are fixed integers (min = max = initial, step 1), identified by ID, order immaterial:

| ID | Meaning | Range |
|---|---|---|
| 1 | source voltage, millivolts | 1..100000 |
| 10k+1, 10k+2 | resistor slot k node A, node B (k = 1..6, contiguous) | 0..4, A != B |
| 10k+3 | resistor slot k, ohms | 1..1000000 |
| 100+n | output: node n voltage, mV (n = 1..4, n <= highest node) | declared as 0 |
| 110+k | output: slot k current A to B, microamperes, signed | declared as 0 |
| 120 | output: current delivered by the source, microamperes | declared as 0 |

Outputs are optional and declared fixed at `[0,0,step 1,initial 0]`; they are slots the runtime fills,
never authored values. Bindings drive only `NUMERIC_VALUE_MILLI` (property 13) of root numeric labels
with expression exactly `[1, outputId]`; each label at most once, at least one binding. Showing node
voltage in a label with 3 decimals reads volts; showing current with 3 decimals reads milliamperes
(the value is microamperes). Policy 0 only; at most one circuit per lesson; no active simulation may
share a target; `SET_VAR` is rejected (circuit values are fixed). `DELETE`/`CLEAR` detach as usual.

## Validation (protocol, no solver) and diagnostics

`circuitNetlist` in `packages/protocol/src/circuit.ts` is the single semantic rule, used by the
validator. It rejects, with a message naming the slot/node: out-of-range or non-integer values,
adjustable parameters, self-connected resistors, slot gaps or partial slots, node-number gaps,
a source with no resistor (open circuit), a **floating** node (no path to ground through resistors or
the source), unknown variables, authored outputs, wrong binding property/expression/target. With
positive resistances and every node connected to ground the nodal matrix is non-singular, so singularity
is excluded by validation; the runtime still raises `CircuitError` if the solver reports otherwise.
Budget: at most 6 resistors, 5 nodes (matrix at most 5x5), resistance ratio at most 1e6. The
validator spends constant work per simulation.

## Runtime

At `SIM_START` the runtime solves once with the existing `solveDC` (modified nodal analysis, scale-aware
pivoting; its own relative residual check 1e-8 turns an ill-conditioned solve into an error rather than a
wrong number) and writes `Math.round` of each declared output into the run's value map, so the existing
persistent binding path sets label values. DC is time-invariant: no per-tick sampling, no cache, no
closures; a seek replays events and re-solves deterministically. The source current is the KCL sum at
node 1. `SIM_END reset=false` freezes the solved labels; `reset=true` restores the time-zero state,
which for a circuit is the solved state (the authored output slots stay 0 on the wire). The player shows
no value controls for a circuit. A solver failure leaves labels at their authored value and sets the
simulation error; nothing non-finite is written.

## Verification (see `ha-circuit-numerics.test.ts`, `ha-circuit.test.ts`)

Independent hand solutions (series divider, parallel pair, balanced and unbalanced bridge by hand
elimination, domain corners) agree to within 0.5 of the output unit (+1e-6). The unrounded solution has
KCL residual <= 1e-9 A and per-resistor KVL residual <= 1e-9 V; the rounded outputs satisfy KCL within
0.5 microampere per attached slot and KVL within 1 mV plus 0.5 microampere times R. Rounding is applied
once, so label error is at most half a unit. Cross-engine bit identity of floating arithmetic is not
promised.

## Limits and not done

Full `npm run check` is deferred by the owner. Real-browser, touch, screen-reader, physical-device and
educator review are NOT RUN. No transient, AC, non-linear or switched circuits, no animated current flow,
no schematic drawing (the lesson draws wires and symbols as ordinary objects), no interaction.
