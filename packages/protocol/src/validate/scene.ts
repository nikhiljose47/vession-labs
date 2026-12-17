import { isContactMotion } from '../contact.js';
import type { CborValue } from '../cbor.js';
import type { IrEvent, IrNarration, IrScene } from '../ir.js';
import { LIMITS } from '../limits.js';
import {
  AnchorKind, AnchorTarget, AnimProperty, BINDING_TARGET_TYPES, CLEAR_SCOPE_REGIONS,
  InteractionFlag, InteractionMode, isPickableSolid, LINE_TYPES, MORPHABLE_TYPES,
  EMIT_APPEARANCE_LENGTH, EMIT_MOTION_LENGTH, EmitAppearance, EmitMotion,
  MAX_DIRECTION_TENTHS, MAX_EMIT_RATE_MILLI, MAX_PARTICLE_KIND, MAX_PARTICLE_LIFETIME_TICKS,
  MAX_PARTICLE_SIZE_MILLI, MAX_PARTICLE_SPEED_MILLI, MAX_SPREAD_TENTHS,
  ObjectType as T, PATH_FOLLOW_FLAG_MASK, Region, REFLOW_TYPES, SOLID_FACE_IDS, TEXT_TYPES,
  VIEWPORT_REGIONS, SimTemplate,
} from '../objects.js';
import { Op, OP_ARITY } from '../opcodes.js';
import { ExtendedStyle, isWireColor, styleFromWire } from '../style.js';
import { COORD_LIMIT, type Ctx, isArr, isCoord, isInt, onGrid } from './context.js';
import { checkGeom, GEOM_LENGTH, rootRegion, topology } from './geometry.js';
import { ProjectileParameter } from '../projectile.js';
import { isOscillation } from '../oscillation.js';
import { isCircuit } from '../circuit.js';
import { isBeam } from '../beam.js';
import { SpatialSceneChecker } from './spatial.js';

const U32_MAX = 0xffffffff;
const MAX_LAYER = 1000;

/** Object types that may serve as a clip region (ADR 0044). */
const CLIP_SHAPE_TYPES: readonly number[] = [T.CIRCLE, T.RECT, T.ELLIPSE, T.PATH, T.POLYGON];

interface Obj {
  type: number;
  /** 0 means root. */
  parent: number;
  /** Current semantic geometry, used for MORPH topology checks. */
  geom: CborValue;
  /** Layout region; meaningful for root objects, and decides what each CLEAR scope removes. */
  region: number;
  /** The object id that clips this one (ADR 0044), if any. */
  clip?: number;
}

/** What a BRANCH needs to know about its target, computed once per lesson rather than per event. */
interface BranchTargetInfo { hasBranch: boolean; hasBlockingQuestion: boolean }

/** Validate scene ordering and limits, then dry-run every scene's event stream. */
export function checkScenes(ctx: Ctx): void {
  const { scenes, metadata } = ctx.lesson;
  if (scenes.length > LIMITS.maxScenes) ctx.err('LIMIT_EXCEEDED', '/scenes', 'too many scenes');
  const main = new Set(metadata.main);
  const branchTargets = new Map<number, BranchTargetInfo>(scenes.map((s) => [s.id, {
    hasBranch: s.events.some((e) => e.opcode === Op.BRANCH || e.opcode === Op.OFFER),
    hasBlockingQuestion: s.events.some((e) => e.opcode === Op.QUESTION_SHOW && e.fields[1] === 1),
  }]));

  let prevId = 0;
  scenes.forEach((s, i) => {
    const sp = `/scenes/${i}`;
    if (!isInt(s.id) || s.id < 1 || s.id > U32_MAX) ctx.err('SCHEMA_INVALID', `${sp}/id`, 'scene id must be >=1');
    if (s.id <= prevId) ctx.err('SCHEMA_INVALID', `${sp}/id`, 'scenes must be sorted by unique id');
    prevId = s.id;
    if (!isInt(s.durationTicks) || s.durationTicks < 1) ctx.err('SCHEMA_INVALID', `${sp}/durationTicks`, 'duration must be positive');
    if (!main.has(s.id) && s.durationTicks > LIMITS.maxBranchTicks) {
      ctx.err('LIMIT_EXCEEDED', `${sp}/durationTicks`, `branch scene exceeds ${LIMITS.maxBranchTicks} ticks`);
    }
    new SceneChecker(ctx, s, sp, main, branchTargets).run();
  });

  if (ctx.totalEvents > LIMITS.maxTotalEvents) ctx.err('LIMIT_EXCEEDED', '/scenes', 'total events exceed limit');
  if (ctx.totalPoints > LIMITS.maxTotalPoints) ctx.err('LIMIT_EXCEEDED', '/scenes', 'total points exceed limit');

  const referenced = new Set<number>();
  for (const s of scenes) {
    for (const e of s.events) if ((e.opcode === Op.BRANCH || e.opcode === Op.OFFER) && isInt(e.fields[1])) referenced.add(e.fields[1]);
  }
  scenes.forEach((s, i) => {
    if (!main.has(s.id) && !referenced.has(s.id)) ctx.warn('SEMANTIC_INVALID', `/scenes/${i}`, 'scene is neither in main nor a branch target');
  });
}

/**
 * Semantic dry run of one scene: replays events in stream order against a minimal object
 * model, checking every reference at the exact tick it is used (spec 03 section 2 step 3).
 *
 * Cost: bookkeeping is indexed so ordinary events are O(1) and removals are paid for by the
 * ADD that created them. The two inherently super-linear checks (anchor-cycle search and
 * subtree height on REPARENT) draw on the lesson-wide work budget in `Ctx.spend`.
 */
class SceneChecker {
  private readonly objs = new Map<number, Obj>();
  private readonly children = new Map<number, Set<number>>();
  private readonly rootsByRegion = new Map<number, Set<number>>();
  private readonly retired = new Set<number>();
  /** object -> track channel -> end tick of the running transition */
  private readonly tracks = new Map<number, Map<string, number>>();
  /** anchored object -> target property -> source object */
  private readonly anchors = new Map<number, Map<number, number>>();
  /** source object -> objects anchored to it */
  private readonly anchoredBy = new Map<number, Set<number>>();
  /** clip shape -> objects it clips (ADR 0044); the reverse of `Obj.clip`. */
  private readonly clipUsers = new Map<number, Set<number>>();
  private readonly activeSims = new Set<number>();
  /** Simulations started at least once in this scene; a restart is not a second activation. */
  private readonly startedSims = new Set<number>();
  private readonly interactionIds = new Set<number>();
  /** Distinct `EMIT` emitter ids in this scene, and the tick each was last declared at. */
  private readonly emitterTicks = new Map<number, number>();
  private readonly cuesById = new Map<number, IrNarration>();
  private readonly narrated = new Set<number>();
  private activeCue: IrNarration | null = null;
  private objectCapReported = false;

  // The event under inspection.
  private e: IrEvent = { tick: 0, opcode: 0, fields: [] };
  private ei = 0;
  private p = '';

  constructor(
    private readonly ctx: Ctx,
    private readonly scene: IrScene,
    private readonly sp: string,
    private readonly main: ReadonlySet<number>,
    private readonly branchTargets: ReadonlyMap<number, BranchTargetInfo>,
  ) {
    for (const cue of ctx.lesson.narration) if (cue.sceneId === scene.id) this.cuesById.set(cue.cueId, cue);
  }

