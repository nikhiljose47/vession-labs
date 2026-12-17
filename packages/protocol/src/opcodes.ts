import { decodeCbor, encodeCbor, type CborValue } from './cbor.js';
import { VessionError } from './errors.js';

export const Op = {
  SCENE_INIT: 0x01, ADD: 0x02, SET_GEOM: 0x03, PATCH_STYLE: 0x04, SET_VISIBLE: 0x05,
  DELETE: 0x06, CLEAR: 0x07, SET_LAYER: 0x08, ANCHOR: 0x09, REPARENT: 0x0a,
  ANIMATE: 0x0b, REVEAL: 0x0c, MORPH: 0x0d, FOCUS: 0x0e, CAMERA: 0x0f,
  HIGHLIGHT: 0x10, LAYOUT: 0x11, SIM_START: 0x12, SIM_END: 0x13, QUESTION_SHOW: 0x14,
  BRANCH: 0x15, NARRATE: 0x16, STOP_NARRATION: 0x17, CHECKPOINT: 0x18, EXPLAIN: 0x19,
  SET_VAR: 0x1a, RESET_CAMERA: 0x1b, SET_TEXT: 0x1c, END: 0x1d, INTERACT: 0x1e,
  ANIMATE_REPEAT: 0x1f, PATH_FOLLOW: 0x20, EMIT: 0x21, CAMERA_FOLLOW: 0x22,
  // Pure 3D (capability `spatial3d`, spatial.ts): additive, so a player without it rejects them at the opcode.
  SPATIAL_CAMERA: 0x23, SPATIAL_OBJECT: 0x24, SPATIAL_TRACK: 0x25, SPATIAL_LABEL: 0x26,
  // Pure 3D surface finish (same capability `spatial3d`): colour and material of one spatial object.
  SPATIAL_MATERIAL: 0x27,
  // ADR 0068: sky and lighting (`env3d`) and seeded 3D particles (`particles3d`).
  SPATIAL_ENVIRONMENT: 0x28, SPATIAL_EMIT: 0x29,
  // Teacher V3 (ADR 0130, capability `branchoffer1`): an optional, student-opened branch offer inside a main scene. Additive: an older player rejects it at the opcode.
  OFFER: 0x2a,
} as const;
export type OpName = keyof typeof Op;

/** Opcode -> name, for diagnostics and inspection. */
export const OP_NAMES: Readonly<Record<number, OpName>> = Object.fromEntries(
  (Object.entries(Op) as [OpName, number][]).map(([name, code]) => [code, name]),
);

/** Wire payload field names per opcode, exactly as spec 02 section 6 names them. */
export const OP_FIELD_NAMES: Readonly<Record<number, readonly string[]>> = {
  [Op.SCENE_INIT]: ['titleStringId', 'layoutProfile', 'viewW', 'viewH'],
  [Op.ADD]: ['id', 'type', 'parentId', 'layer', 'geom', 'styleValues'],
  [Op.SET_GEOM]: ['id', 'geom'],
  [Op.PATCH_STYLE]: ['id', 'styleValues'],
  [Op.SET_VISIBLE]: ['id', 'visible'],
  [Op.DELETE]: ['id'],
  [Op.CLEAR]: ['scope'],
  [Op.SET_LAYER]: ['id', 'layer'],
  [Op.ANCHOR]: ['id', 'targetPropertyId', 'anchor'],
  [Op.REPARENT]: ['id', 'parentId', 'layer'],
  [Op.ANIMATE]: ['id', 'property', 'to', 'durationTicks', 'easing'],
  [Op.REVEAL]: ['id', 'durationTicks', 'mode'],
  [Op.MORPH]: ['id', 'targetGeom', 'durationTicks', 'easing'],
  [Op.FOCUS]: ['id', 'durationTicks', 'dimPermille'],
  [Op.CAMERA]: ['region', 'cx', 'cy', 'zoomPermille', 'durationTicks', 'easing'],
  [Op.CAMERA_FOLLOW]: ['region', 'objectId', 'zoomPermille', 'durationTicks', 'easing'],
  [Op.HIGHLIGHT]: ['id', 'color', 'width', 'durationTicks'],
  [Op.LAYOUT]: ['mode'],
  [Op.SIM_START]: ['simId', 'interactionPolicy'],
  [Op.SIM_END]: ['simId', 'reset'],
  [Op.QUESTION_SHOW]: ['questionId', 'policy'],
  [Op.BRANCH]: ['questionId', 'wrongSceneId', 'maxVisits'],
  [Op.NARRATE]: ['cueId'],
  [Op.STOP_NARRATION]: [],
  [Op.CHECKPOINT]: ['conceptStringId'],
  [Op.EXPLAIN]: ['id', 'explanationStringId'],
  [Op.SET_VAR]: ['simId', 'varId', 'valueMilli'],
  [Op.RESET_CAMERA]: ['region'],
  [Op.SET_TEXT]: ['id', 'stringId'],
  [Op.END]: [],
  [Op.INTERACT]: ['interactionId', 'mode', 'objectId', 'targetId', 'promptStringId', 'flags', 'snapRadius', 'bounds', 'successStringId', 'retryStringId'],
  [Op.ANIMATE_REPEAT]: ['id', 'property', 'to', 'durationTicks', 'easing', 'repeatCount', 'repeatMode', 'startDelayTicks'],
  [Op.PATH_FOLLOW]: ['objectId', 'pathId', 'fromProgressMilli', 'toProgressMilli', 'durationTicks', 'easing', 'flags', 'repeatCount'],
  [Op.EMIT]: ['emitterId', 'kind', 'anchorId', 'durationTicks', 'seed', 'rateMilli', 'lifetimeTicks', 'maxParticles', 'motion', 'appearance'],
  [Op.SPATIAL_CAMERA]: ['projection', 'eye', 'target', 'lens'],
  [Op.SPATIAL_OBJECT]: ['id', 'generator', 'generatorVersion', 'params', 'parentId', 'transform'],
  [Op.SPATIAL_TRACK]: ['targetId', 'trackOp', 'durationTicks', 'params'],
  [Op.SPATIAL_LABEL]: ['targetId', 'textStringId', 'durationTicks'],
  [Op.SPATIAL_MATERIAL]: ['targetId', 'preset', 'rgb', 'finish'],
  [Op.SPATIAL_ENVIRONMENT]: ['preset', 'asset', 'params'],
  [Op.SPATIAL_EMIT]: ['emitterId', 'kind', 'targetId', 'durationTicks', 'seed', 'motion', 'offset', 'velocity', 'appearance'],
  [Op.OFFER]: ['offerId', 'targetSceneId', 'label', 'windowTicks', 'maxVisits'],
};

