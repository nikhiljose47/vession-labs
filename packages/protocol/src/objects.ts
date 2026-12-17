/**
 * Named constants for the numeric enumerations in spec 02 sections 3-6. Code should use
 * these rather than bare numbers, so a reader can check them against the specification.
 */

export const ObjectType = {
  CIRCLE: 1, LINE: 2, RECT: 3, ELLIPSE: 4, PATH: 5, POLYGON: 6, DIAGRAM_TEXT: 7,
  REFLOW_TEXT: 8, FORMULA: 9, IMAGE: 10, GROUP: 11, ARC: 12, ARROW: 13, GRAPH: 14,
  PRIMITIVE_3D: 15, NUMERIC_LABEL: 16,
} as const;

export const Region = {
  DIAGRAM: 0, TITLE: 1, CONTENT: 2, EXAMPLE: 3, CAPTION: 4, COMPARE_LEFT: 5, COMPARE_RIGHT: 6,
} as const;

/** `CLEAR` scopes: 0 all board objects, 1 diagram region, 2 content/example/caption, 3 compare regions. */
export const ClearScope = { ALL: 0, DIAGRAM: 1, TEXT: 2, COMPARE: 3 } as const;

export const CLEAR_SCOPE_REGIONS: Readonly<Record<number, readonly number[] | 'all'>> = {
  [ClearScope.ALL]: 'all',
  [ClearScope.DIAGRAM]: [Region.DIAGRAM],
  [ClearScope.TEXT]: [Region.CONTENT, Region.EXAMPLE, Region.CAPTION],
  [ClearScope.COMPARE]: [Region.COMPARE_LEFT, Region.COMPARE_RIGHT],
};

/** Regions a group (and the diagram viewport camera) may occupy. */
export const VIEWPORT_REGIONS: readonly number[] = [Region.DIAGRAM, Region.COMPARE_LEFT, Region.COMPARE_RIGHT];

export const AnchorKind = { CENTER: 1, START: 2, END: 3, MIDPOINT: 4, CIRCLE_EDGE: 5 } as const;
export const AnchorTarget = { POSITION: 1, LINE_START: 2, LINE_END: 3 } as const;

export const AnimProperty = { TRANSLATION: 1, ROTATION: 2, SCALE: 3, OPACITY: 4, ORIENTATION_3D: 5, COLOR: 6, FILL_COLOR: 7 } as const;

export const BindableProperty = {
  X: 1, Y: 2, RADIUS: 3, X1: 4, Y1: 5, X2: 6, Y2: 7, WIDTH: 8, HEIGHT: 9,
  ROTATION_TENTHS: 10, ANGLE_START_TENTHS: 11, ANGLE_SWEEP_TENTHS: 12, NUMERIC_VALUE_MILLI: 13,
} as const;

export const QuestionKind = { MCQ: 1, MULTI_SELECT: 2, NUMERIC: 3 } as const;
/**
 * Object-First Interaction modes (ADR 0025). TAP_REVEAL shows `successStringId` on the object.
 * `INTERACT` flags: bit 0 blocking, bits 1-2 movement axis (0 free, 1 x only, 2 y only), bit 3 persist outcome.
 */
/**
 * `DRAG_PARAM` (8, B02) drags a teaching object to drive a bounded simulation variable: the
 * object's own geometry is derived from that variable by the existing evaluator, so nothing
 * writes student movement into scene geometry. It reuses `targetId` as the simulation id and
 * `snapRadius` as the variable id, as `ROTATE_SOLID` already reuses `snapRadius` for degrees.
 */
export const InteractionMode = { TAP_SELECT: 1, DRAG_MOVE: 2, DRAG_DROP: 3, TAP_REVEAL: 4, CHORD_DRAG: 5, ROTATE_SOLID: 6, PICK_FACE: 7, DRAG_PARAM: 8 } as const;
/**
 * `FREE_ANGLE` (bit 4, ADR 0035) applies to `CHORD_DRAG` alone. Without it a chord stays
 * horizontal, which is what every lesson written before R2-03 expects; with it the student drags
 * the chord's midpoint anywhere inside the circle, setting its angle and its distance from the
 * centre in one gesture.
 */
