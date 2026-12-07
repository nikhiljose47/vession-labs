import { isContactMotion, contactParameters } from '../contact.js';
import { isCapability, MANDATORY_CAPABILITIES, OPTIONAL_CAPABILITIES } from '../capabilities.js';
import type { IrNarration } from '../ir.js';
import { LIMITS } from '../limits.js';
import { AssetKind, QuestionKind, SimTemplate } from '../objects.js';
import { projectileParameters } from '../projectile.js';
import { isOscillation, oscillationParameters } from '../oscillation.js';
import { circuitNetlist, isCircuit } from '../circuit.js';
import { beamParameters, isBeam } from '../beam.js';
import { checkExpr } from './expr.js';
import { hasLoneSurrogate } from '../cbor.js';
import { type Ctx, isArr, isInt, isU32, onGrid } from './context.js';

/** Slug-like lesson identifiers are stable ASCII. */
const LESSON_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
/** Structural BCP-47 check: language subtag then optional script/region/variant subtags. */
const BCP47_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;

export function checkStrings(ctx: Ctx): void {
  const { strings } = ctx.lesson;
  if (strings.length > LIMITS.maxStrings) ctx.err('LIMIT_EXCEEDED', '/strings', 'too many strings');
  const enc = new TextEncoder();
  const seen = new Set<string>();
  strings.forEach((s, i) => {
    if (typeof s !== 'string') return ctx.err('SCHEMA_INVALID', `/strings/${i}`, 'string expected');
    if (enc.encode(s).length > LIMITS.maxStringBytes) ctx.err('LIMIT_EXCEEDED', `/strings/${i}`, 'string too long');
    if (hasLoneSurrogate(s)) ctx.err('SCHEMA_INVALID', `/strings/${i}`, 'string contains a lone UTF-16 surrogate and is not valid UTF-8');
    if (seen.has(s)) ctx.err('SCHEMA_INVALID', `/strings/${i}`, 'duplicate string in dictionary');
    seen.add(s);
  });
}

/** The compiler removes unused strings; a decoded lesson carrying some is suspicious but playable. */
export function checkUnusedStrings(ctx: Ctx): void {
  ctx.lesson.strings.forEach((_, i) => {
    if (!ctx.usedStrings.has(i)) ctx.warn('SEMANTIC_INVALID', `/strings/${i}`, `string ${i} is never referenced`);
  });
}

