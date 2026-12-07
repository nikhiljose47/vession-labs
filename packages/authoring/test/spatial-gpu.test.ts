import { describe, expect, it } from 'vitest';
import { decodeLessonStrict, encodeLesson } from '@vession/codec';
import { Op, SpatialMaterial } from '@vession/protocol';
import { applyEvent, createSceneState } from '@vession/runtime';
import { sampleSpatial } from '@vession/runtime/spatial';
import { compile, compileSemantic } from '../src/index.js';

const head = [
  'VSI/1',
  'L {"title":"GPU test","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}',
];
const doc = (...body: string[]): string => [...head, ...body, 'END'].join('\n');
const SHA = 'a'.repeat(64);

describe('SPATIAL_MATERIAL (GPU adapter colour and finish)', () => {
  const text = doc('S {"id":"s","dur":5}',
    'O {"id":"gear","kind":"GEAR","p":{"teeth":12,"module":0.05,"depth":0.1},"mat":{"preset":"METAL","color":"#B0b7c3","rough":0.3}}',
    'O {"id":"plain","kind":"BOX","p":{"size":[1,1,1]},"pos":[2,0,0]}', 'E');
  const result = compileSemantic(text);

  it('compiles, requires only the existing capability and round-trips byte for byte', () => {
    expect(result.ok).toBe(true);
    expect(result.lesson!.metadata.requiredCapabilities).toContain('spatial3d');
    expect(encodeLesson(decodeLessonStrict(result.bytes!))).toEqual(result.bytes);
  });

  it('writes one material event, tick 0, after its object, with preset defaults filled in permille', () => {
    const events = result.lesson!.scenes[0]!.events;
    const materials = events.filter(e => e.opcode === Op.SPATIAL_MATERIAL);
    expect(materials).toHaveLength(1);
    expect(materials[0]).toMatchObject({ tick: 0, fields: [1, SpatialMaterial.METAL, 0xb0b7c3, [300, 1000, 1000]] });
    expect(events.indexOf(materials[0]!)).toBeGreaterThan(events.findIndex(e => e.opcode === Op.SPATIAL_OBJECT));
  });

  it('reaches the evaluator frame; an object without a material has none', () => {
    const lesson = decodeLessonStrict(result.bytes!);
    const scene = lesson.scenes[0]!;
    const state = createSceneState(scene);
    for (const e of scene.events) applyEvent(state, e, { lesson });
    const frame = sampleSpatial(state.spatial!, 0);
    expect(frame.objects[0]!.material).toEqual({ preset: SpatialMaterial.METAL, rgb: 0xb0b7c3, roughness: 300, metalness: 1000, opacity: 1000 });
    expect(frame.objects[1]!.material).toBeUndefined();
  });

  it.each([
    ['an unknown preset', '{"preset":"CHROME","color":"#ffffff"}'],
    ['a bad colour', '{"preset":"METAL","color":"red"}'],
    ['an unknown key', '{"preset":"METAL","color":"#ffffff","shiny":1}'],
    ['roughness above 1', '{"preset":"METAL","color":"#ffffff","rough":2}'],
    ['opacity below the floor', '{"preset":"GLASS","color":"#ffffff","opacity":0}'],
    ['a non-object', '"METAL"'],
  ])('refuses %s with a line-numbered error', (_name, mat) => {
    const bad = compileSemantic(doc('S {"id":"s","dur":5}', `O {"id":"a","kind":"BOX","p":{"size":[1,1,1]},"mat":${mat}}`, 'E'));
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics.find(d => d.severity === 'error')?.path).toBe('line 4');
  });

  it('is rejected by the protocol validator on a group, twice on one object, or with a bad value', () => {
    const base = JSON.parse(JSON.stringify(result.source));
    const events = base.scenes[0].events as Record<string, unknown>[];
    const material = events.find(e => e.op === 'SPATIAL_MATERIAL')!;
    const mutate = (change: (events: Record<string, unknown>[]) => void): boolean => {
      const copy = JSON.parse(JSON.stringify(base));
      change(copy.scenes[0].events);
      return compile(JSON.stringify(copy)).diagnostics.some(d => d.severity === 'error');
    };
    expect(mutate(list => { list.push({ ...material }); })).toBe(true); // one material per object
    expect(mutate(list => { (list.find(e => e.op === 'SPATIAL_MATERIAL') as Record<string, unknown>).rgb = 0x1000000; })).toBe(true);
    expect(mutate(list => { (list.find(e => e.op === 'SPATIAL_MATERIAL') as Record<string, unknown>).finish = [0, 0, 10]; })).toBe(true);
    expect(mutate(list => { (list.find(e => e.op === 'SPATIAL_OBJECT') as Record<string, unknown>).generator = 'GROUP'; (list.find(e => e.op === 'SPATIAL_OBJECT') as Record<string, unknown>).params = []; })).toBe(true);
  });
});