  private readonly handlers: Readonly<Record<number, () => void>> = {
    [Op.SCENE_INIT]: () => this.sceneInit(),
    [Op.ADD]: () => this.add(),
    [Op.SET_GEOM]: () => this.setGeom(),
    [Op.PATCH_STYLE]: () => {
      const o = this.obj(0);
      const clip = this.checkStyle(1, true, o ? { selfId: this.fld(0) as number, parent: o.parent, type: o.type } : undefined);
      if (o && clip !== undefined) this.setClip(this.fld(0) as number, o, clip === 0 ? undefined : clip);
    },
    [Op.SET_VISIBLE]: () => { this.obj(0); this.bool(1); },
    [Op.DELETE]: () => { if (this.obj(0)) this.remove(this.fld(0) as number, true); },
    [Op.CLEAR]: () => this.clear(),
    [Op.SET_LAYER]: () => { this.obj(0); this.intIn(1, -MAX_LAYER, MAX_LAYER, 'layer'); },
    [Op.ANCHOR]: () => this.anchor(),
    [Op.REPARENT]: () => this.reparent(),
    [Op.ANIMATE]: () => this.animate(),
    [Op.REVEAL]: () => this.reveal(),
    [Op.MORPH]: () => this.morph(),
    [Op.FOCUS]: () => this.focus(),
    [Op.CAMERA]: () => this.camera(),
    [Op.CAMERA_FOLLOW]: () => this.cameraFollow(),
    [Op.HIGHLIGHT]: () => this.highlight(),
    [Op.LAYOUT]: () => { this.intIn(0, 0, 3, 'mode'); },
    [Op.SIM_START]: () => this.simStart(),
    [Op.SIM_END]: () => this.simEnd(),
    [Op.QUESTION_SHOW]: () => this.questionShow(),
    [Op.BRANCH]: () => this.branch(),
    [Op.OFFER]: () => this.offer(),
    [Op.NARRATE]: () => this.narrate(),
    [Op.STOP_NARRATION]: () => this.stopNarration(),
    [Op.CHECKPOINT]: () => this.ctx.strRef(this.fld(0), this.at(0)),
    [Op.EXPLAIN]: () => { this.obj(0); this.ctx.strRef(this.fld(1), this.at(1)); },
    [Op.SET_VAR]: () => this.setVar(),
    [Op.RESET_CAMERA]: () => this.viewportRegion(0, 'camera region'),
    [Op.SET_TEXT]: () => this.setText(),
    [Op.END]: () => undefined,
    [Op.INTERACT]: () => this.interact(),
    [Op.ANIMATE_REPEAT]: () => this.animate(true),
    [Op.PATH_FOLLOW]: () => this.pathFollow(),
    [Op.EMIT]: () => this.emit(),
    [Op.SPATIAL_CAMERA]: () => this.spatial().camera(this.e, this.p),
    [Op.SPATIAL_OBJECT]: () => this.spatial().object(this.e, this.p),
    [Op.SPATIAL_TRACK]: () => this.spatial().track(this.e, this.p),
    [Op.SPATIAL_LABEL]: () => this.spatial().label(this.e, this.p),
    [Op.SPATIAL_MATERIAL]: () => this.spatial().material(this.e, this.p),
    [Op.SPATIAL_ENVIRONMENT]: () => this.spatial().environment(this.e, this.p),
    [Op.SPATIAL_EMIT]: () => this.spatial().emit(this.e, this.p),
  };

  /** Pure 3D records of this scene (capability `spatial3d`); created on first use so 2D scenes pay nothing. */
  private spatialChecker: SpatialSceneChecker | undefined;
  private spatial(): SpatialSceneChecker {
    return (this.spatialChecker ??= new SpatialSceneChecker(this.ctx, this.scene, (id) => this.objs.has(id) || this.retired.has(id)));
  }

  run(): void {
    const { events, durationTicks } = this.scene;
    this.ctx.totalEvents += events.length;
    if (events.length === 0) return this.ctx.err('SEMANTIC_INVALID', `${this.sp}/events`, 'scene needs SCENE_INIT');

    let maxTick = 0;
    events.forEach((e, ei) => {
      this.e = e;
      this.ei = ei;
      this.p = `${this.sp}/events/${ei}`;
      const err = (msg: string, path = this.p) => this.ctx.err('SEMANTIC_INVALID', path, msg);

      if (!isInt(e.tick) || e.tick < 0 || e.tick >= durationTicks) {
        this.ctx.err('SCHEMA_INVALID', `${this.p}/tick`, `tick ${e.tick} outside scene duration ${durationTicks}`);
      }
      if (e.tick < maxTick) this.ctx.err('SCHEMA_INVALID', `${this.p}/tick`, 'events must be ordered by tick');
      maxTick = Math.max(maxTick, e.tick);

      if (ei === 0 && (e.opcode !== Op.SCENE_INIT || e.tick !== 0)) err('first event must be SCENE_INIT at tick 0');
      if (ei > 0 && e.opcode === Op.SCENE_INIT) err('SCENE_INIT may appear only once');
      if (e.opcode === Op.END && ei !== events.length - 1) err('END must be the last event');
      if (e.styleFlags !== undefined && e.opcode !== Op.ADD && e.opcode !== Op.PATCH_STYLE) {
        this.ctx.err('SCHEMA_INVALID', this.p, 'only ADD and PATCH_STYLE carry style flags');
      }

      const handler = this.handlers[e.opcode];
      const arity = OP_ARITY[e.opcode];
      if (!handler || arity === undefined) return err(`unknown opcode ${e.opcode}`, `${this.p}/opcode`);
      if (e.fields.length !== arity) return this.ctx.err('SCHEMA_INVALID', `${this.p}/fields`, `opcode ${e.opcode} needs ${arity} fields`);
      handler();
    });

    for (const id of this.cuesById.keys()) {
      if (!this.narrated.has(id)) this.ctx.err('REFERENCE_INVALID', this.sp, `cue ${id} has no NARRATE event`);
    }
  }

  /* -------------------------------------------------------------- helpers */

  private at(i: number): string { return `${this.p}/fields/${i}`; }

  /** Field i of the current event. Arity is verified before any handler runs. */
  private fld(i: number): CborValue { return this.e.fields[i]!; }

  private obj(i: number): Obj | undefined {
    const id = this.fld(i);
    const o = isInt(id) ? this.objs.get(id) : undefined;
    if (!o) {
      const why = isInt(id) && this.retired.has(id) ? `object ${id} was deleted` : `unknown object ${String(id)}`;
      this.ctx.err('REFERENCE_INVALID', this.at(i), why);
    }
    return o;
  }

  private intIn(i: number, lo: number, hi: number, what: string): boolean {
    const v = this.fld(i);
    if (isInt(v) && v >= lo && v <= hi) return true;
    this.ctx.err('SCHEMA_INVALID', this.at(i), `${what} must be ${lo}..${hi}`);
    return false;
  }

  private bool(i: number): void {
    if (typeof this.fld(i) !== 'boolean') this.ctx.err('SCHEMA_INVALID', this.at(i), 'boolean expected');
  }

  private viewportRegion(i: number, what: string): void {
    if (!VIEWPORT_REGIONS.includes(this.fld(i) as number)) this.ctx.err('SCHEMA_INVALID', this.at(i), `${what} must be 0, 5 or 6`);
  }

  /** Validate a style value array; an extended alt-text id is a string reference like any other. */
  private checkStyle(i: number, allowNull: boolean, owner?: { selfId: number; parent: number; type: number }): number | undefined {
    const values = this.fld(i);
    if (!isArr(values)) { this.ctx.err('SCHEMA_INVALID', this.at(i), 'styleValues must be an array'); return undefined; }
    try {
      const style = styleFromWire(this.e.styleFlags ?? 0, values, allowNull);
      const alt = style.extended?.get(ExtendedStyle.ALT_STRING_ID);
      if (alt !== undefined) this.ctx.strRef(alt, this.at(i));
      // `extended` replaces the whole group, so its presence without key 13 clears the clip.
      if (style.extended === undefined) return undefined;
      if ((style.extended?.has(ExtendedStyle.PIVOT_X) ?? false) !== (style.extended?.has(ExtendedStyle.PIVOT_Y) ?? false)) {
        this.ctx.err('SEMANTIC_INVALID', this.at(i), 'pivotX and pivotY must be set together');
      }
      const clip = style.extended?.get(ExtendedStyle.CLIP_SHAPE);
      if (clip === undefined) return 0;
      if (owner) this.checkClipShape(clip, owner, i);
      return clip;
    } catch (x) {
      this.ctx.err('SCHEMA_INVALID', this.at(i), (x as Error).message);
      return undefined;
    }
  }