export function checkAssets(ctx: Ctx): void {
  const { assets } = ctx.lesson;
  if (assets.length > LIMITS.maxAssets) ctx.err('LIMIT_EXCEEDED', '/assets', 'too many assets');
  const ids = new Set<number>();
  let total = 0;
  assets.forEach((a, i) => {
    const p = `/assets/${i}`;
    if (!isU32(a.id) || ids.has(a.id)) ctx.err('SCHEMA_INVALID', `${p}/id`, 'asset id must be unique u32');
    ids.add(a.id);
    if (!Object.values(AssetKind).includes(a.kind as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9)) ctx.err('SCHEMA_INVALID', `${p}/kind`, 'asset kind must be 1..9');
    if (!(a.sha256 instanceof Uint8Array) || a.sha256.length !== 32) ctx.err('SCHEMA_INVALID', `${p}/sha256`, 'sha256 must be 32 bytes');

    const cap = a.kind === AssetKind.IMAGE ? LIMITS.maxImageBytes : a.kind === AssetKind.AUDIO ? LIMITS.maxAudioBytes : a.kind === AssetKind.DEFORM ? LIMITS.maxDeformBytes : a.kind === AssetKind.CLOTH ? LIMITS.maxClothBytes : a.kind === AssetKind.COUPLING ? LIMITS.maxCouplingBytes : a.kind === AssetKind.PHYSICS ? LIMITS.maxPhysicsBytes : a.kind === AssetKind.REGIONS ? LIMITS.maxRegionsBytes : a.kind === AssetKind.PARTICLES ? LIMITS.maxParticlesBytes : LIMITS.maxModelBytes;
    if (!isInt(a.sizeBytes) || a.sizeBytes <= 0) ctx.err('SCHEMA_INVALID', `${p}/sizeBytes`, 'size must be positive');
    else if (a.sizeBytes > cap) ctx.err('LIMIT_EXCEEDED', `${p}/sizeBytes`, 'asset exceeds per-kind size limit');
    else total += a.sizeBytes;

    ctx.strRef(a.mimeStringId, `${p}/mimeStringId`);
    if (a.altStringId !== null) ctx.strRef(a.altStringId, `${p}/altStringId`);

    // Unused dimensions and time must be zero (spec 02 section 3).
    const zero = (field: 'width' | 'height' | 'durationTicks') => {
      if (a[field] !== 0) ctx.err('SCHEMA_INVALID', `${p}/${field}`, `${field} must be 0 for this asset kind`);
    };
    if (a.kind === AssetKind.IMAGE) {
      if (a.altStringId === null) ctx.err('SCHEMA_INVALID', `${p}/altStringId`, 'image requires alt text');
      if (!isInt(a.width) || !isInt(a.height) || a.width <= 0 || a.height <= 0) ctx.err('SCHEMA_INVALID', p, 'image needs positive dimensions');
      else if (a.width * a.height > LIMITS.maxImagePixels) ctx.err('LIMIT_EXCEEDED', p, 'image exceeds 16 megapixels');
      zero('durationTicks');
    } else if (a.kind === AssetKind.AUDIO) {
      if (!isInt(a.durationTicks) || a.durationTicks <= 0) ctx.err('SCHEMA_INVALID', `${p}/durationTicks`, 'audio needs positive duration');
      zero('width'); zero('height');
    } else if (a.kind === AssetKind.MODEL) {
      zero('width'); zero('height'); zero('durationTicks');
    } else if (a.kind === AssetKind.REGIONS) {
      // ADR 0100: one region declaration per lesson; its contents are bounds-checked by the optional region module.
      zero('width'); zero('height'); zero('durationTicks');
      if (assets.findIndex((x) => x.kind === AssetKind.REGIONS) !== i) ctx.err('SCHEMA_INVALID', p, 'a lesson holds at most one region declaration');
    } else if (a.kind === AssetKind.PARTICLES) {
      // ADR 0102: contents are bounds-checked by the optional particle module.
      zero('width'); zero('height'); zero('durationTicks');
    } else if (a.kind === AssetKind.COUPLING) {
      // ADR 0104: one coupled world per lesson; durationTicks is how long it runs (1..100 ticks = 10 s, the replay bound).
      if (!isInt(a.durationTicks) || a.durationTicks <= 0 || a.durationTicks > 100) ctx.err('SCHEMA_INVALID', `${p}/durationTicks`, 'a coupled world runs 1..100 ticks');
      zero('width'); zero('height');
      if (assets.findIndex((x) => x.kind === AssetKind.COUPLING) !== i) ctx.err('SCHEMA_INVALID', p, 'a lesson holds at most one coupling declaration');
    } else if (a.kind === AssetKind.PHYSICS) {
      // ADR 0120: at most four physics worlds per lesson; durationTicks is how long one runs (1..600 ticks = 60 s, the replay bound).
      if (!isInt(a.durationTicks) || a.durationTicks <= 0 || a.durationTicks > 600) ctx.err('SCHEMA_INVALID', `${p}/durationTicks`, 'a physics world runs 1..600 ticks');
      zero('width'); zero('height');
      if (assets.slice(0, i).filter((x) => x.kind === AssetKind.PHYSICS).length >= 4) ctx.err('LIMIT_EXCEEDED', p, 'a lesson holds at most four physics declarations');
    } else if (a.kind === AssetKind.CLOTH) {
      // ADR 0090: alt names the mesh id the spec must carry; durationTicks is how long its scripted tracks run (1..100 ticks = 10 s).
      if (a.altStringId === null) ctx.err('SCHEMA_INVALID', `${p}/altStringId`, 'a cloth spec requires its mesh id as alt');
      if (!isInt(a.durationTicks) || a.durationTicks <= 0 || a.durationTicks > 100) ctx.err('SCHEMA_INVALID', `${p}/durationTicks`, 'a cloth spec runs 1..100 ticks');
      zero('width'); zero('height');
    } else if (a.kind === AssetKind.DEFORM) {
      // ADR 0080: alt names the mesh id the cache must carry; durationTicks is the cache length (1..100 ticks = 10 s).
      if (a.altStringId === null) ctx.err('SCHEMA_INVALID', `${p}/altStringId`, 'a deformation cache requires its mesh id as alt');
      if (!isInt(a.durationTicks) || a.durationTicks <= 0 || a.durationTicks > 100) ctx.err('SCHEMA_INVALID', `${p}/durationTicks`, 'a deformation cache is 1..100 ticks long');
      zero('width'); zero('height');
    }
  });
  if (total > LIMITS.maxTotalAssetBytes) ctx.err('LIMIT_EXCEEDED', '/assets', 'total asset size exceeds limit');
}

