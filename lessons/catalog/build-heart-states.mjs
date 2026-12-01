import { readFile, writeFile, mkdir } from 'node:fs/promises';
const base = JSON.parse(await readFile(new URL('./heart-cross-section/entry.json', import.meta.url), 'utf8'));
const contracted = structuredClone(base.parts);
for (const part of contracted) {
  if (!['rv', 'lv'].includes(part.id) || part.kind !== 'path') continue;
  const [cx, cy] = base.labelAnchors[part.id];
  part.geom[0] = part.geom[0].map(command => command.map((n, i) => i === 0 ? n
    : Math.round((i % 2 ? cx : cy) + (n - (i % 2 ? cx : cy)) * .82)));
}
const entry = { ...base, key: 'heart-two-state', purpose: 'Two topology-compatible ventricular cavity states for a schematic contraction animation.',
  parts: base.parts, states: { relaxed: base.parts, contracted },
  simplifications: [...base.simplifications,
    'Only ventricular cavity size changes. Valve timing, wall motion and vessel deformation are not represented; this is not a complete cardiac-cycle simulation.'],
  reviewStatus: 'NOT reviewed by an anatomy expert. Render verification pending.' };
await mkdir(new URL('./heart-two-state/', import.meta.url), { recursive: true });
await writeFile(new URL('./heart-two-state/entry.json', import.meta.url), JSON.stringify(entry, null, 2) + '\n');