export const InteractionFlag = { BLOCKING: 1, AXIS_SHIFT: 1, AXIS_MASK: 0b110, PERSIST: 8, FREE_ANGLE: 16 } as const;
/**
 * Optional branch offers (ADR 0130, `OFFER`): the button label is a closed enum, never authored text. Texts live here so the player and
 * the authoring tools share one list.
 */
export const OfferLabel = { REAL_WORLD: 1, VISUAL: 2, DEMONSTRATION: 3, TECHNICAL: 4 } as const;
export const OFFER_LABEL_TEXT: Readonly<Record<number, string>> = {
  1: 'Show real-world application', 2: 'Show visual explanation', 3: 'Show scientific demonstration', 4: 'Show practical application',
};
export const InteractionAxis = { FREE: 0, X: 1, Y: 2 } as const;

/**
 * The faces of a flat-faced teaching solid, in the one order that the validator, the renderer and
 * `PICK_FACE` all use (ADR 0035). An id names the face by the shape's own topology, never by draw
 * order, so it survives a turn, a re-sort and a change of projection. `PICK_FACE` authors the
 * wanted face as a ONE-BASED index into this list, in the interaction's `targetId` field, because
 * zero already means "no target".
 *
 * Only convex polyhedra are listed. A cylinder, cone or sphere has curved surface that this
 * picking does not resolve into semantic parts, so they are not pickable and the validator says so.
 */
export const SOLID_FACE_IDS: Readonly<Record<number, readonly string[]>> = {
  1: ['x+', 'x-', 'y+', 'y-', 'z+', 'z-'],
  7: ['base', 'side0', 'side1', 'side2', 'side3'],
};
export const isPickableSolid = (shape: number): boolean => SOLID_FACE_IDS[shape] !== undefined;

/**
 * Render options for a `primitive3d` teaching solid, carried in the optional seventh geometry
 * slot (ADR 0034). A lesson that omits the slot gets the defaults, so every lesson written
 * before R2-02 is unaffected and encodes to the same bytes.
 *
 * Bit 0 draws the solid as a wireframe and bit 1 drops its dashed hidden edges; bit 2 is reserved
 * and must be zero. Bits 3-8 hold the perspective camera distance in half-extents of the solid:
 * 0 keeps the parallel projection, 1 puts the camera half an extent away and 63 puts it nearly
 * thirty-two extents away. A distance that would bring a vertex through the near plane is not an
 * error; the solid falls back to parallel projection for that pose, so a lesson can never show a
 * vertex flung to infinity. Curved solids ignore the camera and stay parallel, because a
 * perspective image of their rim is a conic that these rim samples do not describe.
 */
export const SolidOption = { WIREFRAME: 1, HIDE_HIDDEN: 2, RESERVED: 4, CAMERA_SHIFT: 3, CAMERA_MASK: 63 } as const;
/** Largest valid value of the solid render-options slot: three flags plus a six-bit camera. */
export const MAX_SOLID_OPTIONS = 511;

/**
 * Semantic text roles for reflowable text (ADR 0040). A role says what a block of text *is* for
 * the lesson — it never carries a size, a colour or a position — so the runtime can give it a
 * bounded fluid size, a reading measure and spacing that suit the screen it lands on.
 *
 * `NONE` (0) is the only value a lesson written before ADR 0040 can have, because the role lives
 * in an optional fourth geometry slot that those lessons do not encode. `NONE` renders exactly as
 * before: the authored font-size token, no measure cap and no role spacing.
 */
export const TextRole = {
  NONE: 0, HEADING: 1, KEY_CONCEPT: 2, DEFINITION: 3, EQUATION: 4, STEP: 5, LABEL: 6, CAPTION: 7,
} as const;

