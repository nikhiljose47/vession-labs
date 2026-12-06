// AM01 minimal adapter example. Run after `npm run build`:  node docs/amateur/examples/minimal-adapter.mjs
// A rigid, analytic adapter (pure function of tick) registered through the real F05 contract. It proves: registration,
// version/budget negotiation, one-writer ownership, deterministic seek, snapshot/restore and dispose.
import { ADAPTER_INTERFACE_VERSION, AdapterRegistry, AdapterUnavailable, IDENTITY, WorldCoordinator, WorldGraph } from '../../../packages/runtime/dist/world/index.js';

const TPS = 10; // lesson clock: TICK_MILLISECONDS = 100 (packages/runtime/src/clock.ts), i.e. 10 ticks/s; pass ticksPerSecond: 10 to the coordinator
export function slidingBoxAdapter(speed = 0.5) {
  let ready = false; let tick = 0;
  const descriptor = { adapterId: 'rigid.sliding-box', version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d'], representations: ['vector'], mode: 'analytic', deterministic: true, estimatedCostMs: 1, supported: true, family: 'rigid', devices: ['desktop', 'mobile'] };
  const at = (t) => ({ box: { px: (speed * t) / TPS, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 } });
  return {
    descriptor,
    prepare() { ready = true; }, initialize() { tick = 0; },
    evaluateAt(t) { if (!ready) throw new Error('not prepared'); tick = t; return at(t); },
    reset() { tick = 0; }, dispose() { ready = false; },
    negotiate(q) { const r = descriptor.representations.find((x) => q.representations.includes(x)); if (!r) throw new AdapterUnavailable('rigid', 'spatial3d', 'no shared representation'); return r; },
    snapshot() { return { adapterId: descriptor.adapterId, version: 1, tick, state: {} }; },
    restore(s) { if (s.adapterId !== descriptor.adapterId) throw new Error('wrong adapter'); tick = s.tick; },
  };
}

const registry = new AdapterRegistry();
registry.register('rigid.sliding-box', () => slidingBoxAdapter());
const adapter = registry.activate('rigid.sliding-box', 10); // lazy: only now does the adapter exist
const world = new WorldCoordinator({
  adapters: [adapter],
  graph: WorldGraph.from([{ id: 'box', kind: 'object', local: IDENTITY }]),
  ownership: [['box', 'pose', adapter.descriptor.adapterId]],
  ticksPerSecond: TPS,
});
world.start();
const a = world.advance(5).box.px;
world.seek(100); const b = world.seek(5).box.px; // seek away and back
const ok = a === b && Math.abs(a - 0.25) < 1e-12;
registry.release('rigid.sliding-box');
console.log(ok && registry.liveCount === 0 ? 'PASS minimal adapter: advance==seek, x(5)=' + a : 'FAIL ' + JSON.stringify({ a, b }));
process.exit(ok ? 0 : 1);
