import { type WorldState, rigidAnalyticAdapter } from './contract.js';
import { IDENTITY, WorldCoordinator, WorldGraph } from './coordinator.js';

/**
 * Host-driven adapter between the player's single clock and the world coordinator (ADR 0075, experimental).
 * It owns no timer: the player calls `sync(tick)` with the PlaybackController's tick on every drawn frame, seek and restart.
 */
export interface WorldDriver {
  readonly tick: number;
  /** Bring the committed world to `tick`. Small forward steps advance; everything else seeks deterministically. */
  sync(tick: number): WorldState;
  reset(): void;
  dispose(): void;
}

/** One real runtime demonstration: the existing analytic rigid rotation, an anchor attached to the body, and a derived child. */
export function createRotationDriver(ticksPerRev = 50): WorldDriver {
  const adapter = rigidAnalyticAdapter(ticksPerRev); const id = adapter.descriptor.adapterId;
  adapter.prepare(10);
  const coordinator = new WorldCoordinator({
    adapters: [adapter],
    graph: WorldGraph.from([
      { id: 'body', kind: 'object', local: IDENTITY },
      { id: 'anchor', kind: 'anchor', parent: 'body', local: { px: 1, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 } },
      { id: 'label', kind: 'object', local: { px: 0, py: 0.3, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 } },
      { id: 'tag', kind: 'part', parent: 'anchor', local: { px: 0, py: 0.3, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 } },
    ]),
    ownership: [['body', 'pose', id], ['anchor', 'pose', id], ['label', 'pose', id]],
  });
  coordinator.start();
  let alive = true;
  return {
    get tick() { return coordinator.tick; },
    sync(tick) {
      if (!alive) throw new Error('world driver disposed');
      const t = Math.max(0, Math.floor(tick)); const d = t - coordinator.tick;
      if (d === 0) return coordinator.committed;
      return d > 0 && d <= 8 ? coordinator.advance(t) : coordinator.seek(t);
    },
    reset() { if (alive) coordinator.seek(0); },
    dispose() { alive = false; adapter.dispose(); },
  };
}