/** Largest valid value of the reflow-text role slot. */
export const MAX_TEXT_ROLE = 7;

/** DEFORM (ADR 0080, capability `deformcache1`): a VDC1 cached-deformation file. Its `alt` string is the mesh id; `durationTicks` is the cache length. */
/** CLOTH (I09, ADR 0090, capability `cloth1`): a `vession.cloth1` JSON spec for the bounded live cloth solver. Its `alt` string is the mesh id; `durationTicks` is how long its scripted tracks run. Drawn through the same MODEL version 4 object as DEFORM. */
export const MESHOPT_MIME = 'model/gltf-binary+meshopt';
export const KTX2_MIME = 'model/gltf-binary+ktx2';
export const MESHOPT_KTX2_MIME = 'model/gltf-binary+meshopt+ktx2';
export const MESHOPT_MIMES: readonly string[] = [MESHOPT_MIME, MESHOPT_KTX2_MIME];
export const KTX2_MIMES: readonly string[] = [KTX2_MIME, MESHOPT_KTX2_MIME];

/** ADR 0115: the MIME of a version 2 cloth or particle declaration; it makes the lesson require `cloth2` or `particles2`. */
export const CLOTH2_MIME = 'application/vnd.vession.cloth2+json';
export const PARTICLES2_MIME = 'application/vnd.vession.particles2+json';

export const AssetKind = { IMAGE: 1, AUDIO: 2, MODEL: 3, DEFORM: 4, CLOTH: 5, /** I12 (ADR 0100, capability `regions1`): a `vession.regions1` JSON declaration of environment regions and their model levels of detail. */ REGIONS: 6, /** I10 (ADR 0102, capability `particles1`): a `vession.particles1` JSON declaration of live emitters, placed by a MODEL version 4 anchor object. */ PARTICLES: 7, /** I11 (ADR 0104, capability `coupling1`): a `vession.coupling1` JSON declaration of a live coupled world, placed by a MODEL version 4 anchor object. */ COUPLING: 8, /** ADR 0120 (capability `physics1`): a `vession.physics1` JSON declaration of a live rigid-body world, placed by a MODEL version 4 anchor object. */ PHYSICS: 9 } as const;
export const SimTemplate = { CIRCLE_CHORD: 1, GRAPH: 2, NUMBER_CLASSIFICATION: 3, TRIANGLE_ANGLE: 4, PRIMITIVE_3D: 5, PROJECTILE: 6, BRAKING: 7, SPRING_HARMONIC: 8, PENDULUM_SMALL_ANGLE: 9, BOUNCING_BALL: 10, BEAM_STATICS: 18, CIRCUIT_DC: 15 } as const;

const T = ObjectType;

/** Reflowable HTML content; must be a root object and is never part of a diagram. */
export const REFLOW_TYPES: readonly number[] = [T.REFLOW_TEXT, T.FORMULA];

/** Objects whose text can be replaced by `SET_TEXT`. */
export const TEXT_TYPES: readonly number[] = [T.DIAGRAM_TEXT, T.REFLOW_TEXT, T.FORMULA];

/** Line-like objects with start/end/midpoint anchors and endpoint anchor targets. */
export const LINE_TYPES: readonly number[] = [T.LINE, T.ARROW];

/** Types whose geometry can be interpolated by `MORPH` (same type and topology required). */
export const MORPHABLE_TYPES: readonly number[] = [
  T.CIRCLE, T.LINE, T.RECT, T.ELLIPSE, T.PATH, T.POLYGON, T.ARC, T.ARROW,
];

const POSITIONED = [T.CIRCLE, T.RECT, T.ELLIPSE, T.DIAGRAM_TEXT, T.IMAGE, T.GROUP, T.ARC, T.GRAPH, T.PRIMITIVE_3D, T.NUMERIC_LABEL];
const SIZED = [T.RECT, T.IMAGE, T.GROUP, T.GRAPH, T.PRIMITIVE_3D];
const DIAGRAM_OBJECTS = Object.values(T).filter((t) => !REFLOW_TYPES.includes(t));

