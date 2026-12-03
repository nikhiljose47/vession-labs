import { describe, expect, it } from 'vitest';
import { checkCompatibility, PROTOCOL_SUPPORT } from '@vession/protocol';
import { decodeLessonStrict, encodeLesson } from '@vession/codec';
import { compile, compileSemantic } from '../src/index.js';

const source = [
  'VSI/1',
  'L {"title":"Wire test","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}',
  'S {"id":"scene","dur":10}',
  'O {"id":"box","kind":"BOX","p":{"size":[1,1,1]}}',
  'T {"id":"box","op":"move","start":1,"dur":2,"p":{"to":[1,0,0]}}',
  'B {"id":"box","text":"Box","start":0,"dur":5}', 'E', 'END',
].join('\n');

describe('spatial wire compatibility', () => {
  const compiled = compileSemantic(source);
  it('round-trips spatial records to identical canonical bytes', () => {
    expect(compiled.ok).toBe(true);
    const lesson = decodeLessonStrict(compiled.bytes!);
    expect(encodeLesson(lesson)).toEqual(compiled.bytes);
  });
  it('is refused by a runtime without the spatial capability', () => {
    const older = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter(c => c !== 'spatial3d') };
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: compiled.lesson!.metadata.requiredCapabilities }, older))
      .toMatchObject({ ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: ['spatial3d'] });
  });
  it('rejects invalid native geometry through the protocol validator', () => {
    const canonical = JSON.parse(JSON.stringify(compiled.source));
    const object = canonical.scenes[0].events.find((e: { op: string }) => e.op === 'SPATIAL_OBJECT');
    object.params = [-1, 1000000, 1000000];
    const invalid = compile(JSON.stringify(canonical));
    expect(invalid.bytes).toBeUndefined();
    expect(invalid.diagnostics.some(d => d.severity === 'error')).toBe(true);
  });
  it.each([
    ['SPATIAL_CAMERA', (e: Record<string, unknown>) => { e.eye = e.lookAt; }],
    ['SPATIAL_CAMERA', (e: Record<string, unknown>) => { e.lens = 1; }],
    ['SPATIAL_OBJECT', (e: Record<string, unknown>) => { e.version = 2; }],
    ['SPATIAL_OBJECT', (e: Record<string, unknown>) => { e.parent = 'missing'; }],
    ['SPATIAL_TRACK', (e: Record<string, unknown>) => { e.duration = 200; }],
    ['SPATIAL_TRACK', (e: Record<string, unknown>) => { e.track = 'SPIN'; e.params = [0, 0, 0, 1000]; }],
    ['SPATIAL_LABEL', (e: Record<string, unknown>) => { e.duration = 200; }],
    ['SPATIAL_LABEL', (e: Record<string, unknown>) => { e.text = 'x'.repeat(257); }],
  ])('rejects invalid %s data in canonical source', (op, mutate) => {
    const canonical = JSON.parse(JSON.stringify(compiled.source));
    const event = canonical.scenes[0].events.find((e: { op: string }) => e.op === op);
    mutate(event);
    const result = compile(JSON.stringify(canonical));
    expect(result.bytes).toBeUndefined();
    expect(result.diagnostics.some(d => d.severity === 'error')).toBe(true);
  });
  it('rejects selecting a group even in native canonical source', () => {
    const withSelection = compileSemantic(source.replace('\nE\nEND', '\nI {"id":"box","op":"SELECT"}\nE\nEND'));
    expect(withSelection.ok).toBe(true);
    const canonical = JSON.parse(JSON.stringify(withSelection.source));
    const object = canonical.scenes[0].events.find((e: { op: string }) => e.op === 'SPATIAL_OBJECT');
    object.generator = 'GROUP'; object.params = [];
    const result = compile(JSON.stringify(canonical));
    expect(result.bytes).toBeUndefined();
    expect(result.diagnostics.some(d => d.message.includes('group has no surface'))).toBe(true);
  });
});