  /** ADR 0044: a clip shape is an earlier, drawable, un-clipped object that shares the clipped object's parent. */
  /** Record (or clear) which shape clips `id`, keeping the reverse index in step. */
  private setClip(id: number, o: Obj, clip: number | undefined): void {
    if (o.clip !== undefined) {
      const users = this.clipUsers.get(o.clip);
      users?.delete(id);
      if (users?.size === 0) this.clipUsers.delete(o.clip);
    }
    o.clip = clip;
    if (clip !== undefined) this.setOf(this.clipUsers, clip).add(id);
  }

  private checkClipShape(clip: number, owner: { selfId: number; parent: number; type: number }, i: number): void {
    const at = this.at(i);
    const target = this.objs.get(clip);
    if (clip === owner.selfId) return this.ctx.err('SEMANTIC_INVALID', at, 'an object cannot be its own clip shape');
    if (this.clipUsers.get(owner.selfId)?.size) this.ctx.err('SEMANTIC_INVALID', at, 'an object that is already used as a clip shape cannot itself be clipped (no nested clipping)');
    if (!target) return this.ctx.err('REFERENCE_INVALID', at, `clip shape ${clip} does not exist (add it before it is referenced)`);
    if (!CLIP_SHAPE_TYPES.includes(target.type)) this.ctx.err('SEMANTIC_INVALID', at, 'a clip shape must be a circle, rect, ellipse, path or polygon');
    else if (target.parent !== owner.parent) this.ctx.err('SEMANTIC_INVALID', at, 'a clip shape must share the parent of the object it clips');
    else if (target.clip !== undefined) this.ctx.err('SEMANTIC_INVALID', at, 'a clip shape cannot itself be clipped (no nested clipping)');
  }

  /** A transition must finish within the scene (spec 02 section 2). Field i is an int already. */
  private transitionEnd(i: number): number {
    const d = this.fld(i) as number;
    if (this.e.tick + d > this.scene.durationTicks) {
      this.ctx.err('SEMANTIC_INVALID', this.at(i), 'transition extends beyond scene end');
    }
    return d;
  }

  /** Overlapping transitions on the same object property are not allowed. */
  private track(id: number, channel: string, duration: number): void {
    let t = this.tracks.get(id);
    if (!t) this.tracks.set(id, (t = new Map()));
    const end = t.get(channel);
    if (end !== undefined && this.e.tick < end) this.ctx.err('SEMANTIC_INVALID', this.p, 'overlapping animation on the same property');
    t.set(channel, this.e.tick + duration);
  }

  private setOf<K, V>(map: Map<K, Set<V>>, key: K): Set<V> {
    let s = map.get(key);
    if (!s) map.set(key, (s = new Set()));
    return s;
  }

  /** Depth of an object below the root (a root object has depth 0). Bounded by the nesting cap. */
  private depth(id: number): number {
    let d = 0;
    for (let o = this.objs.get(id); o && o.parent !== 0 && d <= LIMITS.maxNestingDepth; o = this.objs.get(o.parent)) d++;
    return d;
  }

  /** Height of the subtree under `id`. Charges the work budget per node visited. */
  private subtreeHeight(id: number): number {
    let height = 0;
    const stack: [number, number][] = [[id, 0]];
    while (stack.length > 0) {
      const [cur, h] = stack.pop()!;
      if (!this.ctx.spend(1, this.p)) return height;
      height = Math.max(height, h);
      for (const c of this.children.get(cur) ?? []) stack.push([c, h + 1]);
    }
    return height;
  }

  private isAncestor(ancestor: number, of: number): boolean {
    let d = 0;
    for (let o = this.objs.get(of); o && o.parent !== 0 && d++ <= LIMITS.maxNestingDepth; o = this.objs.get(o.parent)) {
      if (o.parent === ancestor) return true;
    }
    return false;
  }

  private attach(id: number, o: Obj): void {
    this.setOf(this.children, o.parent).add(id);
    if (o.parent === 0) this.setOf(this.rootsByRegion, o.region).add(id);
  }

  private detach(id: number, o: Obj): void {
    this.children.get(o.parent)?.delete(id);
    if (o.parent === 0) this.rootsByRegion.get(o.region)?.delete(id);
  }