/** Which object types each simulation-bindable property may target (spec 02 section 3). */
export const BINDING_TARGET_TYPES: Readonly<Record<number, readonly number[]>> = {
  [BindableProperty.X]: POSITIONED,
  [BindableProperty.Y]: POSITIONED,
  [BindableProperty.RADIUS]: [T.CIRCLE, T.ARC],
  [BindableProperty.X1]: LINE_TYPES,
  [BindableProperty.Y1]: LINE_TYPES,
  [BindableProperty.X2]: LINE_TYPES,
  [BindableProperty.Y2]: LINE_TYPES,
  [BindableProperty.WIDTH]: SIZED,
  [BindableProperty.HEIGHT]: SIZED,
  [BindableProperty.ROTATION_TENTHS]: DIAGRAM_OBJECTS,
  [BindableProperty.ANGLE_START_TENTHS]: [T.ARC],
  [BindableProperty.ANGLE_SWEEP_TENTHS]: [T.ARC],
  [BindableProperty.NUMERIC_VALUE_MILLI]: [T.NUMERIC_LABEL],
};

/** `ANIMATE_REPEAT` iteration shape (B01-b). */
export const RepeatMode = { RESTART: 0, PING_PONG: 1 } as const;

/** `PATH_FOLLOW` flag bits (B01-c). Unknown bits are rejected by validation. */
export const PathFollowFlag = { TANGENT: 1, REVERSE: 2, PING_PONG: 4 } as const;
export const PATH_FOLLOW_FLAG_MASK = 0b111;

/**
 * Bounded particle and environment emitters (ADR 0038, `EMIT` 0x21).
 *
 * An emitter carries parameters only: no per-particle data ever travels on the wire. Every
 * particle's spawn tick, jitter and path are derived from the emitter's own `seed` and the
 * single scene clock, so a frame is a pure function of (emitter, tick) and seek, pause and
 * replay show exactly the same picture.
 */
export const ParticleKind = { DUST: 1, SMOKE: 2, BUBBLES: 3, RAIN: 4, SPEED_LINES: 5 } as const;
export const MAX_PARTICLE_KIND = 5;

/** `EMIT` motion slot: `[directionTenths, spreadTenths, speedMilli, gravityMilli]`. */
export const EmitMotion = { DIRECTION: 0, SPREAD: 1, SPEED: 2, GRAVITY: 3 } as const;
export const EMIT_MOTION_LENGTH = 4;
/** Direction is a compass angle in tenths of a degree, measured clockwise from screen right. */
export const MAX_DIRECTION_TENTHS = 3599;
/** Half-angle of the emission cone, in tenths of a degree: 1800 is a full circle. */
export const MAX_SPREAD_TENTHS = 1800;
/** Speed and gravity are logical units per tick, in milli units. */
export const MAX_PARTICLE_SPEED_MILLI = 100_000;

/** `EMIT` appearance slot: `[sizeStartMilli, sizeEndMilli, opacityStart, opacityEnd, color]`. */
export const EmitAppearance = { SIZE_START: 0, SIZE_END: 1, OPACITY_START: 2, OPACITY_END: 3, COLOR: 4 } as const;
export const EMIT_APPEARANCE_LENGTH = 5;
/** Particle size is a radius (or a streak half-length) in milli logical units. */
export const MAX_PARTICLE_SIZE_MILLI = 100_000;

/** Spawn rate in particles per tick, in milli units: 1000 is one particle per tick. */
export const MAX_EMIT_RATE_MILLI = 64_000;
/** A particle may not outlive this many ticks (60 s at 100 ms a tick). */
export const MAX_PARTICLE_LIFETIME_TICKS = 600;
