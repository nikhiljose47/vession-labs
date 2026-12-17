import { Op } from '@vession/protocol';

/** Source ADD kind names, in the numeric order of spec 02 section 4 (index + 1 = object type). */
export const KIND_NAMES = [
  'circle', 'line', 'rect', 'ellipse', 'path', 'polygon', 'diagramText', 'reflowText',
  'formula', 'image', 'group', 'arc', 'arrow', 'graph', 'primitive3d', 'numericLabel',
] as const;

export type KindName = (typeof KIND_NAMES)[number];

/** Authoring op names. SCENE_INIT is generated from scene title and view, never authored. */
export const AUTHORING_OPS: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(Op).filter(([name]) => name !== 'SCENE_INIT'),
);

/**
 * Named source fields per opcode, in wire field order (spec 03 section 1 op table, spec 02
 * section 6 payloads). One table drives both compilation (field i comes from key i) and the
 * mapping of protocol diagnostics back to source paths.
 */
export const OP_FIELD_KEYS: Readonly<Record<number, readonly string[]>> = {
  [Op.ADD]: ['id', 'kind', 'parent', 'layer', 'geom', 'style'],
  [Op.SET_GEOM]: ['id', 'geom'],
  [Op.PATCH_STYLE]: ['id', 'style'],
  [Op.SET_VISIBLE]: ['id', 'visible'],
  [Op.DELETE]: ['id'],
  [Op.CLEAR]: ['scope'],
  [Op.SET_LAYER]: ['id', 'layer'],
  [Op.ANCHOR]: ['id', 'property', 'anchor'],
  [Op.REPARENT]: ['id', 'parent', 'layer'],
  [Op.ANIMATE]: ['id', 'property', 'to', 'duration', 'easing'],
  [Op.ANIMATE_REPEAT]: ['id', 'property', 'to', 'duration', 'easing', 'repeat', 'mode', 'delay'],
  [Op.PATH_FOLLOW]: ['id', 'path', 'start', 'end', 'duration', 'easing', 'flags', 'repeat'],
  [Op.REVEAL]: ['id', 'duration', 'mode'],
  [Op.MORPH]: ['id', 'geom', 'duration', 'easing'],
  [Op.FOCUS]: ['id', 'duration', 'dim'],
  [Op.CAMERA]: ['region', 'cx', 'cy', 'zoom', 'duration', 'easing'],
  [Op.CAMERA_FOLLOW]: ['region', 'id', 'zoom', 'duration', 'easing'],
  [Op.HIGHLIGHT]: ['id', 'color', 'width', 'duration'],
  [Op.LAYOUT]: ['mode'],
  [Op.SIM_START]: ['sim', 'policy'],
  [Op.SIM_END]: ['sim', 'reset'],
  [Op.QUESTION_SHOW]: ['question', 'policy'],
  [Op.BRANCH]: ['question', 'wrongScene', 'maxVisits'],
  [Op.OFFER]: ['offer', 'scene', 'label', 'window', 'maxVisits'],
  [Op.NARRATE]: ['cue'],
  [Op.STOP_NARRATION]: [],
  [Op.CHECKPOINT]: ['concept'],
  [Op.EXPLAIN]: ['id', 'text'],
  [Op.SET_VAR]: ['sim', 'variable', 'valueMilli'],
  [Op.RESET_CAMERA]: ['region'],
  [Op.SET_TEXT]: ['id', 'text'],
  [Op.END]: [],
  [Op.INTERACT]: ['interaction', 'mode', 'object', 'target', 'prompt', 'flags', 'snap', 'bounds', 'success', 'retry'],
  // Pure 3D (capability `spatial3d`). Source names are readable; the wire carries ids. `track` and `lookAt` avoid
  // the event discriminator `op` and INTERACT's `target`. All numbers are wire units (see protocol spatial.ts).
  [Op.SPATIAL_CAMERA]: ['projection', 'eye', 'lookAt', 'lens'],
  [Op.SPATIAL_OBJECT]: ['id', 'generator', 'version', 'params', 'parent', 'transform'],
  [Op.SPATIAL_TRACK]: ['id', 'track', 'duration', 'params'],
  [Op.SPATIAL_LABEL]: ['id', 'text', 'duration'],
  [Op.EMIT]: ['emitter', 'effect', 'follow', 'duration', 'seed', 'rate', 'lifetime', 'max', 'motion', 'look'],
  [Op.SPATIAL_MATERIAL]: ['id', 'preset', 'rgb', 'finish'],
  [Op.SPATIAL_ENVIRONMENT]: ['environment', 'sky', 'settings'],
  [Op.SPATIAL_EMIT]: ['emitter', 'particle', 'follow', 'duration', 'seed', 'motion', 'offset', 'velocity', 'appearance'],
};

/** Source names of the `SPATIAL_TRACK` operations, in wire order (index + 1 is the id). */
export const SPATIAL_TRACK_NAMES = ['SPIN', 'MOVE', 'ORBIT', 'SHOW', 'HIDE', 'CAMERA_MOVE', 'CAMERA_FOCUS', 'LABEL_PLACE', 'CUT', 'ROTATE', 'CRANK', 'CLIP'] as const;
/** Source names of the `SPATIAL_MATERIAL` presets, in wire order (index + 1 is the id). */
export const SPATIAL_MATERIAL_PRESETS = ['MATTE', 'PLASTIC', 'METAL', 'PAINT', 'GLASS', 'EMISSIVE'] as const;
/** Source names of the camera projections, in wire order (the index is the id). */
export const SPATIAL_PROJECTION_NAMES = ['PERSPECTIVE', 'ORTHOGRAPHIC'] as const;

/** Extended-style source keys and their wire keys (spec 02 section 5). */
export const EXTENDED_KEYS = { fontWeight: 1, fontRole: 2, alt: 3, lineCap: 4, strokeOpacity: 5, fillOpacity: 6, fillRule: 7,
  gradient: 8, gradientColor: 9, gradientAngle: 10, clipInset: 11, maskOpacity: 12, clipShape: 13, pivotX: 14, pivotY: 15, lineJoin: 16 } as const;
