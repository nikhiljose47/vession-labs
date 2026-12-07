import type { CborValue } from '../cbor.js';
import type { IrEvent, IrScene } from '../ir.js';
import { AssetKind, InteractionMode } from '../objects.js';
import {
  SPATIAL_LIMITS as L, SPATIAL_PARTICLE_LIMITS as PL, SPATIAL_TRACK_PARAMS, SpatialEnvironment, SpatialParticle, SpatialGenerator, SpatialMaterial, SpatialProjection, SpatialTrackOp, SpatialCrankRole, SpatialClipMode, spatialGenerator,
} from '../spatial.js';
import { type Ctx, isArr, isInt } from './context.js';

const U32_MAX = 0xffffffff;
/** Axis direction components are milli-units: |c| <= 1000, never all zero. */
const AXIS_LIMIT = 1000;

const ints = (v: CborValue | undefined, n: number): v is number[] => isArr(v) && v.length === n && v.every(isInt);
const within = (v: number, limit: number): boolean => Math.abs(v) <= limit;
const hasDirection = (a: readonly number[]): boolean => a.some((c) => c !== 0) && a.every((c) => within(c, AXIS_LIMIT));

/** Where a placed object stands relative to the scene, for the parent chain and the world-extent bound. */
interface Placed { depth: number; scaleCum: number; originReach: number; generator: number; version: number; params: readonly number[] }

/**
 * Validates the Pure 3D records of ONE scene (capability `spatial3d`). It owns its own object table, kept
 * apart from the 2D board so no 2D rule can be affected by a spatial object, and it bounds everything a
 * decoder would later allocate (objects, instances, triangles, hierarchy depth, world extent) from the
 * integer parameters alone, before any geometry exists.
 */
export class SpatialSceneChecker {
  private readonly placed = new Map<number, Placed>();
  private cameraSeen = false;
  private cameraTrackSeen = false;
  private projection: number = SpatialProjection.PERSPECTIVE;
  /** The tick the running camera move, focus or orbit ends: they share the one camera. */
  private cameraBusyUntil = 0;
  private orbitSeen = false;
  private tracks = 0;
  private labels = 0;
  private instances = 0;
  private triangles = 0;
  private gpuTriangles = 0;
  private skinned = 0;
  private skinJoints = 0;
  private readonly spinning = new Set<number>();
  private readonly finished = new Set<number>();
  /** `${target}:${channel}` -> the tick the running interval ends. */
  private readonly channelEnd = new Map<string, number>();
  /** `${target}` -> ticks at which a SHOW or HIDE already happened. */
  private readonly instants = new Map<number, Set<number>>();

  constructor(
    private readonly ctx: Ctx,
    private readonly scene: IrScene,
    /** True when a 2D board object already holds this id in the scene. */
    private readonly boardHas: (id: number) => boolean,
  ) {}

  has(id: unknown): boolean { return isInt(id) && this.placed.has(id); }

  private err(code: 'SCHEMA_INVALID' | 'SEMANTIC_INVALID' | 'REFERENCE_INVALID' | 'LIMIT_EXCEEDED', path: string, message: string): void {
    this.ctx.err(code, path, message);
  }