  /** Remove an object and all descendants; cancel their tracks and every anchor touching them. */
  private remove(rootId: number, explicit: boolean): void {
    const root = this.objs.get(rootId);
    if (root) this.detach(rootId, root);
    const stack = [rootId];
    const gone: Array<{ id: number; clip: number | undefined }> = [];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (!this.objs.has(id)) continue;
      gone.push({ id, clip: this.objs.get(id)!.clip });
      for (const c of this.children.get(id) ?? []) stack.push(c);
      this.children.delete(id);
      this.objs.delete(id);
      this.retired.add(id);
      this.tracks.delete(id);
      this.cancelAnchors(id);
    }
    this.releaseClips(gone, explicit);
  }

  /**
   * ADR 0044 lifetime: an object leaving the scene stops being a clip shape and stops being clipped.
   * Deleting a shape that a surviving object still uses is an authoring error for an explicit
   * DELETE (the window would silently vanish); a CLEAR is a wholesale reset, so it just unclips.
   */
  private releaseClips(gone: ReadonlyArray<{ id: number; clip: number | undefined }>, explicit: boolean): void {
    const goneSet = new Set(gone.map((g) => g.id));
    for (const { id, clip } of gone) {
      if (clip !== undefined) {
        const users = this.clipUsers.get(clip);
        users?.delete(id);
        if (users?.size === 0) this.clipUsers.delete(clip);
      }
      for (const user of [...(this.clipUsers.get(id) ?? [])]) {
        const owner = this.objs.get(user);
        if (!owner || goneSet.has(user)) continue;
        if (explicit) this.ctx.err('SEMANTIC_INVALID', this.p, `object ${id} is the clip shape of object ${user}; clear that clipShape (PATCH_STYLE) or delete object ${user} first`);
        this.setClip(user, owner, undefined);
      }
      this.clipUsers.delete(id);
    }
  }

  private cancelAnchors(id: number): void {
    const own = this.anchors.get(id);
    if (own) {
      for (const src of own.values()) this.anchoredBy.get(src)?.delete(id);
      this.anchors.delete(id);
    }
    for (const dependent of this.anchoredBy.get(id) ?? []) {
      const m = this.anchors.get(dependent);
      if (m) for (const [prop, src] of m) if (src === id) m.delete(prop);
    }
    this.anchoredBy.delete(id);
  }

  private unanchor(target: number, prop: number): void {
    const m = this.anchors.get(target);
    const src = m?.get(prop);
    if (m === undefined || src === undefined) return;
    m.delete(prop);
    if (![...m.values()].includes(src)) this.anchoredBy.get(src)?.delete(target);
  }

  /** True if following anchor sources from `from` reaches `to`. Charges the work budget per node. */
  private anchorReaches(from: number, to: number): boolean {
    const seen = new Set<number>();
    const stack = [from];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === to) return true;
      if (seen.has(cur)) continue;
      // Out of budget: stop searching. Ctx.spend has already recorded a blocking error.
      if (!this.ctx.spend(1, this.p)) return false;
      seen.add(cur);
      for (const src of this.anchors.get(cur)?.values() ?? []) stack.push(src);
    }
    return false;
  }

  /* -------------------------------------------------------------- handlers */

  private sceneInit(): void {
    this.ctx.strRef(this.fld(0), this.at(0));
    this.intIn(1, 0, 0, 'layoutProfile');
    this.intIn(2, 1, 8192, 'viewW');
    this.intIn(3, 1, 8192, 'viewH');
  }

  private add(): void {
    const [id, type, parent, layer, geom] = this.e.fields;
    if (!isInt(id) || id < 1 || id > U32_MAX) return this.ctx.err('SCHEMA_INVALID', this.at(0), 'object id must be >=1');
    if (this.objs.has(id) || this.retired.has(id) || this.spatialChecker?.has(id)) this.ctx.err('SEMANTIC_INVALID', this.at(0), `object id ${id} already used in this scene`);
    if (!isInt(type) || GEOM_LENGTH[type] === undefined) return this.ctx.err('SCHEMA_INVALID', this.at(1), 'object type must be 1..16');

    let parentId = 0;
    if (!isInt(parent) || parent < 0) {
      this.ctx.err('SCHEMA_INVALID', this.at(2), 'invalid parent');
    } else if (parent !== 0) {
      const po = this.objs.get(parent);
      if (!po || po.type !== T.GROUP) this.ctx.err('REFERENCE_INVALID', this.at(2), 'parent must be an existing group');
      else if (REFLOW_TYPES.includes(type)) this.ctx.err('SEMANTIC_INVALID', this.at(2), 'reflow text/formula must be a root object');
      else if (this.depth(parent) + 1 >= LIMITS.maxNestingDepth) this.ctx.err('LIMIT_EXCEEDED', this.at(2), 'group nesting too deep');
      else parentId = parent;
    }

    if (!isInt(layer) || Math.abs(layer) > MAX_LAYER) this.ctx.err('SCHEMA_INVALID', this.at(3), 'layer must be a small integer');
    checkGeom(this.ctx, type, geom!, this.at(4));
    const clip = this.checkStyle(5, false, { selfId: id, parent: parentId, type });

    if (this.objs.has(id)) return; // keep the original on a duplicate id
    const o: Obj = { type, parent: parentId, geom: geom!, region: parentId === 0 ? rootRegion(type, geom!) : Region.DIAGRAM };
    this.objs.set(id, o);
    if (clip) this.setClip(id, o, clip);
    this.attach(id, o);
    if (this.objs.size > LIMITS.maxObjectsPerScene && !this.objectCapReported) {
      this.objectCapReported = true;
      this.ctx.err('LIMIT_EXCEEDED', this.p, 'too many active objects');
    }
  }

  private setGeom(): void {
    const o = this.obj(0);
    if (!o) return;
    const id = this.fld(0) as number;
    checkGeom(this.ctx, o.type, this.fld(1), this.at(1));
    this.detach(id, o);
    o.geom = this.fld(1);
    if (o.parent === 0) o.region = rootRegion(o.type, o.geom);
    this.attach(id, o);
  }

  private clear(): void {
    if (!this.intIn(0, 0, 3, 'scope')) return;
    const regions = CLEAR_SCOPE_REGIONS[this.fld(0) as number]!;
    // Only roots that are actually removed are visited, so CLEAR costs O(removed), not O(board).
    const sets = regions === 'all' ? [this.children.get(0)] : regions.map((r) => this.rootsByRegion.get(r));
    for (const set of sets) for (const id of [...(set ?? [])]) this.remove(id, false);
  }

  private anchor(): void {
    const o = this.obj(0);
    if (!this.intIn(1, 1, 3, 'target property')) return;
    const target = this.fld(0) as number;
    const prop = this.fld(1) as number;
    if (o && REFLOW_TYPES.includes(o.type)) this.ctx.err('SEMANTIC_INVALID', this.at(0), 'reflow text/formula cannot be anchored');
    if (o && prop !== AnchorTarget.POSITION && !LINE_TYPES.includes(o.type)) {
      this.ctx.err('SEMANTIC_INVALID', this.at(1), 'line start/end anchors apply to lines and arrows only');
    }

    const d = this.fld(2);
    if (d === null) return this.unanchor(target, prop);
    const shapeOk = isArr(d) && d.length === 5 && d.every(isInt) && (d[1] as number) >= 1 && (d[1] as number) <= 5;
    if (!shapeOk) return this.ctx.err('SCHEMA_INVALID', this.at(2), 'anchor must be [source,kind,param,offX,offY] or null');
    const [srcId, kind, , offX, offY] = d as number[];
    if (!isCoord(offX) || !isCoord(offY)) {
      this.ctx.err('SCHEMA_INVALID', `${this.at(2)}/3`, `anchor offset must be a coordinate within +/-${COORD_LIMIT}`);
    }

    const src = this.objs.get(srcId!);
    if (!src) return this.ctx.err('REFERENCE_INVALID', `${this.at(2)}/0`, 'anchor source not found');
    if (o && src.parent !== o.parent) this.ctx.err('SEMANTIC_INVALID', `${this.at(2)}/0`, 'anchor source and target must share a parent');
    if (kind === AnchorKind.CIRCLE_EDGE && src.type !== T.CIRCLE) {
      this.ctx.err('SEMANTIC_INVALID', `${this.at(2)}/1`, 'circle-edge anchor needs a circle source');
    }
    if ((kind === AnchorKind.START || kind === AnchorKind.END || kind === AnchorKind.MIDPOINT) && !LINE_TYPES.includes(src.type)) {
      this.ctx.err('SEMANTIC_INVALID', `${this.at(2)}/1`, 'start/end/midpoint anchors need a line or arrow source');
    }
    if (!o) return;
    // Re-asserting an existing edge cannot create a cycle; skip the search.
    if (this.anchors.get(target)?.get(prop) === srcId) return;
    // A cycle needs a path of anchors from the source back to the target, which can only
    // exist if something already depends on the target. New objects and chain ends have no
    // dependents, so the common cases cost O(1) and only genuinely tangled graphs search.
    const targetHasDependents = (this.anchoredBy.get(target)?.size ?? 0) > 0;
    if (srcId === target || (targetHasDependents && this.anchorReaches(srcId!, target))) {
      return this.ctx.err('SEMANTIC_INVALID', this.p, 'anchor cycle');
    }

    this.unanchor(target, prop);
    let m = this.anchors.get(target);
    if (!m) this.anchors.set(target, (m = new Map()));
    m.set(prop, srcId!);
    this.setOf(this.anchoredBy, srcId!).add(target);
  }

  private reparent(): void {
    const o = this.obj(0);
    this.intIn(2, -MAX_LAYER, MAX_LAYER, 'layer');
    const np = this.fld(1);
    if (!isInt(np) || np < 0) return this.ctx.err('SCHEMA_INVALID', this.at(1), 'invalid parent');
    if (!o) return;
    const id = this.fld(0) as number;

    if (np !== 0) {
      const po = this.objs.get(np);
      if (!po || po.type !== T.GROUP) return this.ctx.err('REFERENCE_INVALID', this.at(1), 'parent must be an existing group');
      if (REFLOW_TYPES.includes(o.type)) return this.ctx.err('SEMANTIC_INVALID', this.p, 'reflow text/formula must stay at root');
      if (np === id || this.isAncestor(id, np)) return this.ctx.err('SEMANTIC_INVALID', this.p, 'reparent would create a cycle');
      if (this.depth(np) + 1 + this.subtreeHeight(id) >= LIMITS.maxNestingDepth) {
        return this.ctx.err('LIMIT_EXCEEDED', this.at(1), 'group nesting too deep');
      }
    }

    // ADR 0044: a clip shape and the object it clips share a parent. Moving either alone would break
    // that silently at render time, so refuse and ask for the clip to be cleared first.
    if (o.clip !== undefined && this.objs.get(o.clip)?.parent !== np) {
      return this.ctx.err('SEMANTIC_INVALID', this.p, `object ${id} is clipped by object ${o.clip}, which would no longer share its parent; clear clipShape first`);
    }
    for (const user of this.clipUsers.get(id) ?? []) {
      if (this.objs.get(user)?.parent !== np) {
        return this.ctx.err('SEMANTIC_INVALID', this.p, `object ${id} is the clip shape of object ${user}, which would no longer share its parent; clear that clipShape first`);
      }
    }

    this.detach(id, o);
    o.parent = np;
    o.region = np === 0 ? rootRegion(o.type, o.geom) : Region.DIAGRAM;
    this.attach(id, o);

    // Anchors require a shared parent in v1; moving one end breaks the link.
    const linked = [...(this.anchors.get(id)?.values() ?? []), ...(this.anchoredBy.get(id) ?? [])];
    if (linked.some((other) => this.objs.get(other)?.parent !== np)) {
      this.ctx.err('SEMANTIC_INVALID', this.p, 'reparent separates anchored objects onto different parents');
    }
  }

  private animate(repeat = false): void {
    const o = this.obj(0);
    // Duration 0 is an instant change; only HIGHLIGHT requires a positive duration (spec 02 section 6).
    if (!this.intIn(1, 1, 7, 'property') || !this.intIn(4, 0, 3, 'easing') || !this.intIn(3, 0, U32_MAX, 'duration')) return;
    const prop = this.fld(1) as number;
    const to = this.fld(2);
    const pair = isArr(to) && to.length === 2 && to.every(isInt);
    const valid =
      prop === AnimProperty.TRANSLATION ? pair && to.every(isCoord)
        : prop === AnimProperty.ORIENTATION_3D ? pair
          : prop === AnimProperty.ROTATION ? isInt(to)
            : prop === AnimProperty.SCALE ? isInt(to) && to > 0
              : (prop === AnimProperty.COLOR || prop === AnimProperty.FILL_COLOR) ? (isInt(to) && to >= 0 && to <= 7) || (isArr(to) && to.length === 3 && to.every((c) => isInt(c) && c >= 0 && c <= 255)) // palette index or RGB
                : isInt(to) && to >= 0 && to <= 1000; // OPACITY
    if (!valid) this.ctx.err('SCHEMA_INVALID', this.at(2), 'invalid animation target for property');
    if (prop === AnimProperty.ORIENTATION_3D && o && o.type !== T.PRIMITIVE_3D) {
      this.ctx.err('SEMANTIC_INVALID', this.p, '3D orientation applies to 3D primitives only');
    }
    let duration: number;
    if (repeat) {
      // B01-b: the iteration count is finite on the wire, so the runtime has no unbounded loop.
      if (!this.intIn(5, 1, LIMITS.maxMotionRepeats, 'repeat count')
        || !this.intIn(6, 0, 1, 'repeat mode') || !this.intIn(7, 0, U32_MAX, 'start delay')) return;
      duration = (this.fld(7) as number) + (this.fld(3) as number) * (this.fld(5) as number);
      if (this.e.tick + duration > this.scene.durationTicks) {
        this.ctx.err('SEMANTIC_INVALID', this.at(3), 'repeated animation extends beyond scene end');
      }
    } else duration = this.transitionEnd(3);
    if (o) this.track(this.fld(0) as number, `animate:${prop}`, duration);
  }

  /** B01-c: a target object driven along a native path or polygon by arc length. */
  private pathFollow(): void {
    const o = this.obj(0);
    const path = this.obj(1);
    if (path && path.type !== T.PATH && path.type !== T.POLYGON) {
      this.ctx.err('SEMANTIC_INVALID', this.at(1), 'path following needs a path or polygon object');
    }
    if (o && path && this.fld(0) === this.fld(1)) {
      this.ctx.err('SEMANTIC_INVALID', this.p, 'an object cannot follow itself');
    }
    if (!this.intIn(2, 0, 1000, 'start progress') || !this.intIn(3, 0, 1000, 'end progress')) return;
    if (!this.intIn(4, 0, U32_MAX, 'duration') || !this.intIn(5, 0, 3, 'easing')) return;
    if (!this.intIn(6, 0, PATH_FOLLOW_FLAG_MASK, 'flags')
      || !this.intIn(7, 1, LIMITS.maxMotionRepeats, 'repeat count')) return;
    const duration = (this.fld(4) as number) * (this.fld(7) as number);
    if (this.e.tick + duration > this.scene.durationTicks) {
      this.ctx.err('SEMANTIC_INVALID', this.at(4), 'path motion extends beyond scene end');
    }
    if (!o) return;
    const id = this.fld(0) as number;
    // Path following writes the same transient channels as ANIMATE, so an overlap is an error.
    this.track(id, `animate:${AnimProperty.TRANSLATION}`, duration);
    if (((this.fld(6) as number) & 1) !== 0) this.track(id, `animate:${AnimProperty.ROTATION}`, duration);
  }

  /**
   * ADR 0038: a bounded particle emitter. Only parameters are checked here; no particle exists
   * until the runtime derives one from the seed and the clock, so there is nothing per-particle
   * to validate. Every bound below is a named constant, and the whole emission plus the last
   * particle's lifetime must finish inside the scene, as every other transition must.
   */
  private emit(): void {
    const id = this.fld(0);
    if (!isInt(id) || id < 1 || id > U32_MAX) this.ctx.err('SCHEMA_INVALID', this.at(0), 'emitter id must be >=1');
    else if (this.emitterTicks.has(id)) {
      // A later EMIT with the same id replaces the earlier one, so two at the same tick would
      // leave the result depending on event order alone.
      if (this.emitterTicks.get(id) === this.e.tick) this.ctx.err('SEMANTIC_INVALID', this.at(0), 'two emitters with the same id at the same tick');
      this.emitterTicks.set(id, this.e.tick);
    } else if (this.emitterTicks.size >= LIMITS.maxEmittersPerScene) {
      this.ctx.err('LIMIT_EXCEEDED', this.p, `more than ${LIMITS.maxEmittersPerScene} emitters in a scene`);
    } else this.emitterTicks.set(id, this.e.tick);

    this.intIn(1, 1, MAX_PARTICLE_KIND, 'particle kind');
    // Anchor 0 means the scene origin: rain and speed lines need no object to ride on.
    if (this.fld(2) !== 0) this.obj(2);
    const ok = this.intIn(3, 0, U32_MAX, 'duration')
      && this.intIn(4, 0, U32_MAX, 'seed')
      && this.intIn(5, 1, MAX_EMIT_RATE_MILLI, 'spawn rate')
      && this.intIn(6, 1, MAX_PARTICLE_LIFETIME_TICKS, 'lifetime')
      && this.intIn(7, 1, LIMITS.maxParticlesPerEmitter, 'max particles');
    if (ok) {
      const span = (this.fld(3) as number) + (this.fld(6) as number);
      if (this.e.tick + span > this.scene.durationTicks) {
        this.ctx.err('SEMANTIC_INVALID', this.at(3), 'emission and the last particle lifetime extend beyond scene end');
      }
      const wanted = Math.ceil((this.fld(5) as number) * (this.fld(6) as number) / 1000);
      if (wanted > (this.fld(7) as number)) {
        this.ctx.warn('LIMIT_EXCEEDED', this.at(7), `rate and lifetime ask for ${wanted} particles; the oldest are dropped at ${this.fld(7) as number}`);
      }
    }

    const motion = this.fld(8);
    if (!isArr(motion) || motion.length !== EMIT_MOTION_LENGTH || !motion.every(isInt)) {
      this.ctx.err('SCHEMA_INVALID', this.at(8), 'motion must be [directionTenths, spreadTenths, speedMilli, gravityMilli]');
    } else {
      const [direction, spread, speed, gravity] = motion as number[];
      if (direction! < 0 || direction! > MAX_DIRECTION_TENTHS) this.ctx.err('SCHEMA_INVALID', `${this.at(8)}/${EmitMotion.DIRECTION}`, `direction must be 0..${MAX_DIRECTION_TENTHS}`);
      if (spread! < 0 || spread! > MAX_SPREAD_TENTHS) this.ctx.err('SCHEMA_INVALID', `${this.at(8)}/${EmitMotion.SPREAD}`, `spread must be 0..${MAX_SPREAD_TENTHS}`);
      if (speed! < 0 || speed! > MAX_PARTICLE_SPEED_MILLI) this.ctx.err('SCHEMA_INVALID', `${this.at(8)}/${EmitMotion.SPEED}`, `speed must be 0..${MAX_PARTICLE_SPEED_MILLI}`);
      if (Math.abs(gravity!) > MAX_PARTICLE_SPEED_MILLI) this.ctx.err('SCHEMA_INVALID', `${this.at(8)}/${EmitMotion.GRAVITY}`, `gravity must be within +/-${MAX_PARTICLE_SPEED_MILLI}`);
    }

    const look = this.fld(9);
    if (!isArr(look) || look.length !== EMIT_APPEARANCE_LENGTH) {
      this.ctx.err('SCHEMA_INVALID', this.at(9), 'appearance must be [sizeStartMilli, sizeEndMilli, opacityStart, opacityEnd, color]');
      return;
    }
    const sizeStart = look[EmitAppearance.SIZE_START], sizeEnd = look[EmitAppearance.SIZE_END];
    if (!isInt(sizeStart) || sizeStart < 1 || sizeStart > MAX_PARTICLE_SIZE_MILLI) {
      this.ctx.err('SCHEMA_INVALID', `${this.at(9)}/${EmitAppearance.SIZE_START}`, `start size must be 1..${MAX_PARTICLE_SIZE_MILLI}`);
    }
    if (!isInt(sizeEnd) || sizeEnd < 0 || sizeEnd > MAX_PARTICLE_SIZE_MILLI) {
      this.ctx.err('SCHEMA_INVALID', `${this.at(9)}/${EmitAppearance.SIZE_END}`, `end size must be 0..${MAX_PARTICLE_SIZE_MILLI}`);
    }
    for (const slot of [EmitAppearance.OPACITY_START, EmitAppearance.OPACITY_END]) {
      const v = look[slot];
      if (!isInt(v) || v < 0 || v > 1000) this.ctx.err('SCHEMA_INVALID', `${this.at(9)}/${slot}`, 'opacity must be 0..1000');
    }
    if (!isWireColor(look[EmitAppearance.COLOR])) {
      this.ctx.err('SCHEMA_INVALID', `${this.at(9)}/${EmitAppearance.COLOR}`, 'colour must be a palette index or three RGB bytes');
    }
  }

  private reveal(): void {
    const o = this.obj(0);
    this.intIn(2, 0, 2, 'mode');
    if (!this.intIn(1, 0, U32_MAX, 'duration')) return;
    const duration = this.transitionEnd(1);
    if (o) this.track(this.fld(0) as number, 'reveal', duration);
  }

  private morph(): void {
    const o = this.obj(0);
    this.intIn(3, 0, 3, 'easing');
    if (!this.intIn(2, 0, U32_MAX, 'duration')) return;
    const duration = this.transitionEnd(2);
    if (!o) return;
    const assembly = o.type === T.PRIMITIVE_3D && isArr(o.geom) && o.geom[4] === 8;
    if (!MORPHABLE_TYPES.includes(o.type) && !assembly) return this.ctx.err('SEMANTIC_INVALID', this.p, 'object type cannot morph');
    const target = this.fld(1);
    checkGeom(this.ctx, o.type, target, this.at(1));
    if (topology(o.type, o.geom) !== topology(o.type, target)) {
      this.ctx.err('SEMANTIC_INVALID', this.at(1), 'MORPH target must keep the same topology (path commands, point count, closure, sector flag)');
    }
    this.track(this.fld(0) as number, 'morph', duration);
    o.geom = target;
  }

  private focus(): void {
    if (!this.intIn(1, 0, U32_MAX, 'duration') || !this.intIn(2, 0, 1000, 'dim')) return;
    if (this.fld(1) === 0) {
      if (this.fld(0) !== 0) this.ctx.err('SCHEMA_INVALID', this.at(0), 'reset requires id 0');
      return;
    }
    this.obj(0);
    this.transitionEnd(1);
  }

  private camera(): void {
    this.viewportRegion(0, 'camera region');
    if (!isCoord(this.fld(1)) || !isCoord(this.fld(2))) {
      this.ctx.err('SCHEMA_INVALID', this.p, `camera centre must be coordinates within +/-${COORD_LIMIT}`);
    }
    this.intIn(3, 1000, 8000, 'zoom');
    this.intIn(5, 0, 3, 'easing');
    if (this.intIn(4, 0, U32_MAX, 'duration')) this.transitionEnd(4);
  }

  /** Capability `camera2`: the camera keeps a root object centred. The object must exist and be a root. */
  private cameraFollow(): void {
    this.viewportRegion(0, 'camera region');
    const o = this.obj(1);
    if (o && o.parent !== 0) this.ctx.err('SEMANTIC_INVALID', this.at(1), 'the followed object must be a root object, not a group child');
    this.intIn(2, 1000, 8000, 'zoom');
    this.intIn(4, 0, 3, 'easing');
    if (this.intIn(3, 0, U32_MAX, 'duration')) this.transitionEnd(3);
  }

  private highlight(): void {
    this.obj(0);
    if (!isWireColor(this.fld(1))) this.ctx.err('SCHEMA_INVALID', this.at(1), 'invalid colour');
    const w = this.fld(2);
    if (!isInt(w) || w <= 0) this.ctx.err('SCHEMA_INVALID', this.at(2), 'width must be positive');
    if (this.intIn(3, 1, U32_MAX, 'duration')) this.transitionEnd(3);
  }

  private simStart(): void {
    this.intIn(1, 0, 2, 'policy');
    const sim = this.ctx.lesson.simulations.find((s) => s.id === this.fld(0));
    if (!sim) return this.ctx.err('REFERENCE_INVALID', this.at(0), 'unknown simulation');
    if (sim.templateId === SimTemplate.PROJECTILE || (isOscillation(sim.templateId) || isContactMotion(sim.templateId))) {
      const name = sim.templateId === SimTemplate.PROJECTILE ? 'Projectile' : 'Physics motion';
      const duration = sim.variables.find((v) => v.varId === ProjectileParameter.DURATION_MS)?.initialMilli;
      if (this.fld(1) !== 0) this.ctx.err('SEMANTIC_INVALID', this.p, `${name} requires playback-only policy 0`);
      if (duration === undefined || duration > (this.scene.durationTicks - this.e.tick) * 100) this.ctx.err('SEMANTIC_INVALID', this.p, `${name} duration must fit after SIM_START in the scene`);
      for (const binding of sim.bindings) {
        const target = this.objs.get(binding.objectId);
        if (target && (target.type !== T.CIRCLE || target.parent !== 0)) this.ctx.err('SEMANTIC_INVALID', this.p, `${name} target must be a root circle`);
      }
    }
    if (isCircuit(sim.templateId)) {
      if (this.fld(1) !== 0) this.ctx.err('SEMANTIC_INVALID', this.p, 'Circuit requires playback-only policy 0');
      for (const binding of sim.bindings) {
        const target = this.objs.get(binding.objectId);
        if (target && (target.type !== T.NUMERIC_LABEL || target.parent !== 0)) this.ctx.err('SEMANTIC_INVALID', this.p, 'Circuit target must be a root numeric label');
      }
    }
    if (isBeam(sim.templateId)) {
      if (this.fld(1) !== 0) this.ctx.err('SEMANTIC_INVALID', this.p, 'Beam requires playback-only policy 0');
      for (const binding of sim.bindings) {
        const target = this.objs.get(binding.objectId);
        if (target && (target.type !== T.NUMERIC_LABEL || target.parent !== 0)) this.ctx.err('SEMANTIC_INVALID', this.p, 'Beam target must be a root numeric label');
      }
    }
    for (const id of this.activeSims) {
      const other = this.ctx.lesson.simulations.find((s) => s.id === id);
      if (other && (isCircuit(other.templateId) || isCircuit(sim.templateId) || isBeam(other.templateId) || isBeam(sim.templateId) || other.templateId === SimTemplate.PROJECTILE || sim.templateId === SimTemplate.PROJECTILE || (isOscillation(other.templateId) || isContactMotion(other.templateId)) || (isOscillation(sim.templateId) || isContactMotion(sim.templateId)))) {
        if (!this.ctx.spend(other.bindings.length * sim.bindings.length, this.p)) break;
        if (other.bindings.some((a) => sim.bindings.some((b) => a.objectId === b.objectId))) this.ctx.err('SEMANTIC_INVALID', this.p, 'Physics target has overlapping active simulation bindings');
      }
    }
    // "Activated in exactly one scene" counts scenes, so a restart in the same scene is fine.
    if (!this.startedSims.has(sim.id)) {
      this.startedSims.add(sim.id);
      this.ctx.simActivations.set(sim.id, (this.ctx.simActivations.get(sim.id) ?? 0) + 1);
    }
    if (this.activeSims.has(sim.id)) this.ctx.err('SEMANTIC_INVALID', this.p, 'simulation already active');
    this.activeSims.add(sim.id);

    sim.bindings.forEach((b, i) => {
      const o = this.objs.get(b.objectId);
      if (!o) {
        this.ctx.err('REFERENCE_INVALID', `${this.p}/bindings/${i}`, `binding target ${b.objectId} not present at SIM_START`);
      } else if (!(BINDING_TARGET_TYPES[b.propertyId] ?? []).includes(o.type)) {
        this.ctx.err('SEMANTIC_INVALID', `${this.p}/bindings/${i}`, `property ${b.propertyId} cannot bind to object type ${o.type}`);
      }
    });
  }

  private simEnd(): void {
    const id = this.fld(0) as number;
    if (!this.activeSims.has(id)) this.ctx.err('REFERENCE_INVALID', this.at(0), 'simulation is not active in this scene');
    else this.activeSims.delete(id);
    this.bool(1);
  }

  private setVar(): void {
    const sim = this.ctx.lesson.simulations.find((s) => s.id === this.fld(0));
    if (!sim || !this.activeSims.has(sim.id)) return this.ctx.err('REFERENCE_INVALID', this.at(0), 'simulation is not active');
    if (isCircuit(sim.templateId)) return this.ctx.err('SEMANTIC_INVALID', this.at(0), 'Circuit variables are fixed; SET_VAR is not supported');
    if (isBeam(sim.templateId)) return this.ctx.err('SEMANTIC_INVALID', this.at(0), 'Beam variables are fixed; SET_VAR is not supported');
    const v = sim.variables.find((x) => x.varId === this.fld(1));
    if (!v) return this.ctx.err('REFERENCE_INVALID', this.at(1), 'unknown variable');
    const val = this.fld(2);
    const inRange = isInt(val) && val >= v.minMilli && val <= v.maxMilli;
    if (!inRange || !isInt(v.minMilli) || !isInt(v.stepMilli) || v.stepMilli <= 0 || !onGrid(val, v.minMilli, v.stepMilli)) {
      this.ctx.err('SEMANTIC_INVALID', this.at(2), 'value outside range or off the step grid');
    }
  }

  private questionShow(): void {
    if (!this.ctx.lesson.questions.some((q) => q.id === this.fld(0))) this.ctx.err('REFERENCE_INVALID', this.at(0), 'unknown question');
    this.intIn(1, 0, 1, 'policy');
  }

  private branch(): void {
    const [questionId, wrongScene, maxVisits] = this.e.fields;
    if (!this.main.has(this.scene.id)) this.ctx.err('SEMANTIC_INVALID', this.p, 'branch scenes cannot branch recursively');
    const prev = this.scene.events[this.ei - 1];
    const follows = prev !== undefined && prev.opcode === Op.QUESTION_SHOW && prev.tick === this.e.tick
      && prev.fields[0] === questionId && prev.fields[1] === 1;
    if (!follows) {
      this.ctx.err('SEMANTIC_INVALID', this.p, 'BRANCH must immediately follow a blocking QUESTION_SHOW for the same question at the same tick');
    }
    if (!isInt(maxVisits) || maxVisits < 1 || maxVisits > 3) this.ctx.err('SCHEMA_INVALID', this.at(2), 'maxVisits must be 1..3');

    const target = isInt(wrongScene) ? this.branchTargets.get(wrongScene) : undefined;
    if (!target) return this.ctx.err('REFERENCE_INVALID', this.at(1), 'branch scene not found');
    if (this.main.has(wrongScene as number)) this.ctx.err('SEMANTIC_INVALID', this.at(1), 'branch scene must not be in the main playlist');
    if (target.hasBranch) this.ctx.err('SEMANTIC_INVALID', this.at(1), 'branch scene contains a BRANCH');
    if (target.hasBlockingQuestion) this.ctx.err('SEMANTIC_INVALID', this.at(1), 'branch scene contains a blocking question');
  }

  private offerIds = new Set<number>();
  private lastOfferEnd = 0;

  /** Optional branch offer (ADR 0130): a window in a main scene, a one-level off-playlist target, never over a blocking interaction. */
  private offer(): void {
    const [offerId, target, , window, maxVisits] = this.e.fields;
    if (!this.main.has(this.scene.id)) this.ctx.err('SEMANTIC_INVALID', this.p, 'an optional offer can only be made from a main scene');
    if (!isInt(offerId) || offerId < 1 || offerId > U32_MAX) this.ctx.err('SCHEMA_INVALID', this.at(0), 'offer id must be >=1');
    else if (this.offerIds.has(offerId)) this.ctx.err('SEMANTIC_INVALID', this.at(0), 'duplicate offer id in scene');
    else this.offerIds.add(offerId);
    this.intIn(2, 1, 4, 'offer label');
    if (!isInt(maxVisits) || maxVisits < 1 || maxVisits > 3) this.ctx.err('SCHEMA_INVALID', this.at(4), 'maxVisits must be 1..3');
    if (!isInt(window) || window < 1) return this.ctx.err('SCHEMA_INVALID', this.at(3), 'offer window must be a positive number of ticks');
    const start = this.e.tick, end = start + window;
    if (end > this.scene.durationTicks) this.ctx.err('SEMANTIC_INVALID', this.at(3), 'offer window must end within its scene');
    if (start < this.lastOfferEnd) this.ctx.err('SEMANTIC_INVALID', this.p, 'offer windows must not overlap');
    this.lastOfferEnd = Math.max(this.lastOfferEnd, end);
    for (const o of this.scene.events) {
      const blocking = (o.opcode === Op.QUESTION_SHOW && o.fields[1] === 1) || (o.opcode === Op.INTERACT && isInt(o.fields[5]) && (o.fields[5] & InteractionFlag.BLOCKING) === 1);
      if (blocking && o.tick >= start && o.tick < end) this.ctx.err('SEMANTIC_INVALID', this.p, 'an offer window must not contain a blocking question or interaction');
    }
    const info = isInt(target) ? this.branchTargets.get(target) : undefined;
    if (!info) return this.ctx.err('REFERENCE_INVALID', this.at(1), 'offer scene not found');
    if (this.main.has(target as number)) this.ctx.err('SEMANTIC_INVALID', this.at(1), 'offer scene must not be in the main playlist');
    if (info.hasBranch) this.ctx.err('SEMANTIC_INVALID', this.at(1), 'offer scene contains a BRANCH or OFFER');
    if (info.hasBlockingQuestion) this.ctx.err('SEMANTIC_INVALID', this.at(1), 'offer scene contains a blocking question');
  }

  /** Object-First Interaction (ADR 0025): bounded, declarative, no code. */
  private interact(): void {
    if (this.interactionIds.size >= LIMITS.maxInteractionsPerScene) {
      return this.ctx.err('LIMIT_EXCEEDED', this.p, `more than ${LIMITS.maxInteractionsPerScene} interactions in a scene`);
    }
    const id = this.fld(0);
    if (!isInt(id) || id < 1 || id > U32_MAX) this.ctx.err('SCHEMA_INVALID', this.at(0), 'interaction id must be >=1');
    else if (this.interactionIds.has(id)) this.ctx.err('SEMANTIC_INVALID', this.at(0), 'duplicate interaction id in scene');
    else this.interactionIds.add(id);
    // A spatial object is selectable and nothing else; the 2D board rules below do not apply to it.
    if (this.spatialChecker?.has(this.fld(2))) return this.spatialChecker.interact(this.e.fields, this.p);
    const modeOk = this.intIn(1, 1, 8, 'mode');
    const mode = this.fld(1);
    const subject = this.obj(2);
    const target = this.fld(3);
    if (mode === 3 || mode === 5) {
      const what = mode === 3 ? 'DRAG_DROP' : 'CHORD_DRAG';
      if (!isInt(target) || target === 0 || !this.objs.has(target)) this.ctx.err('REFERENCE_INVALID', this.at(3), `${what} needs an existing target object`);
      else if (target === this.fld(2)) this.ctx.err('SEMANTIC_INVALID', this.at(3), 'target must differ from the dragged object');
      else if (mode === 5 && this.objs.get(target)?.type !== T.CIRCLE) this.ctx.err('SEMANTIC_INVALID', this.at(3), 'CHORD_DRAG target must be a circle');
    } else if (mode === InteractionMode.PICK_FACE) {
      // PICK_FACE reuses `targetId` as a one-based index into SOLID_FACE_IDS for the subject's
      // shape, the way ROTATE_SOLID already reuses `snapRadius` as degrees of turning. Only
      // convex polyhedra are pickable; a curved surface has no semantic face to name.
      const shape = isArr(subject?.geom) ? subject.geom[4] : undefined;
      if (subject && subject.type !== T.PRIMITIVE_3D) this.ctx.err('SEMANTIC_INVALID', this.at(2), 'PICK_FACE needs a primitive3d object');
      else if (subject && shape !== 8 && !(isInt(shape) && isPickableSolid(shape))) {
        this.ctx.err('SEMANTIC_INVALID', this.at(2), 'PICK_FACE supports the cube, cuboid and square pyramid only; curved solids are not pickable');
      } else if (subject) {
        const params = isArr(subject.geom) && isArr(subject.geom[5]) ? subject.geom[5] : [];
        const parts = isArr(params[0]) ? params[0] : [];
        const faces = shape === 8 ? parts.map((_, i) => `part-${i + 1}`) : SOLID_FACE_IDS[shape as number]!;
        if (!isInt(target) || target < 1 || target > faces.length) {
          this.ctx.err('SCHEMA_INVALID', this.at(3), `PICK_FACE face index must be 1..${faces.length} (${faces.join(', ')})`);
        }
      }
    } else if (mode === InteractionMode.DRAG_PARAM) {
      // B02: targetId names the simulation and snapRadius the variable inside it. The variable's
      // own min/max/step bound the drag, so no range travels on the wire.
      const sim = this.ctx.lesson.simulations.find((s) => s.id === target);
      if (!sim) this.ctx.err('REFERENCE_INVALID', this.at(3), 'DRAG_PARAM needs an existing simulation id');
      else if (!sim.variables.some((v) => v.varId === this.fld(6))) {
        this.ctx.err('REFERENCE_INVALID', this.at(6), 'DRAG_PARAM needs a variable of that simulation');
      }
      const bounds = this.fld(7);
      if (!isArr(bounds) || bounds.length !== 4 || !bounds.every(isInt)
        || (bounds[2] as number) <= (bounds[0] as number) || (bounds[3] as number) <= (bounds[1] as number)) {
        this.ctx.err('SCHEMA_INVALID', this.at(7), 'DRAG_PARAM needs a non-degenerate drag extent [minX,minY,maxX,maxY]');
      }
    } else if (modeOk && target !== 0) this.ctx.err('SEMANTIC_INVALID', this.at(3), 'only DRAG_DROP, CHORD_DRAG, PICK_FACE and DRAG_PARAM take a target');
    if (subject && mode === 5 && subject.type !== T.LINE) this.ctx.err('SEMANTIC_INVALID', this.at(2), 'CHORD_DRAG moves a line object');
    if (subject && mode === 6 && subject.type !== T.PRIMITIVE_3D) this.ctx.err('SEMANTIC_INVALID', this.at(2), 'ROTATE_SOLID needs a primitive3d object');
    this.ctx.strRef(this.fld(4), this.at(4));
    const flags = this.fld(5);
    if (!isInt(flags) || flags < 0 || flags > 31 || ((flags >> 1) & 3) === 3) this.ctx.err('SCHEMA_INVALID', this.at(5), 'invalid interaction flags');
    else if (((flags >> 1) & 3) !== 0 && mode !== 2 && mode !== InteractionMode.DRAG_PARAM) this.ctx.err('SEMANTIC_INVALID', this.at(5), 'axis applies only to DRAG_MOVE and DRAG_PARAM');
    else if ((flags & InteractionFlag.FREE_ANGLE) !== 0 && mode !== 5 && mode !== InteractionMode.DRAG_PARAM) this.ctx.err('SEMANTIC_INVALID', this.at(5), 'the free-angle flag applies only to CHORD_DRAG and DRAG_PARAM');
    const snap = this.fld(6);
    if (!isInt(snap) || snap < 0 || snap > COORD_LIMIT) this.ctx.err('SCHEMA_INVALID', this.at(6), 'snap radius must be 0..32768');
    else if (snap > 0 && mode !== 3 && mode !== 5 && mode !== 6 && mode !== InteractionMode.DRAG_PARAM) this.ctx.err('SEMANTIC_INVALID', this.at(6), 'snap applies only to DRAG_DROP, CHORD_DRAG, ROTATE_SOLID and DRAG_PARAM');
    else if (mode === 5 && snap === 0) this.ctx.err('SEMANTIC_INVALID', this.at(6), 'CHORD_DRAG needs a snap tolerance above 0 (the longest-chord tolerance)');
    else if (mode === 6 && snap > 3600) this.ctx.err('SEMANTIC_INVALID', this.at(6), 'ROTATE_SOLID snap is degrees of required turning, at most 3600');
    const bounds = this.fld(7);
    if (!isArr(bounds) || (bounds.length !== 0 && bounds.length !== 4)) this.ctx.err('SCHEMA_INVALID', this.at(7), 'bounds must be [] or [minX,minY,maxX,maxY]');
    else if (bounds.length === 4) {
      const [x0, y0, x1, y1] = bounds;
      if (![x0, y0, x1, y1].every(isCoord) || (x0 as number) > (x1 as number) || (y0 as number) > (y1 as number)) {
        this.ctx.err('SEMANTIC_INVALID', this.at(7), 'bounds must be finite coordinates with min <= max');
      } else if (mode !== 2 && mode !== InteractionMode.DRAG_PARAM) {
        this.ctx.err('SEMANTIC_INVALID', this.at(7), 'bounds apply only to DRAG_MOVE and DRAG_PARAM');
      }
    }
    this.ctx.strRef(this.fld(8), this.at(8));
    this.ctx.strRef(this.fld(9), this.at(9));
  }

  private narrate(): void {
    const cue = isInt(this.fld(0)) ? this.cuesById.get(this.fld(0) as number) : undefined;
    if (!cue) return this.ctx.err('REFERENCE_INVALID', this.at(0), 'cue not found for this scene');
    if (cue.startTick !== this.e.tick) this.ctx.err('SEMANTIC_INVALID', this.p, 'NARRATE tick must equal cue startTick');
    if (this.narrated.has(cue.cueId)) this.ctx.err('SEMANTIC_INVALID', this.p, 'duplicate NARRATE for cue');
    this.narrated.add(cue.cueId);
    this.activeCue = cue; // cues cannot overlap, so any earlier cue has already ended
  }

  /** Stops the active cue. A second STOP, or a STOP after the cue's window, has nothing to stop. */
  private stopNarration(): void {
    const cue = this.activeCue;
    if (!cue || this.e.tick >= cue.startTick + cue.durationTicks) {
      this.ctx.err('SEMANTIC_INVALID', this.p, 'STOP_NARRATION with no active cue');
      return;
    }
    this.activeCue = null;
  }

  private setText(): void {
    const o = this.obj(0);
    this.ctx.strRef(this.fld(1), this.at(1));
    if (o && !TEXT_TYPES.includes(o.type)) this.ctx.err('SEMANTIC_INVALID', this.p, 'SET_TEXT needs a text object');
  }
}
