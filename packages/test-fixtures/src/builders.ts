import {
  hasErrors, ObjectType as T, Op, validateLesson,
  type CborValue, type Diagnostic, type IrEvent, type IrLesson, type IrScene,
} from '@vession/protocol';

/** Terse event constructor for hand-written test scenes. */
export const ev = (tick: number, opcode: number, fields: CborValue[], styleFlags?: number): IrEvent =>
  styleFlags === undefined ? { tick, opcode, fields } : { tick, opcode, fields, styleFlags };

export const sceneInit = (): IrEvent => ev(0, Op.SCENE_INIT, [0, 0, 1000, 750]);

export const circle = (tick: number, id: number, parent = 0): IrEvent =>
  ev(tick, Op.ADD, [id, T.CIRCLE, parent, 0, [500, 350, 200], []], 0);

export const line = (tick: number, id: number, parent = 0): IrEvent =>
  ev(tick, Op.ADD, [id, T.LINE, parent, 0, [0, 0, 100, 0], []], 0);

export const group = (tick: number, id: number, parent = 0, region = 0): IrEvent =>
  ev(tick, Op.ADD, [id, T.GROUP, parent, 0, [0, 0, 500, 500, region, 1000, 750], []], 0);

export const reflow = (tick: number, id: number, region: number, stringId = 1): IrEvent =>
  ev(tick, Op.ADD, [id, T.REFLOW_TEXT, 0, 0, [region, 0, stringId], []], 0);

/** A lesson whose first scene is the whole main playlist. */
export function lessonOf(scenes: IrScene[], extra: Partial<IrLesson> = {}): IrLesson {
  return {
    metadata: {
      lessonId: 'test', revision: 1, title: 'T', locale: 'en-IN', classLevel: 9, subject: 'M', chapter: 'C',
      division: 'A', durationTicks: scenes[0]!.durationTicks, main: [scenes[0]!.id],
      requiredCapabilities: ['core2d', 'responsive'], objectives: [], layout: 0, sourceRefs: ['x'],
    },
    strings: ['Title', 'hello'], scenes, questions: [], assets: [], simulations: [], narration: [], ...extra,
  };
}

/** A one-scene lesson: SCENE_INIT followed by `events`. */
export const oneScene = (events: IrEvent[], durationTicks = 100): IrLesson =>
  lessonOf([{ id: 1, durationTicks, events: [sceneInit(), ...events] }]);

export const errorsOf = (l: IrLesson): Diagnostic[] => validateLesson(l).filter((d) => d.severity === 'error');
export const warningsOf = (l: IrLesson): Diagnostic[] => validateLesson(l).filter((d) => d.severity === 'warning');
export const hasError = (l: IrLesson, re: RegExp): boolean => errorsOf(l).some((d) => re.test(d.message));
export const isValid = (l: IrLesson): boolean => !hasErrors(validateLesson(l));
