import {
  ByteReader, ByteWriter, decodeCbor, decodeEventPayload, encodeCbor, encodeEventPayload,
  LIMITS, OP_ARITY, VessionError,
  type CborValue, type IrAsset, type IrEvent, type IrLesson, type IrMetadata,
  type IrNarration, type IrQuestion, type IrScene, type IrSimulation,
} from '@vession/protocol';

function fail(path: string, msg: string): never {
  throw new VessionError('SCHEMA_INVALID', path, msg);
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isArr = (v: unknown): v is CborValue[] => Array.isArray(v);

function arr(v: CborValue, len: number, path: string): CborValue[] {
  if (!isArr(v) || v.length !== len) fail(path, `expected array of ${len}`);
  return v;
}
function int(v: CborValue, path: string): number {
  if (!isInt(v)) fail(path, 'integer expected');
  return v;
}
function str(v: CborValue, path: string): string {
  if (typeof v !== 'string') fail(path, 'text string expected');
  return v;
}
function intOrNull(v: CborValue, path: string): number | null {
  return v === null ? null : int(v, path);
}

/* ------------------------------------------------------------------ metadata */

const METADATA_KEYS = [
  'lessonId', 'revision', 'title', 'locale', 'classLevel', 'subject', 'chapter',
  'division', 'durationTicks', 'main', 'requiredCapabilities', 'objectives', 'layout', 'sourceRefs',
] as const;

export function encodeMetadata(m: IrMetadata): Uint8Array {
  const map = new Map<string, CborValue>([
    ['lessonId', m.lessonId], ['revision', m.revision], ['title', m.title], ['locale', m.locale],
    ['classLevel', m.classLevel], ['subject', m.subject], ['chapter', m.chapter], ['division', m.division],
    ['durationTicks', m.durationTicks], ['main', [...m.main]], ['requiredCapabilities', [...m.requiredCapabilities]],
    ['objectives', [...m.objectives]], ['layout', m.layout], ['sourceRefs', [...m.sourceRefs]],
  ]);
  return encodeCbor(map);
}

export function decodeMetadata(body: Uint8Array): IrMetadata {
  const v = decodeCbor(body);
  if (!(v instanceof Map)) fail('/metadata', 'metadata must be a CBOR map');
  for (const k of v.keys()) {
    if (typeof k !== 'string' || !(METADATA_KEYS as readonly string[]).includes(k)) {
      fail('/metadata', `unknown metadata key ${String(k)}`);
    }
  }
  const get = (k: (typeof METADATA_KEYS)[number]): CborValue => {
    if (!v.has(k)) fail(`/metadata/${k}`, 'missing required metadata key');
    return v.get(k)!;
  };
  const strList = (k: (typeof METADATA_KEYS)[number]): string[] => {
    const raw = get(k);
    if (!isArr(raw)) fail(`/metadata/${k}`, 'array expected');
    return raw.map((x, i) => str(x, `/metadata/${k}/${i}`));
  };
  const main = get('main');
  if (!isArr(main)) fail('/metadata/main', 'array expected');
  return {
    lessonId: str(get('lessonId'), '/metadata/lessonId'),
    revision: int(get('revision'), '/metadata/revision'),
    title: str(get('title'), '/metadata/title'),
    locale: str(get('locale'), '/metadata/locale'),
    classLevel: int(get('classLevel'), '/metadata/classLevel'),
    subject: str(get('subject'), '/metadata/subject'),
    chapter: str(get('chapter'), '/metadata/chapter'),
    division: str(get('division'), '/metadata/division'),
    durationTicks: int(get('durationTicks'), '/metadata/durationTicks'),
    main: main.map((x, i) => int(x, `/metadata/main/${i}`)),
    requiredCapabilities: strList('requiredCapabilities'),
    objectives: strList('objectives'),
    layout: int(get('layout'), '/metadata/layout'),
    sourceRefs: strList('sourceRefs'),
  };
}

/* ------------------------------------------------------------------- strings */

export function encodeStrings(strings: readonly string[]): Uint8Array {
  return encodeCbor([...strings]);
}

export function decodeStrings(body: Uint8Array): string[] {
  const v = decodeCbor(body);
  if (!isArr(v)) fail('/strings', 'string table must be an array');
  if (v.length > LIMITS.maxStrings) fail('/strings', 'too many strings');
  return v.map((x, i) => str(x, `/strings/${i}`));
}

/* -------------------------------------------------------------------- scenes */

/** Binary scene stream (spec 02 section 4). Event ticks are absolute in the IR, deltas on the wire. */
export function encodeScenes(scenes: readonly IrScene[]): Uint8Array {
  const sorted = [...scenes].sort((a, b) => a.id - b.id);
  const w = new ByteWriter();
  w.uvarint(sorted.length);
  for (const s of sorted) {
    w.uvarint(s.id).uvarint(s.durationTicks).uvarint(s.events.length);
    let prev = 0;
    for (const e of s.events) {
      if (e.tick < prev) fail(`/scenes/${s.id}`, 'events must be ordered by tick');
      w.uvarint(e.tick - prev);
      prev = e.tick;
      w.u8(e.opcode);
      const payload = encodeEventPayload({ opcode: e.opcode, styleFlags: e.styleFlags, fields: e.fields });
      w.uvarint(payload.length).bytes(payload);
    }
  }
  return w.finish();
}

export function decodeScenes(body: Uint8Array): IrScene[] {
  const r = new ByteReader(body);
  const count = r.uvarint();
  if (count > LIMITS.maxScenes) fail('/scenes', 'too many scenes');
  const scenes: IrScene[] = [];
  let totalEvents = 0;
  let prevId = 0;

  for (let i = 0; i < count; i++) {
    const id = r.uvarint();
    if (id <= prevId) fail(`/scenes/${i}`, 'scenes must be sorted by unique id');
    prevId = id;
    const durationTicks = r.uvarint();
    const eventCount = r.uvarint();

    totalEvents += eventCount;
    if (totalEvents > LIMITS.maxTotalEvents) fail('/scenes', 'total event count exceeds limit');
    // Bound the allocation before trusting the count: every event is at least 3 bytes.
    if (eventCount * 3 > r.remaining) fail(`/scenes/${i}`, 'event count exceeds remaining bytes');

    const events: IrEvent[] = [];
    let tick = 0;
    for (let k = 0; k < eventCount; k++) {
      tick += r.uvarint();
      // Bound the delta sum against the scene before decoding the payload (spec 02 section 4).
      if (tick >= durationTicks) fail(`/scenes/${i}/events/${k}`, `event tick ${tick} outside scene duration ${durationTicks}`);
      const opcode = r.u8();
      if (OP_ARITY[opcode] === undefined) {
        throw new VessionError('UNSUPPORTED_VERSION', `/scenes/${i}/events/${k}`, `unknown critical opcode ${opcode}`);
      }
      const payload = r.bytes(r.uvarint());
      const decoded = decodeEventPayload(opcode, payload);
      events.push(decoded.styleFlags === undefined
        ? { tick, opcode, fields: decoded.fields }
        : { tick, opcode, styleFlags: decoded.styleFlags, fields: decoded.fields });
    }
    scenes.push({ id, durationTicks, events });
  }
  if (r.remaining !== 0) fail('/scenes', 'trailing bytes in scene section');
  return scenes;
}

/* ----------------------------------------------------------------- questions */

export function encodeQuestions(questions: readonly IrQuestion[]): Uint8Array {
  return encodeCbor(questions.map((q) => [
    q.id, q.kind, q.promptStringId, [...q.optionStringIds], q.correct, q.explanationStringId, q.conceptStringId,
  ]));
}

export function decodeQuestions(body: Uint8Array): IrQuestion[] {
  const v = decodeCbor(body);
  if (!isArr(v)) fail('/questions', 'array expected');
  if (v.length > LIMITS.maxQuestions) fail('/questions', 'too many questions');
  return v.map((raw, i) => {
    const p = `/questions/${i}`;
    const q = arr(raw, 7, p);
    const options = q[3];
    if (!isArr(options)) fail(`${p}/3`, 'options must be an array');
    return {
      id: int(q[0]!, `${p}/0`),
      kind: int(q[1]!, `${p}/1`),
      promptStringId: int(q[2]!, `${p}/2`),
      optionStringIds: options.map((o, j) => int(o, `${p}/3/${j}`)),
      correct: q[4]!,
      explanationStringId: int(q[5]!, `${p}/5`),
      conceptStringId: int(q[6]!, `${p}/6`),
    };
  });
}

/* -------------------------------------------------------------------- assets */

export function encodeAssets(assets: readonly IrAsset[]): Uint8Array {
  return encodeCbor(assets.map((a) => [
    a.id, a.kind, a.sha256, a.sizeBytes, a.mimeStringId, a.width, a.height, a.durationTicks, a.altStringId,
  ]));
}

export function decodeAssets(body: Uint8Array): IrAsset[] {
  const v = decodeCbor(body);
  if (!isArr(v)) fail('/assets', 'array expected');
  if (v.length > LIMITS.maxAssets) fail('/assets', 'too many assets');
  return v.map((raw, i) => {
    const p = `/assets/${i}`;
    const a = arr(raw, 9, p);
    const sha = a[2];
    if (!(sha instanceof Uint8Array) || sha.length !== 32) fail(`${p}/2`, 'sha256 must be a 32-byte string');
    return {
      id: int(a[0]!, `${p}/0`),
      kind: int(a[1]!, `${p}/1`),
      sha256: sha,
      sizeBytes: int(a[3]!, `${p}/3`),
      mimeStringId: int(a[4]!, `${p}/4`),
      width: int(a[5]!, `${p}/5`),
      height: int(a[6]!, `${p}/6`),
      durationTicks: int(a[7]!, `${p}/7`),
      altStringId: intOrNull(a[8]!, `${p}/8`),
    };
  });
}

/* --------------------------------------------------------------- simulations */

export function encodeSimulations(sims: readonly IrSimulation[]): Uint8Array {
  return encodeCbor(sims.map((s) => [
    s.id,
    s.templateId,
    s.variables.map((v) => [v.varId, v.nameStringId, v.minMilli, v.maxMilli, v.stepMilli, v.initialMilli]),
    s.bindings.map((b) => [b.objectId, b.propertyId, b.expr]),
    s.descriptionStringId,
  ]));
}

export function decodeSimulations(body: Uint8Array): IrSimulation[] {
  const v = decodeCbor(body);
  if (!isArr(v)) fail('/simulations', 'array expected');
  if (v.length > LIMITS.maxSimulations) fail('/simulations', 'too many simulations');
  return v.map((raw, i) => {
    const p = `/simulations/${i}`;
    const s = arr(raw, 5, p);
    const vars = s[2];
    const binds = s[3];
    if (!isArr(vars)) fail(`${p}/2`, 'variables must be an array');
    if (!isArr(binds)) fail(`${p}/3`, 'bindings must be an array');
    if (vars.length > LIMITS.maxSimVariables) fail(`${p}/2`, 'too many variables');
    if (binds.length > LIMITS.maxSimBindings) fail(`${p}/3`, 'too many bindings');
    return {
      id: int(s[0]!, `${p}/0`),
      templateId: int(s[1]!, `${p}/1`),
      variables: vars.map((rv, j) => {
        const vp = `${p}/2/${j}`;
        const x = arr(rv, 6, vp);
        return {
          varId: int(x[0]!, `${vp}/0`), nameStringId: int(x[1]!, `${vp}/1`),
          minMilli: int(x[2]!, `${vp}/2`), maxMilli: int(x[3]!, `${vp}/3`),
          stepMilli: int(x[4]!, `${vp}/4`), initialMilli: int(x[5]!, `${vp}/5`),
        };
      }),
      bindings: binds.map((rb, j) => {
        const bp = `${p}/3/${j}`;
        const x = arr(rb, 3, bp);
        return { objectId: int(x[0]!, `${bp}/0`), propertyId: int(x[1]!, `${bp}/1`), expr: x[2]! };
      }),
      descriptionStringId: int(s[4]!, `${p}/4`),
    };
  });
}

/* ----------------------------------------------------------------- narration */

export function encodeNarration(cues: readonly IrNarration[]): Uint8Array {
  return encodeCbor(cues.map((n) => [
    n.cueId, n.sceneId, n.startTick, n.durationTicks, n.textStringId, n.audioAssetId, n.offsetTicks,
  ]));
}

export function decodeNarration(body: Uint8Array): IrNarration[] {
  const v = decodeCbor(body);
  if (!isArr(v)) fail('/narration', 'array expected');
  if (v.length > LIMITS.maxNarrationCues) fail('/narration', 'too many narration cues');
  return v.map((raw, i) => {
    const p = `/narration/${i}`;
    const n = arr(raw, 7, p);
    return {
      cueId: int(n[0]!, `${p}/0`),
      sceneId: int(n[1]!, `${p}/1`),
      startTick: int(n[2]!, `${p}/2`),
      durationTicks: int(n[3]!, `${p}/3`),
      textStringId: int(n[4]!, `${p}/4`),
      audioAssetId: intOrNull(n[5]!, `${p}/5`),
      offsetTicks: int(n[6]!, `${p}/6`),
    };
  });
}

export type { IrLesson };