  /** `SPATIAL_CAMERA [projection, eye, target, lens]`: one per scene, declared at tick 0. */
  camera(e: IrEvent, p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const [projection, eye, target, lens] = e.fields;
    if (this.cameraSeen) this.err('SEMANTIC_INVALID', p, 'a scene has at most one SPATIAL_CAMERA');
    this.cameraSeen = true;
    if (e.tick !== 0) this.err('SEMANTIC_INVALID', `${p}/tick`, 'the camera is declared at tick 0; moving it is an ORBIT track');
    if (this.cameraTrackSeen) this.err('SEMANTIC_INVALID', p, 'the camera must be declared before its tracks');
    if (projection === SpatialProjection.ORTHOGRAPHIC) this.projection = projection;

    if (projection !== SpatialProjection.PERSPECTIVE && projection !== SpatialProjection.ORTHOGRAPHIC) {
      this.err('SCHEMA_INVALID', at(0), 'projection must be 0 (perspective) or 1 (orthographic)');
    }
    const eyeOk = ints(eye, 3) && eye.every((c) => within(c, L.coord));
    const targetOk = ints(target, 3) && target.every((c) => within(c, L.coord));
    if (!eyeOk) this.err('SCHEMA_INVALID', at(1), 'eye must be three integers within 100 m (micrometres)');
    if (!targetOk) this.err('SCHEMA_INVALID', at(2), 'target must be three integers within 100 m (micrometres)');
    if (eyeOk && targetOk && (eye as number[]).every((c, i) => c === (target as number[])[i])) {
      this.err('SEMANTIC_INVALID', at(1), 'eye and target must differ');
    }
    if (projection === SpatialProjection.ORTHOGRAPHIC) {
      if (!isInt(lens) || lens < L.spanMin || lens > L.spanMax) this.err('SCHEMA_INVALID', at(3), 'an orthographic span must be 0.1..100 m (micrometres)');
    } else if (!isInt(lens) || lens < L.fovMin || lens > L.fovMax) {
      this.err('SCHEMA_INVALID', at(3), 'a perspective field of view must be 15..90 degrees (tenths)');
    }
  }