/** Exact payload array length per opcode (spec 02 section 6). */
export const OP_ARITY: Record<number, number> = {
  [Op.SCENE_INIT]: 4, [Op.ADD]: 6, [Op.SET_GEOM]: 2, [Op.PATCH_STYLE]: 2, [Op.SET_VISIBLE]: 2,
  [Op.DELETE]: 1, [Op.CLEAR]: 1, [Op.SET_LAYER]: 2, [Op.ANCHOR]: 3, [Op.REPARENT]: 3,
  [Op.ANIMATE]: 5, [Op.REVEAL]: 3, [Op.MORPH]: 4, [Op.FOCUS]: 3, [Op.CAMERA]: 6,
  [Op.HIGHLIGHT]: 4, [Op.LAYOUT]: 1, [Op.SIM_START]: 2, [Op.SIM_END]: 2, [Op.QUESTION_SHOW]: 2,
  [Op.BRANCH]: 3, [Op.NARRATE]: 1, [Op.STOP_NARRATION]: 0, [Op.CHECKPOINT]: 1, [Op.EXPLAIN]: 2,
  [Op.SET_VAR]: 3, [Op.RESET_CAMERA]: 1, [Op.SET_TEXT]: 2, [Op.END]: 0,
  [Op.INTERACT]: 10,
  [Op.ANIMATE_REPEAT]: 8, [Op.PATH_FOLLOW]: 8, [Op.EMIT]: 10, [Op.CAMERA_FOLLOW]: 5,
  [Op.SPATIAL_CAMERA]: 4, [Op.SPATIAL_OBJECT]: 6, [Op.SPATIAL_TRACK]: 4, [Op.SPATIAL_LABEL]: 3, [Op.SPATIAL_MATERIAL]: 4,
  [Op.SPATIAL_ENVIRONMENT]: 3, [Op.SPATIAL_EMIT]: 9,
  [Op.OFFER]: 5,
};

export interface EventPayload {
  opcode: number;
  /** Raw style flag byte; present only for ADD and PATCH_STYLE. */
  styleFlags?: number;
  fields: CborValue[];
}

const hasStyleByte = (op: number) => op === Op.ADD || op === Op.PATCH_STYLE;

export function encodeEventPayload(e: EventPayload): Uint8Array {
  const arity = OP_ARITY[e.opcode];
  if (arity === undefined) throw new VessionError('UNSUPPORTED_VERSION', '', `unknown opcode ${e.opcode}`);
  if (e.fields.length !== arity) throw new VessionError('SCHEMA_INVALID', '', `opcode ${e.opcode} needs ${arity} fields`);
  const body = encodeCbor(e.fields);
  if (!hasStyleByte(e.opcode)) {
    if (e.styleFlags !== undefined) {
      throw new VessionError('SCHEMA_INVALID', '', `opcode ${e.opcode} does not carry a style flag byte`);
    }
    return body;
  }
  const flags = e.styleFlags ?? 0;
  if (!Number.isInteger(flags) || flags < 0 || flags > 0xff) {
    throw new VessionError('SCHEMA_INVALID', '', `style flags must be a byte, got ${flags}`);
  }
  const out = new Uint8Array(body.length + 1);
  out[0] = flags;
  out.set(body, 1);
  return out;
}

export function decodeEventPayload(opcode: number, payload: Uint8Array): EventPayload {
  const arity = OP_ARITY[opcode];
  if (arity === undefined) throw new VessionError('UNSUPPORTED_VERSION', '', `unknown critical opcode ${opcode}`);
  let styleFlags: number | undefined;
  let body = payload;
  if (hasStyleByte(opcode)) {
    if (payload.length < 1) throw new VessionError('SCHEMA_INVALID', '', 'missing style flag byte');
    styleFlags = payload[0]!;
    body = payload.subarray(1);
  }
  const v = decodeCbor(body);
  if (!Array.isArray(v) || v.length !== arity) {
    throw new VessionError('SCHEMA_INVALID', '', `opcode ${opcode} payload must be array of ${arity}`);
  }
  return styleFlags === undefined ? { opcode, fields: v } : { opcode, styleFlags, fields: v };
}
