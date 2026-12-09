/**
 * Live particles bound to a lesson's scene (ADR 0102). Every frame is recomputed from the committed spatial state and the player's tick: no clock,
 * no loop, no carried particle list, so seek and restart need no replay. The only history is student input, which a backward seek, restart or scene
 * change discards. One-way coupling: emitters read bodies, bones and valves and never move them.
 */
import { SpatialGenerator, SPATIAL_UNITS } from '@vession/protocol';
import type { SpatialObjectState, SpatialState } from '../state.js';
import { sampleSpatial, worldMatrices, type SpatialFrame } from '../spatial/evaluate.js';
import { transformPoint, type Mat4, type Vec3 } from '../spatial/math.js';
import type { SpatialParticleGroup } from '../spatial/particles.js';
import { evaluateEmitter, PARTICLE_LIMITS, type EmitterKey } from '../world/particles.js';
import { jointPoint, readBoneModel, type BoneModel } from './bones.js';
import { lifeValue, type PointMediaSource } from '../world/emitters.js';
import type { LiveEmitter, ParticlesSpec } from './spec.js';

/** Poses of objects another writer owns (the lesson's coupled world, ADR 0104), at any tick up to the one drawn. */
export type PosedAt = (tick: number) => ReadonlyMap<number, Partial<Pick<SpatialObjectState, 'position' | 'rotationTenths'>>>;
export type ParticleInputResult = { ok: true } | { ok: false; reason: string };
interface Input { tick: number; value: number | null }

export class LiveParticleRegistry implements PointMediaSource {
  private readonly specs = new Map<number, ParticlesSpec>();
  private readonly models = new Map<number, BoneModel>();
  private readonly inputsGiven = new Map<string, Input[]>();
  private readonly buffers = new Map<string, Float32Array>();
  private readonly spawns = new Int32Array(PARTICLE_LIMITS.capacity);
  private spatial: SpatialState | null = null;
  private posed: PosedAt | null = null;
  private sceneKey: number | null = null;
  private tick = 0;
  private active = 0;
  private disposed = false;

  get provenance(): PointMediaSource['provenance'] {
    return { source: 'particles.analytic@1', fidelity: 'illustration', labels: [...new Set([...this.specs.values()].flatMap((s) => s.emitters.map((e) => e.spec.label)))] };
  }

  bind(asset: number, spec: ParticlesSpec): void {
    const all = [...this.specs.entries()].filter(([id]) => id !== asset).flatMap(([, s]) => s.emitters).concat(spec.emitters);
    if (all.length > PARTICLE_LIMITS.emitters || all.reduce((n, e) => n + e.spec.capacity, 0) > PARTICLE_LIMITS.capacity) throw new RangeError('the lesson asks for more live particles than the limit');
    this.specs.set(asset, spec);
  }
  /** The skinned model an anchor is parented to, needed only by emitters that name a bone. */
  bindModel(asset: number, bytes: Uint8Array): void {
    const model = readBoneModel(bytes);
    this.models.set(asset, model);
  }
  hasModel(asset: number): boolean { return this.models.has(asset); }
  owns(asset: number): boolean { return this.specs.has(asset); }

  /** The committed state for the frame about to be drawn. */
  setScene(spatial: SpatialState, sceneKey: number, tick: number, posed: PosedAt | null = null): void {
    this.posed = posed;
    if (sceneKey !== this.sceneKey || tick < this.tick) this.inputsGiven.clear();
    this.spatial = spatial; this.sceneKey = sceneKey; this.tick = tick;
  }