  /** `SPATIAL_OBJECT [id, generator, version, params, parentId, transform]`. */
  object(e: IrEvent, p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const [id, generator, version, params, parentId, transform] = e.fields;

    if (this.placed.size >= L.maxObjectsPerScene) return this.err('LIMIT_EXCEEDED', p, `more than ${L.maxObjectsPerScene} spatial objects in a scene`);
    if (++this.ctx.totalSpatialObjects > L.maxObjectsTotal) return this.err('LIMIT_EXCEEDED', p, `more than ${L.maxObjectsTotal} spatial objects in the lesson`);

    let idOk = false;
    if (!isInt(id) || id < 1 || id > U32_MAX) this.err('SCHEMA_INVALID', at(0), 'object id must be >=1');
    else if (this.placed.has(id) || this.boardHas(id)) this.err('SEMANTIC_INVALID', at(0), `object id ${id} already used in this scene`);
    else idOk = true;

    const spec = spatialGenerator(generator, version);
    if (!spec) this.err('REFERENCE_INVALID', at(1), `unknown generator ${String(generator)} version ${String(version)}`);

    let paramsOk = false;
    if (!isArr(params) || !params.every(isInt)) this.err('SCHEMA_INVALID', at(3), 'params must be an array of integers');
    else if (spec) {
      const problem = spec.check(params as number[]);
      if (problem) this.err('SEMANTIC_INVALID', at(3), `${spec.name}: ${problem}`);
      else paramsOk = true;
      if (!problem && spec.id === SpatialGenerator.MODEL) {
        const asset = this.ctx.asset((params as number[])[0]);
        const wanted = version === 4 ? AssetKind.DEFORM : AssetKind.MODEL;
        if (!asset || (asset.kind !== wanted && !(version === 4 && (asset.kind === AssetKind.CLOTH || asset.kind === AssetKind.PARTICLES || asset.kind === AssetKind.COUPLING || asset.kind === AssetKind.PHYSICS)))) { this.err('REFERENCE_INVALID', at(3), version === 4 ? 'MODEL version 4 needs a deformation cache asset (kind 4) a cloth spec asset (kind 5) or a particle, coupling or physics declaration (kinds 7 to 9) from the lesson asset table' : 'MODEL needs a model asset (kind 3) from the lesson asset table'); paramsOk = false; }
      }
    }

    // The parent must already exist (no forward references, so no cycles are possible).
    let parent: Placed | undefined;
    if (!isInt(parentId) || parentId < 0) this.err('SCHEMA_INVALID', at(4), 'parentId must be 0 or an earlier spatial object');
    else if (parentId !== 0) {
      parent = this.placed.get(parentId);
      if (!parent) this.err('REFERENCE_INVALID', at(4), `parent ${parentId} is not an earlier spatial object`);
      else if (parent.depth + 1 > L.maxHierarchyDepth) this.err('LIMIT_EXCEEDED', at(4), `hierarchy deeper than ${L.maxHierarchyDepth}`);
    }

    let tOk = false;
    let pos: number[] = [0, 0, 0];
    let scaleMax: number = L.scaleMin;
    if (!ints(transform, 9)) this.err('SCHEMA_INVALID', at(5), 'transform must be nine integers: position (3), rotation (3), scale (3)');
    else {
      pos = transform.slice(0, 3);
      const rot = transform.slice(3, 6), scale = transform.slice(6, 9);
      if (!pos.every((c) => within(c, L.coord))) this.err('SCHEMA_INVALID', at(5), 'position must be within 100 m');
      else if (!rot.every((c) => within(c, L.rotationTenths))) this.err('SCHEMA_INVALID', at(5), 'rotation must be within 3600 degrees');
      else if (!scale.every((c) => c >= L.scaleMin && c <= L.scaleMax)) this.err('SCHEMA_INVALID', at(5), 'scale must be 0.01..10 on every axis');
      else { tOk = true; scaleMax = Math.max(...scale); }
    }

    if (!idOk || !spec || !paramsOk || !tOk || (parentId !== 0 && !parent)) return;
    if (spec.id === SpatialGenerator.INSTANCE) {
      if (parent?.generator !== SpatialGenerator.RADIAL || (params as number[])[0]! >= parent.params[1]!) {
        return this.err('REFERENCE_INVALID', at(3), 'INSTANCE needs a RADIAL parent and an index below its count');
      }
      if ((transform as number[]).some((v, i) => v !== (i < 6 ? 0 : 1000))) return this.err('SEMANTIC_INVALID', at(5), 'an instance takes its pose from the ring; use the identity transform');
    }

    // Budget the work before anything is allocated, counting every instance.
    const cost = spec.cost(params as number[]);
    this.instances += cost.instances;
    this.triangles += cost.triangles;
    if (spec.id === SpatialGenerator.MODEL && spec.version === 3) {
      this.skinned++;
      this.skinJoints += (params as number[])[3] ?? 0;
      if (this.skinned > L.maxSkinnedObjectsPerScene) this.err('LIMIT_EXCEEDED', p, `more than ${L.maxSkinnedObjectsPerScene} skinned models in a scene`);
      if (this.skinJoints > L.maxSkinJointsPerScene) this.err('LIMIT_EXCEEDED', p, `skinned models in one scene hold more than ${L.maxSkinJointsPerScene} joints in all`);
    }
    this.gpuTriangles += cost.gpuTriangles ?? 0;
    if (this.gpuTriangles > L.maxGpuModelTriangles) this.err('LIMIT_EXCEEDED', p, `scene declares more than ${L.maxGpuModelTriangles} model triangles`);
    if (this.instances > L.maxInstancesPerScene) this.err('LIMIT_EXCEEDED', p, `scene needs more than ${L.maxInstancesPerScene} mesh instances`);
    if (this.triangles > L.maxTrianglesPerScene) this.err('LIMIT_EXCEEDED', p, `scene needs more than ${L.maxTrianglesPerScene} triangles`);

    // World envelope: a parent's scale multiplies its children's positions, so bound the reach conservatively.
    const scaleCum = (parent?.scaleCum ?? 1) * (scaleMax / 1000);
    const originReach = (parent?.originReach ?? 0) + (parent?.scaleCum ?? 1) * Math.hypot(pos[0]!, pos[1]!, pos[2]!);
    if (originReach + scaleCum * spec.radius(params as number[]) > L.worldExtent) {
      this.err('LIMIT_EXCEEDED', at(5), 'after parent transforms the object reaches beyond 1 km from the origin');
    }
    this.placed.set(id as number, { depth: (parent?.depth ?? 0) + 1, scaleCum, originReach, generator: spec.id, version: spec.version, params: params as number[] });
  }