export function checkMetadata(ctx: Ctx): void {
  const m = ctx.lesson.metadata;
  const p = '/metadata';
  const durations = new Map(ctx.lesson.scenes.map((s) => [s.id, s.durationTicks] as const));

  if (!LESSON_ID_RE.test(m.lessonId)) ctx.err('SCHEMA_INVALID', `${p}/lessonId`, 'lessonId must be an ASCII slug');
  if (!isInt(m.revision) || m.revision < 1) ctx.err('SCHEMA_INVALID', `${p}/revision`, 'revision must be positive');
  if (!isInt(m.classLevel) || m.classLevel < 1) ctx.err('SCHEMA_INVALID', `${p}/classLevel`, 'classLevel must be positive');
  if (m.title.trim() === '') ctx.err('SCHEMA_INVALID', `${p}/title`, 'title must not be empty');
  const texts: [string, string][] = [
    ['title', m.title], ['subject', m.subject], ['chapter', m.chapter], ['division', m.division],
    ...m.objectives.map((s, i): [string, string] => [`objectives/${i}`, s]),
    ...m.sourceRefs.map((s, i): [string, string] => [`sourceRefs/${i}`, s]),
  ];
  for (const [key, text] of texts) {
    if (hasLoneSurrogate(text)) ctx.err('SCHEMA_INVALID', `${p}/${key}`, 'text contains a lone UTF-16 surrogate and is not valid UTF-8');
  }
  if (!BCP47_RE.test(m.locale)) ctx.err('SCHEMA_INVALID', `${p}/locale`, 'locale must be a BCP-47 tag');
  if (m.layout !== 0) ctx.err('SCHEMA_INVALID', `${p}/layout`, 'only layout profile 0 is defined');
  if (m.sourceRefs.length === 0) ctx.warn('SCHEMA_INVALID', `${p}/sourceRefs`, 'lesson has no source attribution');

  if (m.main.length === 0) ctx.err('SCHEMA_INVALID', `${p}/main`, 'main playlist must not be empty');
  if (new Set(m.main).size !== m.main.length) ctx.err('SCHEMA_INVALID', `${p}/main`, 'main contains duplicate scenes');
  let sum = 0;
  m.main.forEach((id, i) => {
    const d = durations.get(id);
    if (d === undefined) return ctx.err('REFERENCE_INVALID', `${p}/main/${i}`, `unknown scene ${id}`);
    sum += d;
  });
  if (sum > LIMITS.maxMainTicks) ctx.err('LIMIT_EXCEEDED', `${p}/main`, `main duration ${sum} exceeds ${LIMITS.maxMainTicks} ticks`);
  if (m.durationTicks !== sum) ctx.err('SEMANTIC_INVALID', `${p}/durationTicks`, `durationTicks ${m.durationTicks} != main sum ${sum}`);

  const caps = m.requiredCapabilities;
  caps.forEach((c, i) => {
    if (!isCapability(c)) ctx.err('UNSUPPORTED_CAPABILITY', `${p}/requiredCapabilities/${i}`, `unknown capability ${c}`);
    if (i > 0 && caps[i - 1]! >= c) ctx.err('SCHEMA_INVALID', `${p}/requiredCapabilities`, 'capabilities must be sorted and unique');
  });
  for (const c of MANDATORY_CAPABILITIES) {
    if (!caps.includes(c)) ctx.err('UNSUPPORTED_CAPABILITY', `${p}/requiredCapabilities`, `missing mandatory capability ${c}`);
  }
}

