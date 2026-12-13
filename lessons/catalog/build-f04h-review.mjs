// F04H review page: local/cf04/index.html, with relative links to the films in local/cf04/films (kept out of git) and the gates
// log from local/cf04/gates.json (written by the author from measured evidence; human columns stay NOT RUN until a person fills them).
// Usage: node lessons/catalog/build-f04h-review.mjs   then open local/cf04/index.html (or serve local/cf04 with any static server)
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { root } from './cf03-film.mjs';

const dir = root('local/cf04/films');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const films = readdirSync(dir).filter((f) => f.endsWith('.status.json')).map((f) => ({ name: f.replace('.status.json', ''), ...JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) }))
  .sort((a, b) => (a.order ?? 9) - (b.order ?? 9));
const gates = existsSync(root('local/cf04/gates.json')) ? JSON.parse(readFileSync(root('local/cf04/gates.json'), 'utf8')) : { gates: [], pending: [] };
const card = (f) => {
  const mp4 = f.video && existsSync(`${dir}/${f.video}`) ? f.video : null;
  const mb = mp4 ? (statSync(`${dir}/${mp4}`).size / 1e6).toFixed(1) : null;
  return `<section class="film"><h2>${esc(f.title ?? f.name)}</h2><p class="kind">${esc(f.kind ?? '')}${f.fixture ? ' &middot; <strong>fixture production</strong> (no external AI)' : ''}${f.label ? ` &middot; on-screen label: &ldquo;${esc(f.label)}&rdquo;` : ''}</p>
${mp4 ? `<video controls preload="metadata" src="films/${esc(mp4)}" ${f.portrait ? 'class="portrait"' : ''}></video><p><a href="films/${esc(mp4)}">${esc(mp4)}</a> (${mb} MB)</p>` : '<p class="missing">video file missing</p>'}
${(f.previews ?? []).map((p) => `<p>Preview clip (${esc(p.range)}): <a href="${esc(p.href)}">${esc(p.href)}</a></p>`).join('')}
<table>${Object.entries(f.measured ?? {}).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
${f.limits?.length ? `<p><strong>Limits:</strong></p><ul>${f.limits.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</section>`;
};
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CF04 review</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:1100px;margin:0 auto;padding:16px;color:#1b1b1b}video{width:100%;max-height:70vh;background:#000}video.portrait{width:auto;height:70vh;display:block}
.film{border-top:2px solid #ccc;margin-top:24px}table{border-collapse:collapse}th,td{border:1px solid #bbb;padding:4px 8px;text-align:left;vertical-align:top}.PASS{color:#0a6b2f}.FAIL{color:#a30000}.PARTIAL{color:#8a5a00}.NOT{color:#555}.kind{color:#444}.missing{color:#a30000}</style></head><body>
<h1>CF04 review &mdash; films made through Create</h1>
<p>Status: <strong>engineering PARTIAL; not accepted, not release-ready.</strong> Every film here was produced by the Create job (<code>npm run create</code>, project page, Preview / Export) from a labelled fixture project. No person has watched or listened to them yet: the human columns below are NOT RUN until you fill them.</p>
<p>Files live in <code>local/cf04/films/</code> (git-ignored); links are relative, so this folder can be zipped and opened elsewhere.</p>
${films.map(card).join('\n')}
<h2>Quality and release gates</h2><table><tr><th>Gate</th><th>Result</th><th>Evidence</th></tr>
${gates.gates.map((g) => `<tr><td>${esc(g.gate)}</td><td class="${esc(String(g.result).split(' ')[0])}">${esc(g.result)}</td><td>${esc(g.evidence)}</td></tr>`).join('')}</table>
<h2>Owner checklist (human gates, NOT RUN)</h2><ol>${(gates.checklist ?? []).map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
<h2>Pending, recorded</h2><ul>${gates.pending.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
</body></html>`;
writeFileSync(root('local/cf04/index.html'), html);
console.log('local/cf04/index.html', films.length, 'films', gates.gates.length, 'gates');