  /** `SPATIAL_TRACK [targetId, op, durationTicks, params]`, starting at the event's tick. */
  track(e: IrEvent, p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const [targetId, op, duration, params] = e.fields;

    if (++this.tracks > L.maxTracksPerScene) return this.err('LIMIT_EXCEEDED', p, `more than ${L.maxTracksPerScene} spatial tracks in a scene`);
    const known = isInt(op) && op >= SpatialTrackOp.SPIN && op <= SpatialTrackOp.CLIP;
    if (!known) return this.err('SCHEMA_INVALID', at(1), 'track op must be 1 (spin), 2 (move), 3 (orbit), 4 (show), 5 (hide), 6 (camera move), 7 (camera focus), 8 (label place), 9 (cut), 10 (rotate), 11 (crank) or 12 (clip)');
    const wanted = SPATIAL_TRACK_PARAMS[op]!;
    const anchorMode = op === SpatialTrackOp.LABEL_PLACE && isArr(params) && params.length === wanted + 1;
    if (!isArr(params) || (params.length !== wanted && !anchorMode) || !params.every(isInt)) {
      return this.err('SCHEMA_INVALID', at(3), `this track op needs ${wanted} integer parameter(s)`);
    }

    const isCamera = targetId === 0;
    if (op === SpatialTrackOp.ORBIT || op === SpatialTrackOp.CAMERA_MOVE) {
      if (!isCamera) this.err('SEMANTIC_INVALID', at(0), 'ORBIT and CAMERA_MOVE move the camera, so their target must be 0');
    } else if (isCamera || !this.has(targetId)) {
      this.err('REFERENCE_INVALID', at(0), isCamera ? 'only ORBIT may target the camera' : `unknown spatial object ${String(targetId)}`);
    }

    const instant = op === SpatialTrackOp.SHOW || op === SpatialTrackOp.HIDE || op === SpatialTrackOp.LABEL_PLACE;
    if (!isInt(duration) || duration < 0) return this.err('SCHEMA_INVALID', at(2), 'duration must be a non-negative integer');
    if (instant && duration !== 0) this.err('SEMANTIC_INVALID', at(2), 'SHOW, HIDE and LABEL_PLACE are instants; duration must be 0');
    if (!instant && duration < 1) this.err('SEMANTIC_INVALID', at(2), 'duration must be at least 1 tick');
    if (e.tick + duration > this.scene.durationTicks) this.err('SEMANTIC_INVALID', at(2), 'the track extends beyond the end of the scene');

    const nums = params as number[];
    if (op === SpatialTrackOp.SPIN || op === SpatialTrackOp.ORBIT) {
      if (!hasDirection(nums.slice(0, 3))) this.err('SCHEMA_INVALID', at(3), 'the axis must be non-zero with components within +/-1000');
      const amount = nums[3]!;
      const limit = op === SpatialTrackOp.SPIN ? L.rpm : L.orbitTenths;
      if (!within(amount, limit)) this.err('SCHEMA_INVALID', at(3), op === SpatialTrackOp.SPIN ? 'spin rate must be within 3000 RPM' : 'an orbit must be within 3600 degrees');
    } else if (op === SpatialTrackOp.MOVE && !nums.every((c) => within(c, L.coord))) {
      this.err('SCHEMA_INVALID', at(3), 'a move target must be within 100 m');
    } else if (op === SpatialTrackOp.CAMERA_MOVE) {
      // [eye x y z, target x y z, lens]
      if (!nums.slice(0, 6).every((c) => within(c, L.coord))) this.err('SCHEMA_INVALID', at(3), 'camera eye and target must be within 100 m');
      else if (nums.slice(0, 3).every((c, i) => c === nums[i + 3])) this.err('SEMANTIC_INVALID', at(3), 'eye and target must differ');
      this.lens(nums[6]!, at(3));
    } else if (op === SpatialTrackOp.CAMERA_FOCUS) {
      // [offset x y z in the object's frame, view direction x y z, distance, lens, follow]
      if (!nums.slice(0, 3).every((c) => within(c, L.coord))) this.err('SCHEMA_INVALID', at(3), 'a focus offset must be within 100 m');
      if (!hasDirection(nums.slice(3, 6))) this.err('SCHEMA_INVALID', at(3), 'the view direction must be non-zero with components within +/-1000');
      if (nums[6]! < 1000 || nums[6]! > L.coord) this.err('SCHEMA_INVALID', at(3), 'a focus distance must be 1 mm..100 m (micrometres)');
      this.lens(nums[7]!, at(3));
      if (nums[8] !== 0 && nums[8] !== 1) this.err('SCHEMA_INVALID', at(3), 'follow must be 0 or 1');
    }
    // Absolute rotation [x, y, z] tenths; large values let a rolling wheel turn many times.
    if (op === SpatialTrackOp.ROTATE && !nums.every((c) => within(c, 3_600_000))) this.err('SCHEMA_INVALID', at(3), 'a rotation must be within 360000 degrees');
    if (op === SpatialTrackOp.CRANK) {
      // [axis x y z, role, crank radius, rod length, crank angle at start, crank angle at end] (ADR 0069).
      if (!hasDirection(nums.slice(0, 3))) this.err('SCHEMA_INVALID', at(3), 'the crank axis must be non-zero with components within +/-1000');
      if (nums[3] !== SpatialCrankRole.SLIDER && nums[3] !== SpatialCrankRole.ROD) this.err('SCHEMA_INVALID', at(3), 'crank role must be 0 (slider) or 1 (rod)');
      const r = nums[4]!, rod = nums[5]!;
      if (r < 1 || r > L.size || rod < 1 || rod > L.size) this.err('SCHEMA_INVALID', at(3), 'crank radius and rod length must be 1..50 m (micrometres)');
      // At L <= r the rod cannot reach the axis at quarter turn: the in-line mechanism locks or has no position.
      else if (rod <= r) this.err('SEMANTIC_INVALID', at(3), 'the rod must be longer than the crank radius');
      if (!nums.slice(6, 8).every((c) => within(c, 3_600_000))) this.err('SCHEMA_INVALID', at(3), 'crank angles must be within 360000 degrees');
    }
    if (op === SpatialTrackOp.CLIP) {
      // [clip index, speed in milli-x, mode (0 hold, 1 loop), start offset in ms] (ADR 0081).
      const placed = isInt(targetId) ? this.placed.get(targetId) : undefined;
      if (placed && !(placed.generator === SpatialGenerator.MODEL && placed.version === 3)) this.err('SEMANTIC_INVALID', at(0), 'a clip needs a skinned model (MODEL version 3)');
      if (nums[0]! < 0 || nums[0]! >= L.maxClipsPerModel) this.err('SCHEMA_INVALID', at(3), `clip index must be 0..${L.maxClipsPerModel - 1}`);
      if (nums[1]! < 0 || nums[1]! > L.maxClipSpeedMilli) this.err('SCHEMA_INVALID', at(3), `clip speed must be 0..${L.maxClipSpeedMilli} milli-x`);
      if (nums[2] !== SpatialClipMode.HOLD && nums[2] !== SpatialClipMode.LOOP) this.err('SCHEMA_INVALID', at(3), 'clip mode must be 0 (hold) or 1 (loop)');
      if (nums[3]! < 0 || nums[3]! > L.maxClipOffsetMs) this.err('SCHEMA_INVALID', at(3), `clip offset must be 0..${L.maxClipOffsetMs} ms`);
    }
    if (op === SpatialTrackOp.LABEL_PLACE) {
      // [board x permille, board y permille, anchor x y z in the object's frame]
      if (nums.slice(0, 2).some((c) => c < 0 || c > 1000)) this.err('SCHEMA_INVALID', at(3), 'a label position is 0..1000 permille of the board');
      if (!nums.slice(2, 5).every((c) => within(c, L.coord))) this.err('SCHEMA_INVALID', at(3), 'a label anchor must be within 100 m');
      // mode: 0 object, 1 world, 2 object without its own spin; +4 lets the layout move a pin that collides.
      if (anchorMode && ![0, 1, 2, 4, 5, 6].includes(nums[5]!)) this.err('SCHEMA_INVALID', at(3), 'anchor mode must be 0, 1, 2 (+4 to allow adjustment)');
    }
    if (op === SpatialTrackOp.CUT) {
      // [normal x y z, offset at start, offset at end]: points with normal . p > offset are removed.
      if (!hasDirection(nums.slice(0, 3))) this.err('SCHEMA_INVALID', at(3), 'the cut normal must be non-zero with components within +/-1000');
      if (!nums.slice(3, 5).every((c) => within(c, L.coord))) this.err('SCHEMA_INVALID', at(3), 'cut offsets must be within 100 m');
      const kind = isInt(targetId) ? this.placed.get(targetId)?.generator : undefined;
      if (kind === SpatialGenerator.GROUP || kind === SpatialGenerator.INSTANCE) this.err('SEMANTIC_INVALID', at(0), 'a group or instance has no surface of its own to cut');
    }
    if (op === SpatialTrackOp.ORBIT || op === SpatialTrackOp.CAMERA_MOVE || op === SpatialTrackOp.CAMERA_FOCUS) {
      this.cameraTrackSeen = true;
      if (e.tick < this.cameraBusyUntil) this.err('SEMANTIC_INVALID', p, 'camera tracks may not overlap');
      this.cameraBusyUntil = e.tick + duration;
    }

    // Conflicts: one channel per (target, kind) may not overlap itself, and nothing is resolved by record order.
    const target = isCamera || op === SpatialTrackOp.CAMERA_FOCUS ? 0 : (targetId as number);
    if (op === SpatialTrackOp.SPIN) {
      if (this.spinning.has(target)) this.err('SEMANTIC_INVALID', p, 'one spin per object');
      this.spinning.add(target);
    }
    if (op === SpatialTrackOp.ORBIT) {
      if (this.orbitSeen) this.err('SEMANTIC_INVALID', p, 'one orbit per scene');
      this.orbitSeen = true;
    }
    if (op === SpatialTrackOp.SHOW || op === SpatialTrackOp.HIDE) {
      const ticks = this.instants.get(target) ?? new Set<number>();
      if (ticks.has(e.tick)) this.err('SEMANTIC_INVALID', p, 'two SHOW/HIDE events for the same object at the same tick');
      ticks.add(e.tick);
      this.instants.set(target, ticks);
    } else if (!instant) {
      const key = `${target}:${op}`;
      const end = this.channelEnd.get(key);
      if (end !== undefined && e.tick < end) this.err('SEMANTIC_INVALID', p, 'overlapping tracks on the same object and channel');
      this.channelEnd.set(key, e.tick + duration);
    }
  }

