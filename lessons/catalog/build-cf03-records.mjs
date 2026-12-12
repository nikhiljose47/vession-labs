// CF03 provenance: records the CC0 resources used (docs/creator/cf03-assets.json, with the digest of each downloaded file) and writes
// DRAFT intelligence records for them (knowledge/drafts/cf03-assets.json). Nothing is approved here: a person reviews and approves.
//   node lessons/catalog/build-cf03-records.mjs
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateGraph, validateRecord } from '../../tools/build/dist/foundation/knowledge.js';

const PH = 'local/cf03/src/ph';
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const files = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile() && !f.endsWith('info.json')).sort().map((f) => ({ file: f.split(String.fromCharCode(92)).join('/'), sha256: sha(join(dir, f)), sizeBytes: statSync(join(dir, f)).size }));
const ph = (id, kind, use, mods) => {
  const info = JSON.parse(readFileSync(`${PH}/${id}/info.json`, 'utf8'));
  return { id, name: info.name, kind, creator: Object.keys(info.authors ?? {}).join(', '), page: `https://polyhaven.com/a/${id}`, licence: 'CC0 1.0 (https://polyhaven.com/license)', fetched: '2026-12-12', use, modifications: mods, files: files(`${PH}/${id}`) };
};
const poly = [
  ph('tree_small_02', 'model', 'trees in the courtyard', 'about 2 million triangles reduced to a game-weight tree (share of leaves kept and enlarged, bark simplified); textures 1K then 512'),
  ph('wooden_picnic_table', 'model', 'the destination', 'placed as is; textures 512'),
  ph('fern_02', 'model', 'plants along the path', 'placed as is; textures 512'),
  ph('flower_gazania', 'model', 'plants along the path', 'simplified; textures 512'),
  ph('periwinkle_plant', 'model', 'plants along the path', 'simplified; textures 512'),
  ph('grass_path_2', 'texture', 'ground (tinted greener at build time)', 'colour tint; 1K maps'),
  ph('concrete_rock_path', 'texture', 'the path', '1K maps'),
  ph('quadrangle_cloudy', 'hdri', 'sky and light only (not the environment geometry)', 'none; 1K HDR'),
];
const audio = JSON.parse(readFileSync('docs/creator/cf03-audio.json', 'utf8')).sources;
writeFileSync('docs/creator/cf03-assets.json', JSON.stringify({
  note: 'CF03 additions, fetched 2026-12-12 at the owner\'s direction. All are CC0 per their source pages; the licence line was read from each page at download time. Poly Haven files are the 1K glTF/jpg/hdr packages; Freesound files are HQ MP3 previews (originals need a sign-in and are not held). Reused from CF02 without change of provenance: Maya (VRoid "Sendagaya Shino", CC0, record in cf02-assets.json), the Quaternius walk (CC0), the Poly Haven room props (cf02-assets.json). The notebook is an original object built in lessons/catalog/cf02-maya-blender.py. Approval for production is a person\'s.',
  polyhaven: poly, freesound: audio.map(({ id, title, author, page, license, file, sha256, seconds }) => ({ id, title, creator: author, page, licence: license, file, sha256, seconds })),
}, null, 1) + '\n');

const rec = (recordId, kind, name, summary, params, tags, evidence, capabilities) => ({
  recordId, revision: 1, schemaVersion: 1, kind, name, aliases: [], tags, domain: 'physics', language: 'en', provenanceRefs: ['docs/creator/cf03-assets.json'],
  reviewState: 'draft', authorId: 'dev-contributor', reviewerIds: [], createdAt: '2026-12-12T00:00:00Z', factStatus: 'illustrative',
  capabilities, relations: [], parts: [], params: params.map(([n, value, unit]) => ({ name: n, value, unit })), body: { summary, causalEffect: summary }, sourceEvidence: [evidence],
});
const records = [
  rec('cf03-garden-courtyard', 'environment', 'Garden courtyard', 'A path of concrete stones through grass with a picnic table at its end, five trees and ferns; sky and light from an overcast courtyard HDRI', [['path-width', 2, 'm'], ['table-top-height', 0.746, 'm'], ['triangles', 428424, 'unitless']], ['garden', 'outdoor', 'courtyard'], 'lessons/catalog/build-cf03-courtyard.mjs', ['spatial3d', 'model3dpbr']),
  rec('cf03-picnic-table', 'object', 'Wooden picnic table', 'Poly Haven CC0 table, top at 0.746 m; a person standing at its end can set an object on the top', [['top-height', 0.746, 'm']], ['table', 'park'], 'docs/creator/cf03-assets.json', ['spatial3d']),
  ...audio.map((a) => rec(`cf03-snd-${a.id.replace('snd-', '')}`, 'interaction', a.title, `Recorded CC0 sound (${a.author}); ${a.use}. Not yet listened to by a person.`, [['duration', a.seconds, 's']], ['sound', a.material, a.action], a.page, ['audio-recorded'])),
];
const problems = records.flatMap((r) => validateRecord(r).map((p) => `${r.recordId}: ${p}`)).concat(validateGraph(records));
if (problems.length) { console.log(problems.slice(0, 10)); process.exit(1); }
writeFileSync('knowledge/drafts/cf03-assets.json', JSON.stringify(records, null, 2) + '\n');
console.log('cf03 provenance written; draft records', records.length, 'valid; ph files', poly.reduce((n, p) => n + p.files.length, 0));
