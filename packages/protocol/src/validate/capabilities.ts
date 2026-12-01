import { MANDATORY_CAPABILITIES } from '../capabilities.js';
import type { CborValue } from '../cbor.js';
import type { IrLesson } from '../ir.js';
import { AssetKind, InteractionFlag, InteractionMode, ObjectType } from '../objects.js';
import { Op } from '../opcodes.js';
import { isArr } from './context.js';

/** Expression op 12, scene-local playback time (ADR 0036). */
const EXPR_SCENE_TIME = 12;

const readsSceneTime = (expr: CborValue): boolean =>
  isArr(expr) && (expr[0] === EXPR_SCENE_TIME || expr.some((node) => readsSceneTime(node)));

/** Derive the required capability list from what the lesson actually uses (spec 02 section 8). */
export function deriveCapabilities(lesson: IrLesson): string[] {
  const caps = new Set<string>(MANDATORY_CAPABILITIES);
  if (lesson.questions.length > 0) caps.add('assessment');
  for (const a of lesson.assets) {
    if (a.kind === AssetKind.IMAGE) caps.add('images');
    if (a.kind === AssetKind.MODEL) caps.add('model3d');
  }
  if (lesson.narration.some((n) => n.audioAssetId !== null)) caps.add('audio-recorded');
  /*
   * `motion2` covers what a player built before B01 cannot read (ADR 0036): a binding driven by
   * scene time, which such a player would evaluate as an error and leave frozen at its baseline.
   * A simulation with no time-dependent binding declares `simulations` alone and plays anywhere.
   */
  if (lesson.simulations.some((sim) => sim.bindings.some((b) => readsSceneTime(b.expr)))) caps.add('motion2');

  for (const scene of lesson.scenes) {
    for (const e of scene.events) {
      if (e.opcode === Op.ADD || e.opcode === Op.PATCH_STYLE) {
        const hasVectorStyle = (value: CborValue): boolean => value instanceof Map
          ? [...value.keys()].some((key) => typeof key === 'number' && key >= 5 && key <= 12)
          : Array.isArray(value) && value.some(hasVectorStyle);
        if (e.fields.some(hasVectorStyle)) caps.add('vector2');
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
        case Op.ANIMATE_REPEAT: case Op.PATH_FOLLOW: caps.add('motion2'); break;
        /*
         * `environment` (ADR 0038) is the gate for the particle layer. A player built before it
         * cannot decode opcode 0x21 at all, so a lesson that emits must not negotiate as playable
         * there; the manifest check refuses with UNSUPPORTED_CAPABILITY before any byte is drawn.
         */
        case Op.EMIT: caps.add('environment'); break;
        case Op.BRANCH: caps.add('branches'); break;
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