  /** A camera track's lens is read with the scene camera's projection, which no track changes. */
  private lens(value: number, path: string): void {
    const ortho = this.projection === SpatialProjection.ORTHOGRAPHIC;
    if (value < (ortho ? L.spanMin : L.fovMin) || value > (ortho ? L.spanMax : L.fovMax)) {
      this.err('SCHEMA_INVALID', path, ortho ? 'an orthographic span must be 0.1..100 m (micrometres)' : 'a perspective field of view must be 15..90 degrees (tenths)');
    }
  }

  /** `SPATIAL_LABEL [targetId, textStringId, durationTicks]`: plain text shown beside an object. */
  label(e: IrEvent, p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const [targetId, textId, duration] = e.fields;
    if (++this.labels > L.maxLabelsPerScene) return this.err('LIMIT_EXCEEDED', p, `more than ${L.maxLabelsPerScene} labels in a scene`);
    if (!this.has(targetId)) this.err('REFERENCE_INVALID', at(0), `unknown spatial object ${String(targetId)}`);
    this.ctx.strRef(textId, at(1));
    const text = isInt(textId) ? this.ctx.lesson.strings[textId] : undefined;
    if (text !== undefined && (text.length === 0 || text.length > L.maxLabelChars)) this.err('SEMANTIC_INVALID', at(1), `a label is 1..${L.maxLabelChars} characters`);
    if (!isInt(duration) || duration < 1) this.err('SCHEMA_INVALID', at(2), 'duration must be at least 1 tick');
    else if (e.tick + duration > this.scene.durationTicks) this.err('SEMANTIC_INVALID', at(2), 'the label extends beyond the end of the scene');
  }

