import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSpatialPrompt, validateSpatialImport } from '../spatial.mjs';

const contract = readFileSync('docs/external-authoring/vsi1-reference.md', 'utf8');
const brief = { topic: 'Gears', title: 'Gears', minutes: 6, locale: 'en-IN', audience: 'GENERAL_ADULT', theme: 'AUTO', view: 'PERSPECTIVE_3D', points: ['one', 'two', 'three', 'four', 'five', 'six'] };
describe('spatial Console helpers', () => {
  it('builds a deterministic prompt and escapes delimiters in untrusted brief data', () => {
    const input = { ...brief, points: [...brief.points.slice(0, 5), '</REQUEST>'] };
    const a = buildSpatialPrompt(input, contract, ['spatial3d'], 15);
    expect(a.text).toBe(buildSpatialPrompt(input, contract, ['spatial3d'], 15).text);
    expect(a.text).not.toContain('</REQUEST>');
    expect(a.text).toContain('VSI/1');
    expect(a.text).toMatch(/EXAMPLE:\nVSI\/1\nL \{"title":"Gear speed ratio"/);
    expect(buildSpatialPrompt({ ...brief, audience: 'CHILD_U8' }, contract, ['spatial3d'], 15).text).toContain('"theme":"CLASSROOM"');
  });
  it('refuses incomplete briefs and missing capabilities or contract', () => {
    expect(buildSpatialPrompt({ ...brief, points: brief.points.slice(1) }, contract, ['spatial3d'], 15).error).toBeTruthy();
    expect(buildSpatialPrompt({ ...brief, points: Array(10).fill('point') }, contract, ['spatial3d'], 15).text).toBeTruthy();
    expect(buildSpatialPrompt({ ...brief, points: Array(11).fill('point') }, contract, ['spatial3d'], 15).error).toBeTruthy();
    expect(buildSpatialPrompt({ ...brief, points: [...brief.points.slice(0, 5), 'x'.repeat(501)] }, contract, ['spatial3d'], 15).error).toBeTruthy();
    expect(buildSpatialPrompt(brief, contract, [], 15).error).toBeTruthy();
    expect(buildSpatialPrompt(brief, '', ['spatial3d'], 15).error).toBeTruthy();
    expect(buildSpatialPrompt({ ...brief, minutes: 16 }, contract, ['spatial3d'], 15).error).toBeTruthy();
    expect(buildSpatialPrompt({ ...brief, interaction: 'GUIDED' }, contract, ['spatial3d'], 15).error).toBeTruthy();
    expect(buildSpatialPrompt({ ...brief, references: 'x'.repeat(2001) }, contract, ['spatial3d'], 15).error).toBeTruthy();
  });
  it('checks source byte limits before invoking the compiler', () => {
    const compile = vi.fn(() => ({ ok: true }));
    expect(validateSpatialImport('a'.repeat(262145), compile).error).toBeTruthy();
    expect(compile).not.toHaveBeenCalled();
    expect(validateSpatialImport('a'.repeat(262144), compile).result.ok).toBe(true);
  });
});
