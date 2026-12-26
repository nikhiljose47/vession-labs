import { MANDATORY_CAPABILITIES } from '../capabilities.js';
import type { CborValue } from '../cbor.js';
import type { IrLesson } from '../ir.js';
import { LIMITS } from '../limits.js';
import { AnimProperty, AssetKind, CLOTH2_MIME, InteractionFlag, InteractionMode, KTX2_MIMES, PARTICLES2_MIME, MESHOPT_MIMES, ObjectType, SimTemplate } from '../objects.js';
import { Op } from '../opcodes.js';
import { SpatialGenerator, SpatialTrackOp } from '../spatial.js';
import { isArr } from './context.js';
import { usesScientificOps } from './expr.js';

/** Expression op 12, scene-local playback time (ADR 0036). */
const EXPR_SCENE_TIME = 12;

const readsSceneTime = (expr: CborValue): boolean =>
  isArr(expr) && (expr[0] === EXPR_SCENE_TIME || expr.some((node) => readsSceneTime(node)));

/** Derive the required capability list from what the lesson actually uses (spec 02 section 8). */
/** A MODEL version 4 object whose asset is a live spec (cloth, kind 5; particles, kind 7; coupling, kind 8; physics, kind 9) is not `deformcache1`: the capabilities load independently. */
function isClothObject(lesson: IrLesson, params: unknown): boolean {
  return Array.isArray(params) && lesson.assets.some((a) => a.id === params[0] && (a.kind === AssetKind.CLOTH || a.kind === AssetKind.PARTICLES || a.kind === AssetKind.COUPLING || a.kind === AssetKind.PHYSICS));
}