  /** `SPATIAL_MATERIAL [targetId, preset, rgb, [roughness, metalness, opacity]]`: colour and finish, once per object. */
  material(e: IrEvent, p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const [targetId, preset, rgb, finish] = e.fields;
    if (!isInt(targetId) || !this.placed.has(targetId)) this.err('REFERENCE_INVALID', at(0), `unknown spatial object ${String(targetId)}`);
    else if (this.placed.get(targetId)!.generator === SpatialGenerator.GROUP) this.err('SEMANTIC_INVALID', at(0), 'a group has no surface to colour; give a material to its parts');
    else if (this.finished.has(targetId)) this.err('SEMANTIC_INVALID', at(0), 'an object has one material');
    else this.finished.add(targetId);
    if (e.tick !== 0) this.err('SEMANTIC_INVALID', `${p}/tick`, 'a material is declared at tick 0 with its object');
    if (!isInt(preset) || preset < SpatialMaterial.MATTE || preset > SpatialMaterial.EMISSIVE) this.err('SCHEMA_INVALID', at(1), 'preset must be 1..6');
    if (!isInt(rgb) || rgb < 0 || rgb > 0xffffff) this.err('SCHEMA_INVALID', at(2), 'rgb must be an integer 0..16777215 (0xRRGGBB)');
    if (!ints(finish, 3) || finish.some((c) => c < 0 || c > 1000) || finish[2]! < 50) this.err('SCHEMA_INVALID', at(3), 'finish is [roughness, metalness, opacity] in permille: 0..1000, opacity at least 50');
  }

