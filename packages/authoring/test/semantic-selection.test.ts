import { describe, expect, it } from 'vitest';
import { compileSemantic } from '../src/semantic.js';

const lesson = (records: string[]): string => [
  'VSI/1',
  'L {"title":"Gears","mode":"PURE_3D","audience":"WORKING_PROFESSIONAL","theme":"TECHNICAL_CUTAWAY","lang":"en-IN","view":"PERSPECTIVE_3D"}',
  'S {"id":"gears","dur":20}', ...records, 'E', 'END',
].join('\n');

describe('VSI selection', () => {
  it('queues prompts so the controller offers them in the original record order', () => {
    const result = compileSemantic(lesson([
      'O {"id":"first","kind":"GEAR","p":{"teeth":12,"module":0.05,"depth":0.12}}',
      'O {"id":"second","kind":"GEAR","p":{"teeth":24,"module":0.05,"depth":0.12}}',
      'I {"id":"first","op":"SELECT"}', 'I {"id":"second","op":"SELECT"}',
    ]));
    expect(result.ok).toBe(true);
    const events = result.source!.scenes[0]!.events.filter(e => e.op === 'INTERACT');
    expect(events.map(e => e.object)).toEqual(['second', 'first']);
    expect(events.map(e => e.interaction)).toEqual([2, 1]);
  });

  it('rejects selecting a group, which has no surface', () => {
    const result = compileSemantic(lesson(['O {"id":"assembly","kind":"GROUP","p":{}}', 'I {"id":"assembly","op":"SELECT"}']));
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some(d => d.message.includes('group has no surface to select'))).toBe(true);
  });
});