/** Declared capabilities must cover actual use; over-declaring needlessly locks out runtimes. */
export function checkCapabilityUse(ctx: Ctx, derived: readonly string[]): void {
  const declared = ctx.lesson.metadata.requiredCapabilities;
  for (const c of derived) {
    if (!declared.includes(c)) ctx.err('UNSUPPORTED_CAPABILITY', '/metadata/requiredCapabilities', `lesson uses ${c} but does not declare it`);
  }
  for (const c of declared) {
    if (isCapability(c) && !derived.includes(c) && !OPTIONAL_CAPABILITIES.includes(c)) {
      ctx.warn('UNSUPPORTED_CAPABILITY', '/metadata/requiredCapabilities', `capability ${c} is declared but never used`);
    }
  }
}

export function checkQuestions(ctx: Ctx): void {
  const { questions, strings } = ctx.lesson;
  if (questions.length > LIMITS.maxQuestions) ctx.err('LIMIT_EXCEEDED', '/questions', 'too many questions');
  const ids = new Set<number>();
  questions.forEach((q, i) => {
    const p = `/questions/${i}`;
    if (!isU32(q.id) || ids.has(q.id)) ctx.err('SCHEMA_INVALID', `${p}/id`, 'question id must be unique');
    ids.add(q.id);
    ctx.strRef(q.promptStringId, `${p}/promptStringId`);
    ctx.strRef(q.explanationStringId, `${p}/explanationStringId`);
    ctx.strRef(q.conceptStringId, `${p}/conceptStringId`);
    if (strings[q.explanationStringId]?.trim() === '') ctx.err('SCHEMA_INVALID', `${p}/explanationStringId`, 'explanation must not be empty');
    q.optionStringIds.forEach((o, j) => ctx.strRef(o, `${p}/optionStringIds/${j}`));

    const n = q.optionStringIds.length;
    const c = q.correct;
    switch (q.kind) {
      case QuestionKind.MCQ:
      case QuestionKind.MULTI_SELECT:
        if (n < 2 || n > 6) ctx.err('SCHEMA_INVALID', `${p}/optionStringIds`, 'needs 2..6 options');
        if (q.kind === QuestionKind.MCQ) {
          if (!isInt(c) || c < 0 || c >= n) ctx.err('SCHEMA_INVALID', `${p}/correct`, 'correct option index out of range');
        } else {
          const ok = isArr(c) && c.length > 0
            && c.every((x, k) => isInt(x) && x >= 0 && x < n && (k === 0 || (c[k - 1] as number) < x));
          if (!ok) ctx.err('SCHEMA_INVALID', `${p}/correct`, 'multiple-select answers must be sorted unique indices in range');
        }
        break;
      case QuestionKind.NUMERIC:
        if (n !== 0) ctx.err('SCHEMA_INVALID', `${p}/optionStringIds`, 'numeric question has no options');
        if (!isArr(c) || c.length !== 2 || !isInt(c[0]) || !isInt(c[1]) || c[1] < 0) {
          ctx.err('SCHEMA_INVALID', `${p}/correct`, 'numeric answer must be [expectedMilli, toleranceMilli>=0]');
        }
        break;
      default:
        ctx.err('SCHEMA_INVALID', `${p}/kind`, 'unknown question kind');
    }
  });
}

