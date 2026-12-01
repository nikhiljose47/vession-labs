import { MANDATORY_CAPABILITIES } from '../capabilities.js';
import type { IrLesson } from '../ir.js';
import { AssetKind, InteractionFlag, InteractionMode, ObjectType } from '../objects.js';
import { Op } from '../opcodes.js';
import { isArr } from './context.js';

/** Derive the required capability list from what the lesson actually uses (spec 02 section 8). */
export function deriveCapabilities(lesson: IrLesson): string[] {
  const caps = new Set<string>(MANDATORY_CAPABILITIES);
  if (lesson.questions.length > 0) caps.add('assessment');
  for (const a of lesson.assets) {
    if (a.kind === AssetKind.IMAGE) caps.add('images');
    if (a.kind === AssetKind.MODEL) caps.add('model3d');
  }
  if (lesson.narration.some((n) => n.audioAssetId !== null)) caps.add('audio-recorded');

  for (const scene of lesson.scenes) {
    for (const e of scene.events) {
      switch (e.opcode) {
        case Op.ADD: {
          const type = e.fields[1];
          if (type === ObjectType.FORMULA) caps.add('math');
          if (type === ObjectType.IMAGE) caps.add('images');
          if (type === ObjectType.GRAPH) caps.add('graph');
          if (type === ObjectType.PRIMITIVE_3D) {
            caps.add('primitive3d');
            const geom = e.fields[4];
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
