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

export const AnimProperty = { TRANSLATION: 1, ROTATION: 2, SCALE: 3, OPACITY: 4, ORIENTATION_3D: 5 } as const;

export const BindableProperty = {
  X: 1, Y: 2, RADIUS: 3, X1: 4, Y1: 5, X2: 6, Y2: 7, WIDTH: 8, HEIGHT: 9,
  ROTATION_TENTHS: 10, ANGLE_START_TENTHS: 11, ANGLE_SWEEP_TENTHS: 12, NUMERIC_VALUE_MILLI: 13,
} as const;

export const QuestionKind = { MCQ: 1, MULTI_SELECT: 2, NUMERIC: 3 } as const;
/**
 * Object-First Interaction modes (ADR 0025). TAP_REVEAL shows `successStringId` on the object.
 * `INTERACT` flags: bit 0 blocking, bits 1-2 movement axis (0 free, 1 x only, 2 y only), bit 3 persist outcome.
 */
export const InteractionMode = { TAP_SELECT: 1, DRAG_MOVE: 2, DRAG_DROP: 3, TAP_REVEAL: 4, CHORD_DRAG: 5, ROTATE_SOLID: 6 } as const;
export const InteractionFlag = { BLOCKING: 1, AXIS_SHIFT: 1, AXIS_MASK: 0b110, PERSIST: 8 } as const;
export const InteractionAxis = { FREE: 0, X: 1, Y: 2 } as const;

export const AssetKind = { IMAGE: 1, AUDIO: 2, MODEL: 3 } as const;
export const SimTemplate = { CIRCLE_CHORD: 1, GRAPH: 2, NUMBER_CLASSIFICATION: 3, TRIANGLE_ANGLE: 4, PRIMITIVE_3D: 5 } as const;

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