  /** Student control of an emitter's opening, from now on. `null` returns it to the lesson's own opening. */
  setInput(asset: number, emitterId: string, value: number | null): ParticleInputResult {
    const emitter = this.specs.get(asset)?.emitters.find((e) => e.spec.id === emitterId);
    if (!emitter) return { ok: false, reason: 'the lesson has no such emitter' };
    if (!emitter.interactive) return { ok: false, reason: 'the lesson does not let this emitter be changed' };
    if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1)) return { ok: false, reason: 'opening must be between 0 and 1' };
    const key = `${asset}:${emitterId}`;
    const list = (this.inputsGiven.get(key) ?? []).filter((i) => i.tick < this.tick);
    list.push({ tick: this.tick, value });
    this.inputsGiven.set(key, list.slice(-64));
    return { ok: true };
  }
  inputs(asset: number): { key: string; min: number; max: number }[] {
    return (this.specs.get(asset)?.emitters ?? []).filter((e) => e.interactive).map((e) => ({ key: e.spec.id, min: 0, max: 1 }));
  }
  info(): { emitters: number; capacity: number; active: number; bytes: number } {
    const all = [...this.specs.values()].flatMap((s) => s.emitters);
    return { emitters: all.length, capacity: all.reduce((n, e) => n + e.spec.capacity, 0), active: this.active, bytes: [...this.buffers.values()].reduce((n, b) => n + b.byteLength, 0) };
  }

  groupsAt(tick: number, options: { density?: number; reducedMotion?: boolean } = {}): SpatialParticleGroup[] {
    this.active = 0;
    const spatial = this.spatial;
    if (this.disposed || !spatial || options.reducedMotion) return [];
    const ordered = [...spatial.objects.values()].sort((a, b) => a.order - b.order);
    const anchors = ordered.filter((o) => o.generator === SpatialGenerator.MODEL && o.generatorVersion === 4 && this.specs.has(o.params[0]!) && o.visible);
    if (!anchors.length) return [];

    // pose only what emitters read (anchors, valve objects and their ancestors), parents first
    const needed = new Set<number>();
    const need = (o: SpatialObjectState | undefined): void => { for (let at = o; at && !needed.has(at.id); at = spatial.objects.get(at.parent)) needed.add(at.id); };
    for (const a of anchors) {
      need(a);
      for (const e of this.specs.get(a.params[0]!)!.emitters) if ('valve' in e.opening) for (const n of e.opening.valve.objects) need(ordered[n]);
    }
    const subset: SpatialState = { ...spatial, objects: new Map(ordered.filter((o) => needed.has(o.id)).map((o) => [o.id, o])), tracks: spatial.tracks.filter((t) => needed.has(t.targetId)), labels: [] };
    const poses = new Map<number, { frame: SpatialFrame; world: Map<number, Mat4> }>();
    const poseAt = (at: number): { frame: SpatialFrame; world: Map<number, Mat4> } => {
      let p = poses.get(at);
      if (!p) {
        const moved = this.posed?.(at);
        const then = moved?.size ? { ...subset, objects: new Map([...subset.objects].map(([id, o]) => [id, { ...o, ...moved.get(id) }])) } : subset;
        const frame = sampleSpatial(then, at); p = { frame, world: worldMatrices(frame) }; poses.set(at, p);
      }
      return p;
    };

    const turn = (id: number, at: number): number => {
      const q = poseAt(at).frame.objects.find((o) => o.id === id)?.quaternion, q0 = poseAt(0).frame.objects.find((o) => o.id === id)?.quaternion;
      return q && q0 ? (2 * Math.acos(Math.min(1, Math.abs(q[0] * q0[0] + q[1] * q0[1] + q[2] * q0[2] + q[3] * q0[3]))) * 180) / Math.PI : 0;
    };
    const scripted = (e: LiveEmitter, at: number): number => {
      if ('valve' in e.opening && e.opening.valve.axis) {
        // A handwheel travels from -full/2 (closed) to +full/2 (open) about its axis, so travel above 180 degrees stays unambiguous.
        const { axis, fullAngleDeg, objects } = e.opening.valve, o = ordered[objects[0]!];
        const q = o ? poseAt(at).frame.objects.find((p) => p.id === o.id)?.quaternion : undefined;
        if (!q) return 0;
        const sign = q[3] < 0 ? -1 : 1, degrees = (2 * Math.atan2(sign * (q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2]), sign * q[3]) * 180) / Math.PI;
        return Math.max(0, Math.min(1, degrees / fullAngleDeg + 0.5));
      }
      if ('valve' in e.opening) return Math.min(1, e.opening.valve.objects.reduce((sum, n) => sum + (ordered[n] ? turn(ordered[n].id, at) : 0), 0) / e.opening.valve.fullAngleDeg);
      const keys = e.opening.keys;
      let i = 0;
      while (i < keys.length - 1 && keys[i + 1]![0] <= at) i++;
      const [t0, v0] = keys[i]!, next = keys[i + 1];
      return next && at > t0 ? v0 + ((next[1] - v0) * (at - t0)) / (next[0] - t0) : v0;
    };

    /** Emitter position and direction in the world at a tick, or null while its mount is not available. */
    const mount = (anchor: SpatialObjectState, e: LiveEmitter, at: number): { position: Vec3; direction: Vec3 } | null => {
      const { frame, world } = poseAt(at);
      let m = world.get(anchor.id);
      let point = (p: Vec3): Vec3 => p;
      if (e.bone !== null) {
        const parent = spatial.objects.get(anchor.parent);
        const model = parent ? this.models.get(parent.params[0]!) : undefined;
        if (!parent || !model || !model.has(e.bone)) return null;
        const joint = model.frame(e.bone, frame.objects.find((o) => o.id === parent.id)?.clip);
        point = (p) => jointPoint(model, joint, parent.params[1]! / SPATIAL_UNITS.LENGTH, p);
        m = world.get(parent.id);
      }
      if (!m) return null;
      const position = transformPoint(m, point(e.offset));
      const tip = transformPoint(m, point([e.offset[0] + e.direction[0], e.offset[1] + e.direction[1], e.offset[2] + e.direction[2]]));
      const direction: Vec3 = [tip[0] - position[0], tip[1] - position[1], tip[2] - position[2]];
      return Math.hypot(...direction) > 1e-9 ? { position, direction } : null;
    };

    const density = options.density ?? 1;
    const keep = density >= 1 ? 1 : Math.max(1, Math.round(1 / Math.max(0.1, density)));
    const groups: SpatialParticleGroup[] = [];
    for (const anchor of anchors) {
      const asset = anchor.params[0]!;
      this.specs.get(asset)!.emitters.forEach((e, index) => {
        const from = Math.max(0, Math.floor(tick - e.spec.lifetime * 10) - 1), to = Math.ceil(tick) + 1;
        const given = this.inputsGiven.get(`${asset}:${e.spec.id}`) ?? [];
        const track: EmitterKey[] = [];
        for (let at = from; at <= to; at++) {
          const where = mount(anchor, e, at);
          if (!where) return;
          let value: number | null = null;
          for (const i of given) if (i.tick <= at) value = i.value;
          const open = at < e.start || at >= e.stop ? 0 : value ?? scripted(e, at);
          track.push({ t: at / 10, ...where, opening: open });
        }
        const key = `${asset}:${e.spec.id}`;
        let buffer = this.buffers.get(key);
        if (!buffer) { buffer = new Float32Array(e.spec.capacity * 4); this.buffers.set(key, buffer); }
        const count = evaluateEmitter(e.spec, track, Math.min(PARTICLE_LIMITS.seconds, tick / 10), buffer, this.spawns);
        const colours = e.look.colours ?? [e.look.rgb];
        const stages: SpatialParticleGroup['particles'][] = colours.map(() => []);
        for (let i = 0; i < count; i++) {
          if (this.spawns[i]! % keep !== 0) continue; // by spawn number, so thinning never flickers
          const life = buffer[i * 4 + 3]!;
          stages[Math.min(colours.length - 1, Math.floor(life * colours.length))]!.push({ position: [buffer[i * 4]!, buffer[i * 4 + 1]!, buffer[i * 4 + 2]!], size: lifeValue(e.look.size, e.look.sizeMid, life), opacity: lifeValue(e.look.opacity, e.look.opacityMid, life) });
        }
        this.active += count; // live particles, whatever drawing density the renderer chose
        // negative ids never collide with authored SPATIAL_EMIT emitters
        stages.forEach((particles, stage) => { if (particles.length) groups.push({ emitterId: -(stage * 1_000_000 + asset * 100 + index + 1), kind: e.look.kind, rgb: colours[stage]!, particles }); });
      });
    }
    return groups;
  }

  dispose(): void {
    this.disposed = true; this.specs.clear(); this.models.clear(); this.buffers.clear(); this.inputsGiven.clear(); this.spatial = null; this.posed = null; this.active = 0;
  }
}