describe('MODEL objects and A records (bounded GLB assets)', () => {
  const good = doc(`A {"id":"m","sha256":"${SHA}","bytes":1000}`, 'S {"id":"s","dur":5}',
    'O {"id":"part","kind":"MODEL","p":{"asset":"m","fit":1.5,"tris":700}}', 'E');

  it('compiles a lesson that places a declared model asset as a kind-3 asset with a mime type', () => {
    const r = compileSemantic(good);
    expect(r.ok).toBe(true);
    expect(r.lesson!.assets).toHaveLength(1);
    expect(r.lesson!.assets[0]).toMatchObject({ id: 1, kind: 3, sizeBytes: 1000 });
    expect(r.lesson!.metadata.requiredCapabilities).toEqual(expect.arrayContaining(['spatial3d', 'model3d']));
    expect(r.lesson!.scenes[0]!.events.find(e => e.opcode === Op.SPATIAL_OBJECT)!.fields[3]).toEqual([1, 1_500_000, 700]);
  });

  it.each([
    ['an asset no A record declares', doc('S {"id":"s","dur":5}', 'O {"id":"p","kind":"MODEL","p":{"asset":"nope","fit":1,"tris":10}}', 'E'), 'line 4'],
    ['an A record after a scene', doc('S {"id":"s","dur":5}', `A {"id":"m","sha256":"${SHA}","bytes":10}`, 'E'), 'line 4'],
    ['a malformed hash', doc('A {"id":"m","sha256":"XYZ","bytes":10}', 'S {"id":"s","dur":5}', 'E'), 'line 3'],
    ['a model over the 5 MB limit', doc(`A {"id":"m","sha256":"${SHA}","bytes":5000001}`, 'S {"id":"s","dur":5}', 'E'), 'line 3'],
    ['a duplicate asset id', doc(`A {"id":"m","sha256":"${SHA}","bytes":10}`, `A {"id":"m","sha256":"${'b'.repeat(64)}","bytes":10}`, 'S {"id":"s","dur":5}', 'E'), 'line 4'],
    ['an extra key on MODEL', doc(`A {"id":"m","sha256":"${SHA}","bytes":10}`, 'S {"id":"s","dur":5}', 'O {"id":"p","kind":"MODEL","p":{"asset":"m","fit":1,"tris":10,"url":"https://example.com/x.glb"}}', 'E'), 'line 5'],
  ])('refuses %s', (_name, text, line) => {
    const r = compileSemantic(text);
    expect(r.ok).toBe(false);
    expect(r.diagnostics.find(d => d.severity === 'error')?.path).toBe(line);
  });

  it('charges the declared triangle count against the scene budget', () => {
    const r = compileSemantic(doc(`A {"id":"m","sha256":"${SHA}","bytes":10}`, 'S {"id":"s","dur":5}',
      'O {"id":"a","kind":"MODEL","p":{"asset":"m","fit":1,"tris":7000}}', 'O {"id":"b","kind":"MODEL","p":{"asset":"m","fit":1,"tris":7000}}', 'E'));
    expect(r.ok).toBe(false);
    expect(r.diagnostics.some(d => d.code === 'LIMIT_EXCEEDED')).toBe(true);
  });
});
