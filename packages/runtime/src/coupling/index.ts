/** `@vession/runtime/coupling` (ADR 0104, experimental, capability `coupling1`). A lesson's own coupled world: parses the untrusted
 *  `vession.coupling1` asset and writes the committed world onto the lesson's spatial objects. Optional, never in the runtime barrel; no clock. */
import { SpatialTrackOp } from '@vession/protocol';
import type { SpatialObjectState, SpatialState } from '../state.js';
import type { Transform, WorldState } from '../world/contract.js';
import type { CoupledVertexSource } from '../world/coupled-cloth.js';
import { createCouplingWorld, type CouplingCloth, type CouplingInput, type CouplingRelease, type CouplingSpec, type CouplingWorld } from '../world/coupling.js';
export type { CouplingInput, CouplingRelease } from '../world/coupling.js';

export interface CouplingBind { /** 0-based declaration position of a root spatial object in the anchor's scene */ object: number; /** world id whose pose it shows */ id: string; rotate?: boolean }
export interface CouplingAsset { spec: CouplingSpec; bind: CouplingBind[] }

const MAX_BYTES = 65_536, MAX_BINDS = 64;
/** Track ops that write a transform. For a bound object the live world is the only writer; without it these play as the recorded alternative. */
const DRIVEN: ReadonlySet<number> = new Set([SpatialTrackOp.SPIN, SpatialTrackOp.MOVE, SpatialTrackOp.ROTATE, SpatialTrackOp.CRANK]);
const bad = (why: string): never => { throw new Error(`coupling declaration: ${why}`); };

export function parseCouplingAsset(bytes: Uint8Array): CouplingAsset {
  if (bytes.byteLength > MAX_BYTES) bad('larger than 64 KiB');
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { bad('not valid JSON'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('not an object');
  const { bind, ...spec } = raw as Record<string, unknown>;
  if (!Array.isArray(bind) || bind.length < 1 || bind.length > MAX_BINDS) bad(`bind needs 1..${MAX_BINDS} entries`);
  const seen = new Set<number>();
  for (const b of bind as CouplingBind[]) {
    if (!b || typeof b !== 'object' || Object.keys(b).some((k) => !['object', 'id', 'rotate'].includes(k))) bad('a bind is {object, id, rotate?}');
    if (!Number.isInteger(b.object) || b.object < 0 || b.object > 4095 || seen.has(b.object)) bad('bind.object must be a unique declaration position');
    if (typeof b.id !== 'string' || !/^[\w.@:-]{1,80}$/.test(b.id) || (b.rotate !== undefined && typeof b.rotate !== 'boolean')) bad('bad bind id or rotate');
    seen.add(b.object);
  }
  return { spec: spec as unknown as CouplingSpec, bind: bind as CouplingBind[] };
}

/** Quaternion -> the lesson's angles in tenths of a degree (x first, then y, then z about fixed axes). */
export function eulerTenths(q: Pick<Transform, 'qx' | 'qy' | 'qz' | 'qw'>): [number, number, number] {
  const { qx: x, qy: y, qz: z, qw: w } = q; const k = 1800 / Math.PI;
  return [
    Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * k,
    Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))) * k,
    Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * k,
  ];
}

export interface LessonCouplingOptions { durationTicks: number; cloth?: CouplingCloth }
export type CoupledPose = Partial<Pick<SpatialObjectState, 'position' | 'rotationTenths'>>;

export class LessonCoupling {
  private readonly world: CouplingWorld;
  /** Every committed tick so far (at most 101): live particles read past poses, and reading them must never rewind the solver. */
  private readonly frames = new Map<number, WorldState>();
  private reached = -1;
  private readonly released = new Map<string, number>();
  /** The tick on screen; student input forks from here, not from a look-ahead tick. */
  private shown = 0;
  private last: WorldState;
  /** Set when a step was refused (for example an unreachable target). The last committed world stays on screen. */
  error: string | null = null;

  constructor(private readonly asset: CouplingAsset, private readonly options: LessonCouplingOptions) {
    this.world = createCouplingWorld(asset.spec, options.cloth);
    this.last = this.world.coordinator.committed;
    const missing = asset.bind.find((b) => !this.last[b.id]);
    if (missing) { this.world.dispose(); bad(`bind names '${missing.id}', which no adapter writes`); }
  }