export function checkSimulations(ctx: Ctx): void {
  const { simulations } = ctx.lesson;
  for (const template of [SimTemplate.SPRING_HARMONIC, SimTemplate.PENDULUM_SMALL_ANGLE, SimTemplate.BRAKING, SimTemplate.BOUNCING_BALL]) {
    if (simulations.filter((s) => s.templateId === template).length > 1) ctx.err('LIMIT_EXCEEDED', '/simulations', `Only one physics simulation of template ${template} is supported per lesson`);
  }
  if (simulations.filter((s) => isCircuit(s.templateId)).length > 1) ctx.err('LIMIT_EXCEEDED', '/simulations', 'Only one circuit is supported per lesson');
  if (simulations.filter((s) => isBeam(s.templateId)).length > 1) ctx.err('LIMIT_EXCEEDED', '/simulations', 'Only one beam is supported per lesson');
  if (simulations.filter((s) => s.templateId === SimTemplate.PROJECTILE).length > 1) ctx.err('LIMIT_EXCEEDED', '/simulations', 'Only one projectile is supported per lesson');
  if (simulations.length > LIMITS.maxSimulations) ctx.err('LIMIT_EXCEEDED', '/simulations', 'too many simulations');
  const ids = new Set<number>();
  simulations.forEach((s, i) => {
    const p = `/simulations/${i}`;
    if (!isU32(s.id) || ids.has(s.id)) ctx.err('SCHEMA_INVALID', `${p}/id`, 'simulation id must be unique');
    ids.add(s.id);
    if (!isInt(s.templateId) || !Object.values(SimTemplate).includes(s.templateId as typeof SimTemplate[keyof typeof SimTemplate])) ctx.err('SCHEMA_INVALID', `${p}/templateId`, 'template must be 1..10, 15 or 18');
    if (isContactMotion(s.templateId)) {
      try { contactParameters(s); }
      catch (error) { ctx.err('SEMANTIC_INVALID', p, error instanceof Error ? error.message : 'Invalid contact motion'); }
    }
    if (isBeam(s.templateId)) {
      try { beamParameters(s); }
      catch (error) { ctx.err('SEMANTIC_INVALID', p, error instanceof Error ? error.message : 'Invalid beam'); }
    }
    if (isCircuit(s.templateId)) {
      try { circuitNetlist(s); }
      catch (error) { ctx.err('SEMANTIC_INVALID', p, error instanceof Error ? error.message : 'Invalid circuit'); }
    }
    if (isOscillation(s.templateId)) {
      try { oscillationParameters(s); }
      catch (error) { ctx.err('SEMANTIC_INVALID', p, error instanceof Error ? error.message : 'Invalid oscillation'); }
    }
    if (s.templateId === SimTemplate.PROJECTILE) {
      try { projectileParameters(s); }
      catch (error) { ctx.err('SEMANTIC_INVALID', p, error instanceof Error ? error.message : 'Invalid projectile'); }
    }
    ctx.strRef(s.descriptionStringId, `${p}/descriptionStringId`);
    if (s.variables.length > LIMITS.maxSimVariables) ctx.err('LIMIT_EXCEEDED', `${p}/variables`, 'too many variables');
    if (s.bindings.length > LIMITS.maxSimBindings) ctx.err('LIMIT_EXCEEDED', `${p}/bindings`, 'too many bindings');

    const vids = new Set<number>();
    s.variables.forEach((v, j) => {
      const vp = `${p}/variables/${j}`;
      if (!isU32(v.varId) || vids.has(v.varId)) ctx.err('SCHEMA_INVALID', `${vp}/varId`, 'variable id must be unique');
      vids.add(v.varId);
      ctx.strRef(v.nameStringId, `${vp}/nameStringId`);
      const ok = [v.minMilli, v.maxMilli, v.stepMilli, v.initialMilli].every(isInt);
      if (!ok || v.stepMilli <= 0 || v.minMilli > v.maxMilli) return ctx.err('SCHEMA_INVALID', vp, 'invalid variable range or step');
      if (v.initialMilli < v.minMilli || v.initialMilli > v.maxMilli) ctx.err('SCHEMA_INVALID', `${vp}/initialMilli`, 'initial outside range');
      else if (!onGrid(v.initialMilli, v.minMilli, v.stepMilli)) ctx.err('SCHEMA_INVALID', `${vp}/initialMilli`, 'initial not aligned to step grid');
    });

    s.bindings.forEach((b, j) => {
      const bp = `${p}/bindings/${j}`;
      if (!isInt(b.propertyId) || b.propertyId < 1 || b.propertyId > 13) ctx.err('SCHEMA_INVALID', `${bp}/propertyId`, 'bindable property must be 1..13');
      checkExpr(ctx, b.expr, vids, `${bp}/expr`, true);
    });
  });
}

