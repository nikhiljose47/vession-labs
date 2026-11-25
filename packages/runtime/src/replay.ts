import { VessionError, type IrLesson, type IrScene } from '@vession/protocol';
import { applyEvent, createSceneState, type ReducerContext } from './reducer.js';
import type { SceneObject, SceneState } from './state.js';

export function findScene(lesson: IrLesson, sceneId: number): IrScene {
  const scene = lesson.scenes.find((s) => s.id === sceneId);
  if (!scene) throw new VessionError('REFERENCE_INVALID', '', `scene ${sceneId} does not exist`);
  return scene;
}

/**
 * Bring `state` forward to `tick`, applying every not-yet-applied event with `event.tick <= tick`
 * in stream order (spec 05 section 1: execute all events whose tick is at or before the current
 * one). Time only moves forward here; going back means starting from an earlier snapshot.
 */
export function advance(state: SceneState, scene: IrScene, tick: number, ctx: ReducerContext): SceneState {
  if (scene.id !== state.sceneId) throw new VessionError('SEMANTIC_INVALID', '', `state belongs to scene ${state.sceneId}, not ${scene.id}`);
  if (tick < state.tick) throw new VessionError('SEMANTIC_INVALID', '', `cannot advance backwards from tick ${state.tick} to ${tick}`);
  const events = scene.events;
  while (state.nextEvent < events.length && events[state.nextEvent]!.tick <= tick) {
    applyEvent(state, events[state.nextEvent]!, ctx);
    state.nextEvent++;
  }
  state.tick = tick;
  return state;
}

/** The state of a scene at a tick, replayed from the scene's start. Scenes never share state. */
export function stateAtTick(lesson: IrLesson, sceneId: number, tick: number): SceneState {
  const scene = findScene(lesson, sceneId);
  return advance(createSceneState(scene), scene, tick, { lesson });
}

/**
 * Children of `parentId` (0 = root) in drawing order: by layer, then creation order
 * (spec 02 section 4: "Layer signed small int, creation order breaks ties").
 */
export function drawOrder(state: SceneState, parentId = 0): SceneObject[] {
  const ids = parentId === 0 ? state.rootIds : (state.objects.get(parentId)?.children ?? []);
  return ids.map((id) => state.objects.get(id)!).sort((a, b) => a.layer - b.layer || a.order - b.order);
}