  private environmentSeen = false;
  private readonly emitters = new Set<number>();
  private particles = 0;

  /** `SPATIAL_ENVIRONMENT [preset, imageAssetIndex or 0, [exposurePermille, rotationTenths]]`: one per scene, tick 0. */
  environment(e: IrEvent, p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const [preset, asset, params] = e.fields;
    if (this.environmentSeen) this.err('SEMANTIC_INVALID', p, 'a scene has at most one environment');
    this.environmentSeen = true;
    if (e.tick !== 0) this.err('SEMANTIC_INVALID', `${p}/tick`, 'the environment is declared at tick 0');
    if (!isInt(preset) || preset < SpatialEnvironment.STUDIO || preset > SpatialEnvironment.INDOOR) this.err('SCHEMA_INVALID', at(0), 'preset must be 1..5');
    if (!isInt(asset) || (asset !== 0 && this.ctx.asset(asset)?.kind !== AssetKind.IMAGE)) this.err('REFERENCE_INVALID', at(1), 'the sky must be 0 or an image asset');
    if (!ints(params, 2) || params[0]! < 100 || params[0]! > 4000 || !within(params[1]!, 3600)) this.err('SCHEMA_INVALID', at(2), 'params are [exposure 100..4000 permille, rotation +/-3600 tenths]');
  }

