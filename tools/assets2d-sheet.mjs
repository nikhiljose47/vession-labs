#!/usr/bin/env node
// One review contact sheet for the quarantined 2D pictures (authoring tool; Node only, writes only under local/assets2d/review/, never approves anything).
// It shows the USEFUL families grouped by category and style (animals, people, places and scenery, science), each tile with its real picture, name, source,
// licence and status (candidate or approved), so a person can tick what is good and approve it in one batch with tools/assets2d-approve.mjs.
// It does not ask anyone to review every file: groups that the school, engineering and storytelling videos do not need are left out and counted.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const ROOT = 'local/assets2d', Q = join(ROOT, 'quarantine'), OUT = join(ROOT, 'review');
const approved = existsSync(join(ROOT, 'approved.json')) ? JSON.parse(readFileSync(join(ROOT, 'approved.json'), 'utf8')).assets ?? {} : {};
const approvedDigests = new Set(Object.values(approved).map((a) => a.fromDigest ?? a.sha));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const all = [];
for (const d of readdirSync(Q)) { const mp = join(Q, d, 'manifest.json'); if (!existsSync(mp)) continue; try { all.push({ ...JSON.parse(readFileSync(mp, 'utf8')), dir: join(Q, d) }); } catch { /* unreadable manifest: left out */ } }
const SCIENCE = new Set(['lab-apparatus', 'plants-algae', 'cell-types']);
const group = (m) => {
  if (/Animal Pack|Openclipart/.test(m.source) && m.kind === 'object') return ['Animals', m.subtype];
  if (m.kind === 'person' && /Platformer/.test(m.source)) return ['People (platformer characters)', 'poses'];
  if (/Background Elements/.test(m.source) || m.kind === 'environment') return ['Places and scenery', m.kind === 'environment' ? 'backgrounds' : m.subtype.replace(/\d+$/, '').replace(/alt$/, '')];
  if (/Bioicons/.test(m.source) && SCIENCE.has(m.subtype)) return ['Science pictures', m.subtype];
  return null;
};
const groups = new Map(); let skipped = 0;
for (const m of all) { const g = group(m); if (!g) { skipped += 1; continue; } const [big, small] = g; if (!groups.has(big)) groups.set(big, new Map()); const sub = groups.get(big); if (!sub.has(small)) sub.set(small, []); sub.get(small).push(m); }
const thumb = async (m) => { const file = join(m.dir, m.format === 'image/svg+xml' ? 'art.svg' : 'art.png'); try { return (await sharp(file, { limitInputPixels: 40_000_000 }).resize({ width: 150, height: 110, fit: 'inside' }).png().toBuffer()).toString('base64'); } catch { return ''; } };
const note = (m) => {
  if (/Animal Pack/.test(m.source)) return 'head portrait, not a full body';
  if (/Openclipart/.test(m.source)) return m.pose ?? '';
  if (/Platformer/.test(m.source)) return 'game-art pose, not a walking clip';
  return '';
};
mkdirSync(OUT, { recursive: true });
let html = '', shown = 0;
for (const [big, subs] of groups) {
  html += `<h2>${esc(big)}</h2>`;
  for (const [small, list] of [...subs].sort((a, b) => a[0].localeCompare(b[0]))) {
    html += `<h3>${esc(small)} <small>(${list.length})</small></h3><div class="grid">`;
    for (const m of list.slice(0, 40)) {
      const b64 = await thumb(m), ok = approvedDigests.has(m.digest); shown += 1;
      html += `<label class="tile ${ok ? 'ok' : ''}"><img alt="${esc(m.id)}" src="data:image/png;base64,${b64}"><input type="checkbox" data-id="${esc(m.id)}" data-digest="${esc(m.digest)}"${ok ? ' disabled' : ''}><b>${esc(m.id)}</b><span>${esc(m.style)}</span><span>${esc(note(m))}</span><span class="src">${esc(m.source.slice(0, 70))} · ${esc(m.licence.slice(0, 30))}</span><em>${ok ? 'approved' : 'candidate'}</em></label>`;
    }
    if (list.length > 40) html += `<p class="muted">${list.length - 40} more ${esc(small)} files are in quarantine and not shown.</p>`;
    html += '</div>';
  }
}
const components = existsSync(join(OUT, 'components.png')) ? `<h2>Original drawn components (written in this repository; they work in Create as typed recipes, no approval needed)</h2><img class="wide" alt="the reusable components" src="data:image/png;base64,${readFileSync(join(OUT, 'components.png')).toString('base64')}">` : '';
writeFileSync(join(OUT, 'sheet.html'), `<!doctype html><meta charset="utf-8"><title>2D picture review sheet</title><style>
body{font:14px system-ui,sans-serif;margin:16px;background:#f6f7f8;color:#1b2a41}h2{margin:28px 0 4px}h3{margin:14px 0 4px}small,.muted{color:#5d6d7e}
.grid{display:flex;flex-wrap:wrap;gap:8px}.tile{position:relative;width:176px;background:#fff;border:1px solid #cfd6dd;border-radius:6px;padding:6px;display:flex;flex-direction:column;gap:2px;font-size:11px}
.tile img{align-self:center;max-width:150px;max-height:110px;background:repeating-conic-gradient(#e8ecef 0 25%,#fff 0 50%) 0 0/16px 16px}.tile input{position:absolute;top:6px;left:6px;width:18px;height:18px}
.tile.ok{border-color:#1e8449}.tile em{font-style:normal;font-weight:600}.src{color:#5d6d7e}.wide{max-width:100%}#bar{position:sticky;top:0;background:#fff;border:1px solid #cfd6dd;padding:8px;margin:-16px -16px 8px;z-index:2}
textarea{width:100%;height:60px;font:12px monospace}</style>
<div id="bar"><b>2D picture review sheet</b> — ${shown} shown, ${skipped} quarantined files left out (tiles, enemies, medical icons and similar). Tick what is correct, then press the button and run the command it prints.
<button id="go">Make my selection</button><textarea id="out" readonly placeholder="Your selection appears here"></textarea></div>
${html}${components}
<script>document.getElementById('go').onclick=()=>{const ids=[...document.querySelectorAll('input[data-id]:checked')].map(i=>({id:i.dataset.id,digest:i.dataset.digest}));document.getElementById('out').value=JSON.stringify({version:1,approve:ids},null,1)+'\\n\\nSave this as local/assets2d/review/selection.json, then run:\\nnode tools/assets2d-approve.mjs local/assets2d/review/selection.json --name "<your name>"'}</script>`);
process.stdout.write(`wrote ${join(OUT, 'sheet.html')} (${shown} tiles, ${skipped} files left out)\n`);
