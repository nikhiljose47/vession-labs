import type { Diagnostic } from '@vession/protocol';
import { OP_FIELD_KEYS } from './fields.js';
import type { SourceMap } from './lower.js';

/** IR record field names -> source field names, where they differ. */
const QUESTION_KEYS: Readonly<Record<string, string>> = {
  promptStringId: 'prompt', optionStringIds: 'options', explanationStringId: 'explanation', conceptStringId: 'concept',
};
const ASSET_KEYS: Readonly<Record<string, string>> = { mimeStringId: 'mime', altStringId: 'alt' };
const NARRATION_KEYS: Readonly<Record<string, string>> = {
  cueId: 'id', sceneId: 'scene', textStringId: 'text', audioAssetId: 'audio',
};
/** Simulation variables and bindings are positional tuples in source. */
const VARIABLE_INDEX: Readonly<Record<string, number>> = {
  varId: 0, nameStringId: 1, minMilli: 2, maxMilli: 3, stepMilli: 4, initialMilli: 5,
};
const BINDING_INDEX: Readonly<Record<string, number>> = { objectId: 0, propertyId: 1, expr: 2 };
/** SCENE_INIT fields come from the scene's title and view; layoutProfile has no source. */
const SCENE_INIT_KEYS: readonly string[] = ['title', '', 'view/0', 'view/1'];

const join = (...parts: (string | number | undefined)[]): string =>
  `/${parts.filter((p) => p !== undefined && p !== '').join('/')}`;

/**
 * Translate a protocol diagnostic path (IR shape) into a JSON pointer into the source, e.g.
 * `/scenes/0/events/4/fields/4/2` -> `/scenes/0/events/3/geom/2`. Unknown shapes fall back
 * to the closest known ancestor rather than a misleading location.
 */
export function toSourcePath(irPath: string, map: SourceMap): string {
  if (!irPath.startsWith('/')) return irPath; // '' or '@offset'
  const [section, index, key, ...rest] = irPath.slice(1).split('/');
  const i = Number(index);

  switch (section) {
    case 'scenes':
      return scenePath(i, key, rest, map);
    case 'questions':
      return join('questions', index, key === undefined ? undefined : (QUESTION_KEYS[key] ?? key), ...rest);
    case 'assets':
      return join('assets', map.assetSource[i] ?? index, key === undefined ? undefined : (ASSET_KEYS[key] ?? key), ...rest);
    case 'simulations': {
      if (key === 'variables' || key === 'bindings') {
        const [j, field, ...tail] = rest;
        const table = key === 'variables' ? VARIABLE_INDEX : BINDING_INDEX;
        return join('simulations', index, key, j, field === undefined ? undefined : table[field], ...tail);
      }
      return join('simulations', index, key === 'descriptionStringId' ? 'description' : key, ...rest);
    }
    case 'narration':
      return join('narration', index, key === undefined ? undefined : (NARRATION_KEYS[key] ?? key), ...rest);
    case 'metadata':
      // durationTicks and main are derived from the source's top-level main playlist.
      if (index === 'main') return join('main', key, ...rest);
      if (index === 'durationTicks') return '/main';
      if (index === 'requiredCapabilities') return '/metadata';
      return join('metadata', index, key, ...rest);
    case 'strings':
      return map.stringFirstUse[i] ?? '/';
    default:
      return irPath;
  }
}

function scenePath(i: number, key: string | undefined, rest: string[], map: SourceMap): string {
  if (key !== 'events') return join('scenes', i, key, ...rest);
  const [eventIndex, part, fieldIndex, ...tail] = rest;
  const k = Number(eventIndex);
  if (eventIndex === undefined || Number.isNaN(k)) return join('scenes', i, 'events');

  if (k === 0) { // generated SCENE_INIT
    const field = part === 'fields' && fieldIndex !== undefined ? SCENE_INIT_KEYS[Number(fieldIndex)] : undefined;
    return join('scenes', i, field);
  }

  const base = join('scenes', i, 'events', k - 1);
  if (part === 'fields') {
    const opcode = map.eventOps[i]?.[k];
    const name = opcode === undefined || fieldIndex === undefined ? undefined : OP_FIELD_KEYS[opcode]?.[Number(fieldIndex)];
    if (name === undefined) return base;
    // Style values are positional by flag bit; the source names them, so point at the style object.
    if (name === 'style') return `${base}/style`;
    return join('scenes', i, 'events', k - 1, name, ...tail);
  }
  if (part === 'opcode') return `${base}/op`;
  if (part === 'tick') return `${base}/tick`;
  if (part === 'bindings') {
    // A binding checked at SIM_START: point at the binding's object slug in the simulation record.
    const sim = map.simStartSource.get(`${i}:${k}`);
    return sim === undefined ? `${base}/sim` : join('simulations', sim, 'bindings', fieldIndex, 0);
  }
  return base;
}

/**
 * Map protocol diagnostics to source paths and drop any that land at or under a location
 * already reported by an earlier stage, so one mistake produces one error, not a cascade.
 */
export function mapDiagnostics(protocol: readonly Diagnostic[], map: SourceMap, earlier: readonly Diagnostic[]): Diagnostic[] {
  const reported = earlier.filter((d) => d.severity === 'error').map((d) => d.path);
  return protocol
    .map((d) => ({ ...d, path: toSourcePath(d.path, map) }))
    .filter((d) => !reported.some((p) => d.path === p || d.path.startsWith(`${p}/`)));
}