  /** `SPATIAL_EMIT`: a seeded emitter riding a spatial object (0 = the world). Bounded count, rate and life. */
  emit(e: IrEvent, p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const [id, kind, target, duration, seed, motion, offset, velocity, appearance] = e.fields;
    if (!isInt(id) || id < 1) this.err('SCHEMA_INVALID', at(0), 'emitter id must be >=1');
    else this.emitters.add(id);
    if (this.emitters.size > PL.emittersPerScene) this.err('LIMIT_EXCEEDED', p, `more than ${PL.emittersPerScene} emitters in a scene`);
    if (!isInt(kind) || kind < SpatialParticle.SMOKE || kind > SpatialParticle.FLUID) this.err('SCHEMA_INVALID', at(1), 'kind must be 1..6');
    if (target !== 0 && !this.has(target)) this.err('REFERENCE_INVALID', at(2), `unknown spatial object ${String(target)}`);
    if (!isInt(duration) || duration < 1 || e.tick + duration > this.scene.durationTicks) this.err('SEMANTIC_INVALID', at(3), 'emission must be at least 1 tick and end inside the scene');
    if (!isInt(seed) || seed < 0 || seed > U32_MAX) this.err('SCHEMA_INVALID', at(4), 'seed must be a uint32');
    // [rateMilli (per tick x1000), lifetimeTicks, maxParticles, spreadTenths, gravity um/s^2 (+ pulls down)]
    if (!ints(motion, 5) || motion[0]! < 1 || motion[0]! > PL.rateMilli || motion[1]! < 1 || motion[1]! > PL.lifetimeTicks
      || motion[2]! < 1 || motion[2]! > PL.particlesPerEmitter || motion[3]! < 0 || motion[3]! > 1800 || !within(motion[4]!, L.coord)) {
      this.err('SCHEMA_INVALID', at(5), 'motion is [rate, lifetime 1..100, max 1..200, spread 0..1800, gravity]');
    } else if ((this.particles += motion[2]!) > PL.particlesPerScene) this.err('LIMIT_EXCEEDED', p, `more than ${PL.particlesPerScene} particles in a scene`);
    for (const [i, v] of [[6, offset], [7, velocity]] as const) if (!ints(v, 3) || !v.every((c) => within(c, L.coord))) this.err('SCHEMA_INVALID', at(i), 'three integers within 100 m');
    // [start size um, end size um, start opacity, end opacity, rgb]
    if (!ints(appearance, 5) || appearance[0]! < 1000 || appearance[0]! > 5_000_000 || appearance[1]! < 0 || appearance[1]! > 5_000_000
      || [appearance[2]!, appearance[3]!].some((c) => c < 0 || c > 1000) || appearance[4]! < 0 || appearance[4]! > 0xffffff) {
      this.err('SCHEMA_INVALID', at(8), 'appearance is [size0, size1, opacity0, opacity1, rgb]');
    }
  }

  /**
   * An `INTERACT` whose subject is a spatial object. Selection is the only supported mode and it never
   * blocks, so a student who skips it still sees the whole lesson.
   */
  interact(fields: readonly CborValue[], p: string): void {
    const at = (i: number): string => `${p}/fields/${i}`;
    const subject = fields[2];
    const kind = isInt(subject) ? this.placed.get(subject)?.generator : undefined;
    if (kind === SpatialGenerator.GROUP) this.err('SEMANTIC_INVALID', at(2), 'a group has no surface to select; select one of its parts');
    if (kind === SpatialGenerator.INSTANCE) this.err('SEMANTIC_INVALID', at(2), 'a ring instance cannot be selected');
    if (fields[1] !== InteractionMode.TAP_SELECT) this.err('SEMANTIC_INVALID', at(1), 'a spatial object supports TAP_SELECT (mode 1) only');
    if (fields[3] !== 0) this.err('SEMANTIC_INVALID', at(3), 'TAP_SELECT takes no target');
    if (fields[5] !== 0) this.err('SEMANTIC_INVALID', at(5), 'a spatial selection is non-blocking and takes no flags');
    if (fields[6] !== 0) this.err('SEMANTIC_INVALID', at(6), 'snap radius applies to dragging only');
    if (!isArr(fields[7]) || fields[7].length !== 0) this.err('SEMANTIC_INVALID', at(7), 'bounds apply to dragging only');
    this.ctx.strRef(fields[4], at(4));
    this.ctx.strRef(fields[8], at(8));
    this.ctx.strRef(fields[9], at(9));
  }
}