  private at(tick: number): WorldState {
    const hit = this.frames.get(tick); if (hit) return hit;
    try {
      while (this.reached < tick) {
        const state = this.world.sync(this.reached + 1); this.frames.set(++this.reached, state);
        for (const r of this.world.releases?.() ?? []) this.released.set(r.effector, r.tick);
      }
      this.error = null;
    } catch (e) { this.error = e instanceof Error ? e.message : 'coupled step refused'; }
    this.last = this.frames.get(Math.min(tick, this.reached)) ?? this.last;
    return this.last;
  }

  private clamp(tick: number): number { return Math.max(0, Math.min(this.options.durationTicks, Number.isFinite(tick) ? tick : 0)); }

  /** Poses of the bound objects at `tick` (scene ticks), by spatial object id. */
  posesAt(spatial: SpatialState, tick: number): Map<number, CoupledPose> {
    const t = this.clamp(tick), k = Math.floor(t + 1e-9), f = Math.max(0, t - k);
    const a = this.at(k), b = f > 1e-9 ? this.at(k + 1) : a;
    const ordered = [...spatial.objects.values()].sort((x, y) => x.order - y.order);
    const posed = new Map<number, CoupledPose>();
    for (const bind of this.asset.bind) {
      const o = ordered[bind.object]; if (!o) continue; // not declared yet at this tick
      if (o.parent !== 0) bad('a bound object must be a root of the scene');
      const p = a[bind.id]!, q = b[bind.id]!;
      const position: [number, number, number] = [(p.px + (q.px - p.px) * f) * 1e6, (p.py + (q.py - p.py) * f) * 1e6, (p.pz + (q.pz - p.pz) * f) * 1e6];
      posed.set(o.id, { position, ...(bind.rotate ? { rotationTenths: eulerTenths(p) } : {}) });
    }
    return posed;
  }

  /** The lesson's spatial state with bound objects posed by the coupled world at `tick`. The input is not changed. */
  apply(spatial: SpatialState, tick: number): SpatialState {
    this.shown = Math.floor(this.clamp(tick) + 1e-9);
    const posed = this.posesAt(spatial, tick);
    return { ...spatial, objects: new Map([...spatial.objects].map(([id, o]) => [id, posed.has(id) ? { ...o, ...posed.get(id) } : o])), tracks: spatial.tracks.filter((tr) => !(posed.has(tr.targetId) && DRIVEN.has(tr.op))) };
  }

  get deformation(): CoupledVertexSource | undefined {
    const d = this.world.deformation; if (!d) return undefined;
    return {
      has: (a) => d.has(a), topology: (a) => d.topology(a),
      sample: (a, tick) => { try { return d.sample(a, this.clamp(tick)); } catch (e) { this.error = e instanceof Error ? e.message : 'coupled step refused'; return null; } },
    };
  }

  /** The values a host may set with `input`. */
  inputs(): CouplingInput[] { return (this.asset.spec.inputs ?? []).map((i) => ({ ...i })); }
  /** Arms that have let go at or before `tick`. */
  releasesAt(tick: number): CouplingRelease[] {
    const t = this.clamp(tick); this.at(Math.floor(t + 1e-9));
    return [...this.released].filter(([, at]) => at <= t).map(([effector, at]) => ({ effector, tick: at }));
  }

  input(key: string, value: number): { ok: true } | { ok: false; reason: string } {
    if (!this.world.input) return { ok: false, reason: 'this coupled world takes no input' };
    try { this.world.sync(this.shown); } catch { return { ok: false, reason: 'the coupled world has stopped' }; }
    const result = this.world.input(key, value);
    if (result.ok) {
      const kept = this.world.coordinator.tick;
      for (const t of [...this.frames.keys()]) if (t > kept) this.frames.delete(t);
      this.reached = Math.min(this.reached, kept);
      for (const [effector, at] of [...this.released]) if (at > kept) this.released.delete(effector);
    }
    return result;
  }

  dispose(): void { this.frames.clear(); this.world.dispose(); }
}
