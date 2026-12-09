// PA05 World focused proof (experimental): repeated region transitions on the built two-rooms bundle, with a counting loader (no GPU).
//   npm run build && node lessons/catalog/build-two-rooms-demo.mjs <quaternius dir> && node tools/environments/two-rooms-proof.mjs
import { readFileSync } from 'node:fs';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { RegionResidency, parseRegionsAsset } from '../../packages/runtime/dist/world/regions.js';

const root = 'local/audio/export/two-rooms';
const lesson = decodeLessonStrict(new Uint8Array(readFileSync(`${root}/lesson.ves`)));
const source = lesson.assets.map((a) => ({ ...a, hex: Buffer.from(a.sha256).toString('hex') }));
const bytes = source.map((a) => readFileSync(`${root}/assets/${a.hex}`)).find((b) => b.includes('vession.regions1'));
const declaration = parseRegionsAsset(new Uint8Array(bytes), new Map(lesson.assets.map((a) => [a.id, a])));
let failed = 0;
const check = (name, ok, value) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${value === undefined ? '' : `  ${JSON.stringify(value)}`}`); };

const live = new Set(); let loads = 0, releases = 0, doubled = 0;
const residency = new RegionResidency(declaration.regions, { profile: 'desktop',
  load: async (hash) => { loads++; if (live.has(hash)) doubled++; live.add(hash); return hash; },
  release: (hash) => { releases++; if (!live.delete(hash)) doubled++; } });
const views = { workshop: { position: [1.2, 0.9, 0.2], eye: [1.2, 3.1, 5.8] }, room: { position: [7.3, 0.9, 0.2], eye: [7, 3.1, 5.8] } };
const seen = [];
for (let i = 0; i < 100; i++) seen.push(await residency.update(views[i % 2 ? 'room' : 'workshop']));
check('current region is full detail, the other is held coarse', seen.every((r) => r.resident[r.current] === 0 && Object.values(r.resident).sort().join() === '0,1'), seen[1].resident);
check('no blocked or skipped region over 100 transitions', seen.every((r) => !r.blocked.length && !r.skipped.length));
check('finer assets are unloaded and reloaded', releases > 0, { loads, releases, held: live.size });
check('no double load or release, and nothing leaks', doubled === 0 && loads - releases === live.size && live.size <= declaration.assetOf.size);
residency.dispose();
check('dispose releases everything', live.size === 0 && loads === releases);

const characterAsset = lesson.assets.reduce((a, b) => (b.sizeBytes > a.sizeBytes && b.kind === 3 ? b : a));
const regional = new Set(declaration.assetOf.values());
check('the character model belongs to no region, so it cannot be unloaded', !regional.has(characterAsset.id), characterAsset.id);
const scenes = JSON.parse(JSON.stringify(lesson.scenes, (k, v) => (typeof v === 'bigint' ? String(v) : v)));
check('the bundle has its five scenes', scenes.length === 5, scenes.map((s) => s.durationTicks));
process.exit(failed ? 1 : 0);
