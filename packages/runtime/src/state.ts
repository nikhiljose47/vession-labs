import type { CborValue, Color, IrSimulation, ResolvedStyle } from '@vession/protocol';

/** Values changed by ANIMATE (spec 02 section 6), kept apart from the authored base geometry and style. */
export interface Motion {
  /** Property 1: transform offset from the base geometry; starts at [0, 0]. */
  translate: [number, number];
  /** Property 3: scale in permille; starts at 1000. */
  scale: number;
  /** Property 5: 3D orientation [yawTenths, pitchTenths]; starts at [0, 0]. */
  orientation: [number, number];
  /** Property 2: animated rotation, or null while the style's rotation applies. */
  rotation: number | null;
  /** Property 4: animated opacity, or null while the style's opacity applies. */
  opacity: number | null;
  /** Property 6 (capability tween2): animated stroke/text colour as RGB, or null while the style colour applies. */
  color: [number, number, number] | null;
  /** Property 7 (capability tween2): animated fill colour as RGB, or null while the style fill applies. */
  fill: [number, number, number] | null;
}

export interface Reveal {
  /** 0 stroke, 1 text grapheme, 2 fade. */
  mode: number;
  startTick: number;
  durationTicks: number;
}

/** One board object. Records are mutated in place, so an object keeps its identity across frames. */
export interface SceneObject {
  id: number;
  type: number;
  /** 0 means root. */
  parent: number;
  layer: number;
  /** Creation order within the scene; breaks layer ties (spec 02 section 4). */
  order: number;
  /** Semantic geometry, exactly as on the wire; string positions hold string ids. */
  geom: CborValue;
  style: ResolvedStyle;
  visible: boolean;
  /** Child ids in insertion order. */
  children: number[];
  motion: Motion;
  /** The latest REVEAL, if any; null means plainly visible. */
  reveal: Reveal | null;
}

/** A continuous change recorded at its start tick; sampled at fractional ticks by the timeline (B03). */
export interface Track {
  objectId: number;
  kind: 'animate' | 'morph' | 'path';
  /** ANIMATE property id (1-5); 0 for MORPH. */
  property: number;
  from: CborValue;
  to: CborValue;
  startTick: number;
  /** The length of ONE iteration. The whole track lasts delay + duration * repeatCount. */
  durationTicks: number;
  easing: number;
  /** B01-b: finite iteration count; absent means a single pass. */
  repeatCount?: number;
  /** B01-b: 0 restart, 1 ping-pong. */
  repeatMode?: number;
  /** B01-b: ticks to wait before the first iteration. */
  startDelayTicks?: number;
  /** B01-c: the followed geometry as it was when the event applied (snapshot, never live). */
  pathGeom?: CborValue;
  /** B01-c: the followed object's type, so the polyline is read the right way. */
  pathType?: number;
  /** B01-c: PATH_FOLLOW flag bits. */
  pathFlags?: number;
  /** B01-c: the follower's reference point, so path motion stays a translation offset. */
  origin?: [number, number];
}

export interface Highlight {
  objectId: number;
  color: Color;
  width: number;
  startTick: number;
  durationTicks: number;
}

export interface Focus {
  objectId: number;
  dimPermille: number;
  startTick: number;
  durationTicks: number;
}

export interface CameraView {
  cx: number;
  cy: number;
  zoomPermille: number;
}

export interface Camera extends CameraView {
  /** Where the camera was when this move began, so a move can be sampled mid-way. */
  from: CameraView;
  startTick: number;
  durationTicks: number;
  easing: number;
  /** Capability camera2: object id kept centred once the move has eased in; cx/cy hold its static centre for chaining. */
  follow?: number;
}

export interface SimulationState {
  /** Fixed ADR 0045 parameters; no sampler or history in snapshots. */
  projectile?: number[];
  /** ADR 0046 fixed parameters only, cloneable across seek snapshots. */
  oscillation?: { template: number; parameters: number[] };
  /** ADR 0047: cloneable fixed parameters, no sampler/cache. */
  contact?: { template: number; parameters: number[] };
  policy: number;
  startTick: number;
  /** varId -> value in milli units. */
  values: Map<number, number>;
}

export interface SimulationBaseline { geom: CborValue; rotation: number }

/**
 * A running particle emitter (ADR 0038): parameters only, exactly as they arrived on the wire,
 * plus a snapshot of where its anchor was and how it was moving when the emitter started. No
 * particle is ever stored. Every field is plain cloneable data, so a seek snapshot carries an
 * emitter as cheaply as it carries a track.
 */
export interface Emitter {
  id: number;
  /** `ParticleKind`: dust, smoke, bubbles, rain or speed lines. */
  kind: number;
  /** The object the emitter rides on; 0 means the scene origin. */
  anchorId: number;
  startTick: number;
  /** How long the emitter spawns for. 0 stops an emitter of the same id. */
  durationTicks: number;
  seed: number;
  rateMilli: number;
  lifetimeTicks: number;
  maxParticles: number;
  directionTenths: number;
  spreadTenths: number;
  speedMilli: number;
  gravityMilli: number;
  sizeStartMilli: number;
  sizeEndMilli: number;
  opacityStart: number;
  opacityEnd: number;
  color: Color;
  /** The anchor's reference point when the emitter started (snapshot, never live). */
  anchorBase: [number, number];
  /** The anchor's translation and path tracks as they were then (snapshot, never live). */
  anchorTracks: Track[];
}

