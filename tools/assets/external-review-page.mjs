// Builds the Pack 01 review page (local/3d-ecosystem/pack01/index.html) from live catalog + IntelService state. Every value is escaped.
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listExternalAssets, readManifests } from './external-library.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'local', '3d-ecosystem', 'pack01');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const list = await listExternalAssets();
const manifests = readManifests().map((x) => x.manifest);
const robot = manifests.find((m) => m.assetId === 'character-vession-robot');
const row = (a) => `<tr><td>${esc(a.assetId)} r${a.revision}</td><td>${esc(a.kind)}</td><td>${esc(a.license)}</td><td>${a.triangles}</td><td>${(a.bytes / 1e6).toFixed(2)} MB</td><td><code>${esc(a.sha256.slice(0, 12))}</code></td><td>${esc(a.state)}</td></tr>`;
const has = (f) => existsSync(join(OUT, f));
const counts = (s) => list.filter((a) => a.state === s).length;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pack 01 review</title>
<style>body{font:15px/1.5 system-ui;max-width:980px;margin:2rem auto;padding:0 1rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:.3rem .5rem;text-align:left}code{background:#eee;padding:0 .2rem}h2{margin-top:2rem}</style></head><body>
<h1>3D Ecosystem Pack 01 - review</h1>
<p>Built ${esc(new Date().toISOString())}. Engineering checkpoint only: human review and approval are NOT RUN.</p>
<h2>Library state</h2>
<p>Catalog revisions ${list.length}; quarantined ${counts('quarantined')}; approved ${counts('approved')}; published ${counts('published')}; not imported ${counts('not-imported')}. Rendered by the native renderer: 0 (export authority refuses unapproved assets, so no frame of any candidate exists yet).</p>
<table><tr><th>Asset</th><th>Kind</th><th>Licence</th><th>Triangles</th><th>Bytes</th><th>sha256</th><th>Vession state</th></tr>${list.map(row).join('')}</table>
<h2>Robot rights record (awaiting owner decision)</h2>
<pre>${esc(JSON.stringify({ assetId: robot?.assetId, revision: robot?.revision, source: robot?.source, rights: robot?.rights, artifact: robot?.artifacts?.[0], knownLimits: robot?.quality?.knownLimits }, null, 2))}</pre>
<p>Approve in the Console: <a href="http://127.0.0.1:4175/intelligence/studio">http://127.0.0.1:4175/intelligence/studio</a> (run <code>npm run console</code>) &rarr; Assets &rarr; Open <code>${esc(robot?.artifacts?.[0]?.sha256?.slice(0, 12))}</code> &rarr; Approve, signed in as a reviewer who is not the submitter (submitter is <code>external-library</code>).</p>
<h2>Native 2D (external 3D repo and store pointed at nonexistent paths)</h2>
${has('native/native2d.mp4') ? '<video controls width="640" src="native/native2d.mp4"></video><p>3 s preview, compiled and exported with the asset repo unavailable.</p>' : '<p>NOT RUN.</p>'}
<h2>Native 2.5D</h2><p>NOT RUN: no 2.5D lesson exists in <code>lessons/examples</code> in this tree; no 3D substitution was made.</p>
<h2>External 3D through Create/compile</h2>
<p>${has('proof.ves') ? 'A private-preview production pinning the robot compiled to <code>proof.ves</code> (manifest <code>proof.manifest.json</code>, pins <code>proof.external.json</code>).' : 'Not built.'} MP4: NOT RUN (refused until approval). Create picker: unit-tested, real-browser viewport NOT RUN.</p>
<h2>v1 / v2 comparison</h2><p>NOT RUN: waiting for Agent 2's v2 candidate, parcel/book and materials.</p>
<h2>Gaps</h2><ul><li>CarConcept: pending rights verification, not imported.</li><li>No everyday objects, materials or HDRI yet.</li><li>Asset repo has no remote; nothing pushed.</li><li>Screen readers, touch, devices: NOT RUN.</li></ul>
</body></html>`;
writeFileSync(join(OUT, 'index.html'), html);
console.log(`wrote ${join(OUT, 'index.html')} (${html.length} bytes)`);