export function deriveCapabilities(lesson: IrLesson): string[] {
  const caps = new Set<string>(MANDATORY_CAPABILITIES);
  if (lesson.simulations.some((sim) => sim.templateId === SimTemplate.BRAKING)) caps.add('braking1');
  if (lesson.simulations.some((sim) => sim.templateId === SimTemplate.BOUNCING_BALL)) caps.add('bounce1');
  if (lesson.simulations.some((sim) => sim.templateId === SimTemplate.PROJECTILE)) caps.add('projectile1');
  if (lesson.simulations.some((sim) => sim.templateId === SimTemplate.SPRING_HARMONIC)) caps.add('spring1');
  if (lesson.simulations.some((sim) => sim.templateId === SimTemplate.PENDULUM_SMALL_ANGLE)) caps.add('pendulum1');
  // ADR 0048 (circuit playback): derived from actual template use, so an older runtime refuses it.
  if (lesson.simulations.some((sim) => sim.templateId === SimTemplate.CIRCUIT_DC)) caps.add('circuit1');
  if (lesson.simulations.some((sim) => sim.templateId === SimTemplate.BEAM_STATICS)) caps.add('statics1');
  if (lesson.metadata.durationTicks > LIMITS.longMainTicks) caps.add('longlesson1');
  if (lesson.questions.length > 0) caps.add('assessment');
  for (const a of lesson.assets) {
    if (a.kind === AssetKind.IMAGE) caps.add('images');
    if (a.kind === AssetKind.MODEL) caps.add('model3d');
    if (a.kind === AssetKind.MODEL) {
      const mime = lesson.strings[a.mimeStringId] ?? '';
      if (MESHOPT_MIMES.includes(mime)) caps.add('meshopt1');
      if (KTX2_MIMES.includes(mime)) caps.add('ktx2tex1');
    }
    if (a.kind === AssetKind.DEFORM) caps.add('deformcache1');
    if (a.kind === AssetKind.CLOTH) caps.add('cloth1');
    if (a.kind === AssetKind.CLOTH && lesson.strings?.[a.mimeStringId] === CLOTH2_MIME) caps.add('cloth2');
    if (a.kind === AssetKind.PARTICLES && lesson.strings?.[a.mimeStringId] === PARTICLES2_MIME) caps.add('particles2');
    if (a.kind === AssetKind.REGIONS) caps.add('regions1');
    if (a.kind === AssetKind.PARTICLES) caps.add('particles1');
    if (a.kind === AssetKind.COUPLING) caps.add('coupling1');
    if (a.kind === AssetKind.PHYSICS) caps.add('physics1');
  }
  if (lesson.narration.some((n) => n.audioAssetId !== null)) caps.add('audio-recorded');
  /*
   * `motion2` covers what a player built before B01 cannot read (ADR 0036): a binding driven by
   * scene time, which such a player would evaluate as an error and leave frozen at its baseline.
   * A simulation with no time-dependent binding declares `simulations` alone and plays anywhere.
   */
  if (lesson.simulations.some((sim) => sim.bindings.some((b) => readsSceneTime(b.expr)))) caps.add('motion2');

  // ADR 0048: exp/ln/log10 are unknown to an older evaluator, hence `expr2` (bindings and graph plots).
  if (lesson.simulations.some((sim) => sim.bindings.some((b) => usesScientificOps(b.expr)))) caps.add('expr2');

  for (const scene of lesson.scenes) {
    const groups = new Set<number>(); // capability clip2: a clip shape on a group
    const paths = new Set<number>(); // capability path2: an elliptical arc command (kind 5) in a path
    const hasArc = (geom: CborValue | undefined): boolean => isArr(geom) && isArr(geom[0]) && geom[0].some((c) => isArr(c) && c[0] === 5);
    for (const e of scene.events) {
      if (e.opcode === Op.ADD && e.fields[1] === ObjectType.GROUP && typeof e.fields[0] === 'number') groups.add(e.fields[0]);
      if (e.opcode === Op.ADD && e.fields[1] === ObjectType.PATH) { if (typeof e.fields[0] === 'number') paths.add(e.fields[0]); if (hasArc(e.fields[4])) caps.add('path2'); }
      if ((e.opcode === Op.SET_GEOM || e.opcode === Op.MORPH) && typeof e.fields[0] === 'number' && paths.has(e.fields[0]) && hasArc(e.fields[1])) caps.add('path2');
      if ((e.opcode === Op.ADD || e.opcode === Op.PATCH_STYLE) && typeof e.fields[0] === 'number' && groups.has(e.fields[0])) {
        const hasClipKey = (value: CborValue): boolean => value instanceof Map ? [...value.keys()].some((key) => key === 13) : Array.isArray(value) && value.some(hasClipKey);
        if (e.fields.some(hasClipKey)) caps.add('clip2');
      }
      if (e.opcode === Op.ADD && e.fields[1] === ObjectType.GRAPH) {
        const geom = e.fields[4];
        const series = isArr(geom) ? geom[10] : undefined;
        if (isArr(series) && series.some((s) => isArr(s) && s[0] === 2 && usesScientificOps(s[1]!))) caps.add('expr2');
      }
      if (e.opcode === Op.ADD || e.opcode === Op.PATCH_STYLE) {
        const hasVectorStyle = (value: CborValue): boolean => value instanceof Map
          ? [...value.keys()].some((key) => typeof key === 'number' && key >= 5 && key <= 12)
          : Array.isArray(value) && value.some(hasVectorStyle);
        if (e.fields.some(hasVectorStyle)) caps.add('vector2');
        // ADR 0044: a clip shape (extended key 13) is unreadable before `vector3`, so it declares it.
        const hasClipShape = (value: CborValue): boolean => value instanceof Map
          ? [...value.keys()].some((key) => key === 13 || key === 16)
          : Array.isArray(value) && value.some(hasClipShape);
        if (e.fields.some(hasClipShape)) caps.add('vector3');
        // R03: an author-set pivot (extended keys 14/15) is unreadable before `rig1`.
        const hasPivot = (value: CborValue): boolean => value instanceof Map
          ? [...value.keys()].some((key) => key === 14 || key === 15)
          : Array.isArray(value) && value.some(hasPivot);
        if (e.fields.some(hasPivot)) caps.add('rig1');
      }
      switch (e.opcode) {
        case Op.ADD: {
          const type = e.fields[1];
          if (type === ObjectType.FORMULA) caps.add('math');
          if (type === ObjectType.IMAGE) caps.add('images');
          if (type === ObjectType.GRAPH) caps.add('graph');
          if (type === ObjectType.PRIMITIVE_3D) {
            caps.add('primitive3d');
            const geom = e.fields[4];
            if (isArr(geom) && geom[4] === 8) caps.add('assemblies');
            if (isArr(geom) && geom[4] === 6) caps.add('model3d');
            /*
             * `solids2` covers everything about a solid that a player built before R2-02 cannot
             * read (ADR 0034): the render-options slot, the square pyramid, and the three-
             * dimension cuboid. A lesson that uses none of them declares only `primitive3d` and
             * still plays anywhere, so no existing lesson gains a requirement.
             */
            if (isArr(geom) && (geom.length > 6 || geom[4] === 7 || (geom[4] === 1 && isArr(geom[5]) && geom[5].length === 3))) {
              caps.add('solids2');
            }
          }
          break;
        }
        case Op.SIM_START: caps.add('simulations'); break;
        // B01-b/B01-c: an older player rejects these opcodes outright, so they join `motion2`.
        case Op.ANIMATE_REPEAT: case Op.PATH_FOLLOW: caps.add('motion2'); if (e.opcode === Op.ANIMATE_REPEAT && (e.fields[1] === AnimProperty.COLOR || e.fields[1] === AnimProperty.FILL_COLOR)) caps.add('tween2'); break;
        // A colour tween is unreadable before `tween2` (a player would reject property 6), so it declares it.
        case Op.ANIMATE: if (e.fields[1] === AnimProperty.COLOR || e.fields[1] === AnimProperty.FILL_COLOR) caps.add('tween2'); break;
        /*
         * `environment` (ADR 0038) is the gate for the particle layer. A player built before it
         * cannot decode opcode 0x21 at all, so a lesson that emits must not negotiate as playable
         * there; the manifest check refuses with UNSUPPORTED_CAPABILITY before any byte is drawn.
         */
        case Op.EMIT: caps.add('environment'); break;
        case Op.CAMERA_FOLLOW: caps.add('camera2'); break;
        // Pure 3D: an older player rejects opcodes 0x23-0x26 outright, so any one of them declares `spatial3d`.
        case Op.SPATIAL_CAMERA: case Op.SPATIAL_OBJECT: case Op.SPATIAL_TRACK: case Op.SPATIAL_LABEL: case Op.SPATIAL_MATERIAL:
        case Op.SPATIAL_ENVIRONMENT: case Op.SPATIAL_EMIT:
          caps.add('spatial3d');
          if (e.opcode === Op.SPATIAL_ENVIRONMENT) caps.add('env3d');
          if (e.opcode === Op.SPATIAL_EMIT) caps.add('particles3d');
          if (e.opcode === Op.SPATIAL_TRACK && e.fields[1] === SpatialTrackOp.ROTATE) caps.add('pose3d');
          // Camera move and focus tracks: a player with `spatial3d` alone must refuse them up front.
          if (e.opcode === Op.SPATIAL_OBJECT && e.fields[1] === SpatialGenerator.INSTANCE) caps.add('instance3d');
          if (e.opcode === Op.SPATIAL_OBJECT && e.fields[1] === SpatialGenerator.MODEL && e.fields[2] === 2) caps.add('model3dpbr');
          if (e.opcode === Op.SPATIAL_OBJECT && e.fields[1] === SpatialGenerator.MODEL && e.fields[2] === 3) caps.add('skin3d');
          if (e.opcode === Op.SPATIAL_OBJECT && e.fields[1] === SpatialGenerator.MODEL && e.fields[2] === 4 && !isClothObject(lesson, e.fields[3])) caps.add('deformcache1');
          if (e.opcode === Op.SPATIAL_TRACK) {
            // A sixth label value (anchor mode) is unreadable to a `label3d` player.
            if (e.fields[1] === SpatialTrackOp.LABEL_PLACE && isArr(e.fields[3]) && e.fields[3].length > 5) caps.add('anchor3d');
            const op = e.fields[1];
            if (op === SpatialTrackOp.CAMERA_MOVE || op === SpatialTrackOp.CAMERA_FOCUS) caps.add('camera3d');
            if (op === SpatialTrackOp.LABEL_PLACE) caps.add('label3d');
            if (op === SpatialTrackOp.CUT) caps.add('cutaway3d');
            // ADR 0069: an exact crank-slider track; a player without it would leave the piston at its baseline.
            if (op === SpatialTrackOp.CRANK) caps.add('linkage3d');
            // ADR 0081: a clip track needs a skinned model; a player without skeletal playback would show a static pose.
            if (op === SpatialTrackOp.CLIP) caps.add('skin3d');
          }
          break;
        case Op.BRANCH: caps.add('branches'); break;
        case Op.OFFER: caps.add('branches'); caps.add('branchoffer1'); break;
        case Op.FOCUS: caps.add('focus'); break;
        case Op.MORPH: caps.add('morph'); break;
        case Op.INTERACT: {
          caps.add('interaction');
          // `interaction2` covers what a player built before R2-03 cannot read (ADR 0035): a mode
          // past ROTATE_SOLID, and the FREE_ANGLE chord flag. A lesson using neither declares
          // `interaction` alone and still plays anywhere.
          const mode = e.fields[1], flags = e.fields[5];
          if ((typeof mode === 'number' && mode > InteractionMode.ROTATE_SOLID)
            || (typeof flags === 'number' && (flags & InteractionFlag.FREE_ANGLE) !== 0)) caps.add('interaction2');
          break;
        }
      }
    }
  }
  return [...caps].sort();
}
