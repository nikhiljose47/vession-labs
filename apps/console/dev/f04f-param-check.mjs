// F04F: proves that each courtyard parameter we label "implemented" changes the generated output. Builds the courtyard once with only defaults and once per
// parameter changed, then compares the generated model hash and the picture profile (surfaces.json). Run from the repository root; needs local/cf03 sources.
// node apps/console/dev/f04f-param-check.mjs [param ...]
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// These three only act when vegetationDensity > 0.5 (the builder's IMPROVED mode), so they are compared against a density-0.8 baseline.
const NEEDS_DENSE = new Set(['characterClearance', 'cameraSideClearance', 'foregroundScaleCap']);
const CASES = { pathReadability: 0.9, keyLightIntensity: 3, shadowSoftness: 0.9, vegetationDensity: 0.8, vegetationIrregularity: 0.7, characterClearance: 2, cameraSideClearance: 3.5, foregroundScaleCap: 0.4 };
const only = process.argv.slice(2), names = only.length ? only : Object.keys(CASES);
const build = (tag, profile) => {
  const r = spawnSync('node', ['lessons/catalog/build-cf03-courtyard.mjs'], { encoding: 'utf8', env: { ...process.env, C35_TAG: tag, C35_PROFILE: JSON.stringify(profile) }, timeout: 600000 });
  if (r.status !== 0) throw new Error(`${tag}: ${(r.stdout + r.stderr).slice(-300)}`);
  return { yard: JSON.parse(readFileSync(`local/cf03/yard-${tag}.json`, 'utf8')), surf: JSON.parse(readFileSync(`local/cf03/garden-${tag}/surfaces.json`, 'utf8')) };
};
mkdirSync('local/f04f/proof', { recursive: true });
const base = build('f04fpbase', {}), dense = build('f04fpdense', { vegetationDensity: 0.8 }), out = { base: { sha: base.yard.sha256, triangles: base.yard.triangles, plants: base.yard.plants }, params: {} };
for (const k of names) {
  const ref = NEEDS_DENSE.has(k) ? dense : base;
  const v = build(`f04fp${k.toLowerCase().slice(0, 12)}`, { ...(NEEDS_DENSE.has(k) ? { vegetationDensity: 0.8 } : {}), [k]: CASES[k] });
  out.params[k] = { value: CASES[k], comparedWith: NEEDS_DENSE.has(k) ? 'vegetationDensity 0.8' : 'defaults', modelChanged: v.yard.sha256 !== ref.yard.sha256, trianglesDelta: v.yard.triangles - ref.yard.triangles, pictureProfileChanged: JSON.stringify(v.surf) !== JSON.stringify(ref.surf), key: v.surf.key, plants: v.yard.plants, refPlants: ref.yard.plants };
  console.log(k, JSON.stringify(out.params[k]));
}
writeFileSync('local/f04f/proof/params.json', JSON.stringify(out, null, 1));
