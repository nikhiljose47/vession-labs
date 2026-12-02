import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AREAS, areaById, areaSection } from '../areas.js';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const html = readFileSync(join(ROOT, 'apps/console/index.html'), 'utf8');
const js = readFileSync(join(ROOT, 'apps/console/console.js'), 'utf8');

describe('area presets', () => {
  it('have unique ids and every named drawing is a real catalog directory', () => {
    expect(new Set(AREAS.map((a) => a.id)).size).toBe(AREAS.length);
    const real = new Set(readdirSync(join(ROOT, 'lessons/catalog'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
    for (const a of AREAS) for (const id of a.drawings) expect(real.has(id), `${a.id}: ${id}`).toBe(true);
  });
  it('writes a section only for a known area and ends with the IMPLEMENTED rule', () => {
    expect(areaSection('')).toBe('');
    expect(areaSection('nope')).toBe('');
    expect(areaSection('medical')).toContain('Area guidance: Medical');
    expect(areaSection('electrical')).toContain('circuit1');
    expect(areaById('civil').sim).toMatch(/No structural-analysis engine/);
    expect(areaSection('maths')).toMatch(/IMPLEMENTED/);
  });
  it('the page has the chooser and the complete prompt reads objectives, plan, chapter and feedback', () => {
    expect(html).toMatch(/id="kit-area"/);
    for (const id of ['canon-objectives', 'canon-plan', 'canon-chapter', 'canon-feedback']) expect(js).toContain(`$('${id}')`);
  });
});