/** Every simulation must be activated in exactly one scene (spec 02 section 3). */
export function checkSimulationUse(ctx: Ctx): void {
  ctx.lesson.simulations.forEach((s, i) => {
    const n = ctx.simActivations.get(s.id) ?? 0;
    if (n !== 1) ctx.err('SEMANTIC_INVALID', `/simulations/${i}`, `simulation ${s.id} must be activated in exactly one scene (found ${n})`);
  });
}

/**
 * Narration cues (spec 02 section 3): unique ids, within their scene, no overlap, and in
 * order — ids ascending and, within each scene, start ticks ascending — so one set of cues
 * has exactly one canonical encoding (spec 02 section 7: "reject ... out-of-order cues").
 */
export function checkNarration(ctx: Ctx): void {
  const { narration, scenes } = ctx.lesson;
  if (narration.length > LIMITS.maxNarrationCues) ctx.err('LIMIT_EXCEEDED', '/narration', 'too many narration cues');
  const durations = new Map(scenes.map((s) => [s.id, s.durationTicks] as const));
  const ids = new Set<number>();
  const byScene = new Map<number, IrNarration[]>();
  let prevCueId = -1;
  let orderReported = false;

  narration.forEach((n, i) => {
    const p = `/narration/${i}`;
    if (!isU32(n.cueId) || ids.has(n.cueId)) ctx.err('SCHEMA_INVALID', `${p}/cueId`, 'cue id must be unique');
    ids.add(n.cueId);
    const lastInScene = byScene.get(n.sceneId)?.at(-1);
    if (!orderReported && (n.cueId <= prevCueId || (lastInScene !== undefined && n.startTick <= lastInScene.startTick))) {
      orderReported = true;
      ctx.err('SCHEMA_INVALID', p, 'narration cues out of order: ids and per-scene start ticks must ascend');
    }
    prevCueId = Math.max(prevCueId, n.cueId);
    const sceneDuration = durations.get(n.sceneId);
    if (sceneDuration === undefined) return ctx.err('REFERENCE_INVALID', `${p}/sceneId`, 'unknown scene');
    ctx.strRef(n.textStringId, `${p}/textStringId`);
    if (!isInt(n.startTick) || n.startTick < 0 || !isInt(n.durationTicks) || n.durationTicks < 1 || n.startTick + n.durationTicks > sceneDuration) {
      ctx.err('SCHEMA_INVALID', p, 'cue must lie within its scene');
    }
    if (n.audioAssetId === null) {
      if (n.offsetTicks !== 0) ctx.err('SCHEMA_INVALID', `${p}/offsetTicks`, 'TTS-only cue needs offset 0');
    } else {
      const a = ctx.asset(n.audioAssetId);
      if (!a || a.kind !== AssetKind.AUDIO) ctx.err('REFERENCE_INVALID', `${p}/audioAssetId`, 'audio asset not found');
      // One tick of measured rounding tolerance is allowed against the recording's length.
      else if (!isInt(n.offsetTicks) || n.offsetTicks < 0 || n.offsetTicks + n.durationTicks > a.durationTicks + 1) {
        ctx.err('SCHEMA_INVALID', `${p}/offsetTicks`, 'cue exceeds recorded audio duration');
      }
    }
    const list = byScene.get(n.sceneId) ?? [];
    list.push(n);
    byScene.set(n.sceneId, list);
  });

  for (const [sceneId, list] of byScene) {
    const sorted = [...list].sort((a, b) => a.startTick - b.startTick);
    // Report overlap once per scene: a flood of overlapping cues is one problem, not thousands.
    const overlaps = sorted.some((c, i) => i > 0 && c.startTick < sorted[i - 1]!.startTick + sorted[i - 1]!.durationTicks);
    if (overlaps) ctx.err('SEMANTIC_INVALID', '/narration', `overlapping cues in scene ${sceneId}`);
  }
}