/** A Pure 3D object, exactly as declared on the wire (micrometres, tenths of a degree, permille). */
export interface SpatialObjectState {
  id: number;
  generator: number;
  generatorVersion: number;
  params: number[];
  /** 0 means a root of the spatial scene. */
  parent: number;
  /** Declaration order; parents always precede their children. */
  order: number;
  position: [number, number, number];
  rotationTenths: [number, number, number];
  scale: [number, number, number];
  /** Changed only by SHOW and HIDE events, so a seek reproduces it by replaying them. */
  visible: boolean;
  /** From SPATIAL_MATERIAL; absent means the renderer's default finish. Used by the GPU adapter only. */
  material?: SpatialMaterialState;
}

/** Colour and finish of one object (permille values; `rgb` is 0xRRGGBB). */
export interface SpatialMaterialState { preset: number; rgb: number; roughness: number; metalness: number; opacity: number }

/** A spin, move or orbit recorded at its start tick; evaluated at any fractional tick by `sampleSpatial`. */
export interface SpatialTrackState {
  /** 0 is the camera (ORBIT). */
  targetId: number;
  op: number;
  startTick: number;
  durationTicks: number;
  params: number[];
}

export interface SpatialLabelState { targetId: number; textStringId: number; startTick: number; durationTicks: number }

export interface SpatialCameraState {
  projection: number;
  eye: [number, number, number];
  target: [number, number, number];
  /** Field of view in tenths of a degree (perspective) or the visible span in micrometres (orthographic). */
  lens: number;
}

/** Everything the Pure 3D layer needs at a tick: plain, cloneable data (capability `spatial3d`). */
export interface SpatialEnvironmentState { preset: number; asset: number; exposure: number; rotationTenths: number }

export interface SpatialEmitterState {
  id: number; kind: number; targetId: number; startTick: number; durationTicks: number; seed: number;
  rateMilli: number; lifetimeTicks: number; maxParticles: number; spreadTenths: number; gravity: number;
  offset: number[]; velocity: number[]; appearance: number[];
}

export interface SpatialState {
  environment?: SpatialEnvironmentState;
  emitters?: SpatialEmitterState[];
  /** Null until a SPATIAL_CAMERA arrives; `sampleSpatial` then uses the documented default camera. */
  camera: SpatialCameraState | null;
  objects: Map<number, SpatialObjectState>;
  tracks: SpatialTrackState[];
  labels: SpatialLabelState[];
}

/**
 * Everything one scene needs at a tick (spec 04 section 1), as plain cloneable data: no DOM,
 * no functions. A seek snapshot is `cloneSceneState` of this.
 */
export interface SceneState {
  /** Present only in a scene that uses Pure 3D; absent otherwise, so no 2D scene state changes shape. */
  spatial?: SpatialState;
  sceneId: number;
  durationTicks: number;
  /** The tick this state represents: every event with `tick <= this.tick` has been applied. */
  tick: number;
  /** Index of the next event of the scene to apply. */
  nextEvent: number;

  titleStringId: number | null;
  layoutProfile: number;
  view: [number, number];
  layoutMode: number;

  objects: Map<number, SceneObject>;
  /** Root object ids in insertion order. */
  rootIds: number[];
  /** Deleted or cleared ids; never reused within the scene. */
  retired: Set<number>;
  nextOrder: number;

  /** Declared anchors: anchored object -> target property -> [source, kind, param, offX, offY]. Solved in B02. */
  anchors: Map<number, Map<number, CborValue[]>>;
  tracks: Track[];
  highlights: Highlight[];
  focus: Focus | null;
  /** Viewport region -> camera; an absent region uses its default view. */
  cameras: Map<number, Camera>;

  simulations: Map<number, SimulationState>;
  /** Active binding lists; DELETE/CLEAR detach bindings to removed objects. */
  simulationBindings: Map<number, IrSimulation['bindings']>;
  /** Snapshot of bound geometry/style when each simulation was first activated. */
  simulationBaselines: Map<number, SimulationBaseline>;
  /** Most recent accessible simulation calculation error, if a change was rejected. */
  simulationError: string | null;
  /** Values frozen by SIM_END: initial values when reset, else the last values. */
  endedSimulations: Map<number, Map<number, number>>;
  shownQuestions: { questionId: number; policy: number; tick: number }[];
  branchPoints: { questionId: number; wrongSceneId: number; maxVisits: number; tick: number }[];
  /** Optional branch offers seen so far in this scene (ADR 0130). An offer is open while `tick <= sceneTick < tick + windowTicks`. */
  offers: { offerId: number; targetSceneId: number; label: number; windowTicks: number; maxVisits: number; tick: number }[];
  /** Declared Object-First interactions, in event order (ADR 0025). Fields mirror the INTERACT payload. */
  interactions: InteractionDescriptor[];
  /** Running particle emitters (ADR 0038), at most `LIMITS.maxEmittersPerScene`. */
  emitters: Emitter[];
  /** Object id -> explanation string id. */
  explanations: Map<number, number>;
  narration: { cueId: number; startTick: number } | null;
  checkpoints: { conceptStringId: number; tick: number }[];
  ended: boolean;
}

export interface InteractionDescriptor {
  id: number; mode: number; objectId: number; targetId: number; promptStringId: number; flags: number;
  snapRadius: number; bounds: number[]; successStringId: number; retryStringId: number; tick: number;
}

/** A deep, independent copy, for seek snapshots. Mutating either side never affects the other. */
export function cloneSceneState(state: SceneState): SceneState {
  return structuredClone(state);
}
