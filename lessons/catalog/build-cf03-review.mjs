// CF03 review page: local/cf03/index.html with relative links, plus the two exact prompts, labelled deterministic sample replies and the
// rejection evidence. Serve with:  node lessons/catalog/cf03-server.mjs   then open http://127.0.0.1:4180/
//   node lessons/catalog/build-cf03-review.mjs
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildPrompt, checkReply, coverage, frameFor } from './cf03-direct.mjs';
import { filmTime, totalSeconds } from './cf03-film.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const read = (p) => JSON.parse(readFileSync(root(p), 'utf8'));
const d = read('local/cf03/film/story.direction.json');
const manifest = read('local/cf03/film/story-manifest.json');
const packed = read('local/cf02/packed.json'), yard = read('local/cf03/yard.json');
for (const dir of ['prompts', 'samples', 'media']) mkdirSync(root(`local/cf03/${dir}`), { recursive: true });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// reuse CF02 street and workshop exports as the two extra rhythm samples
for (const [from, to] of [['local/cf02/demos/street-16x9.mp4', 'media/street-cf02-16x9.mp4'], ['local/cf02/demos/workshop-16x9.mp4', 'media/workshop-cf02-16x9.mp4']]) if (existsSync(root(from))) copyFileSync(root(from), root(`local/cf03/${to}`));

// ---- the two exact prompts and labelled deterministic sample replies
const promptA = buildPrompt(d, { stage: 'A' });
const promptB = buildPrompt(d, { stage: 'B', sceneIds: ['s-table'] });
writeFileSync(root('local/cf03/prompts/stage-A-sequence.txt'), promptA);
writeFileSync(root('local/cf03/prompts/stage-B-scene-s-table.txt'), promptB);
const sampleA = {
  note: 'DETERMINISTIC SAMPLE written by the engineering fixture. It is not the output of a real AI.', schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 'A', targetIds: d.scenes.map((s) => s.id),
  proposals: d.scenes.map((s) => ({ sceneId: s.id, purpose: s.purpose, actions: s.actions, entry: s.entry, exit: s.exit, continuity: s.continuity, requiredAssets: s.world === 'room' ? ['room', 'maya-story'] : ['courtyard', 'maya-story'] })),
};
sampleA.proposals[2].purpose = 'She reaches the destination, sets the notebook on the table and looks up: the goal from the first scene is met';
const tableScene = d.scenes.find((s) => s.id === 's-table');
const sampleB = {
  note: 'DETERMINISTIC SAMPLE written by the engineering fixture. It is not the output of a real AI.', schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 'B', targetIds: ['s-table'],
  proposals: [{ sceneId: 's-table', shots: [
    { id: 'y3-profile', subject: 'maya', framing: 'medium', actionPhase: 'set-down', start: 43.2, end: 50, camera: { side: 'side', move: 'push-in' }, look: 'clear-insert', audioCue: { id: 'set-down-handling', intent: 'lowering the notebook' } },
    { id: 'y4-insert', subject: 'notebook', framing: 'insert', actionPhase: 'release', start: 50, end: 56, camera: { side: 'side', move: 'static' }, look: 'clear-insert', audioCue: { id: 'set-down-touch', intent: 'contact with the table' } },
    { id: 'y5-close', subject: 'maya', framing: 'wide', actionPhase: 'look-around', start: 56, end: 66, camera: { side: 'three-quarter', move: 'static' }, look: 'warm-illustrated', audioCue: { id: null, intent: 'garden ambience only' } },
  ] }],
};
void tableScene;
writeFileSync(root('local/cf03/samples/stage-A-sample-reply.json'), JSON.stringify(sampleA, null, 1));
writeFileSync(root('local/cf03/samples/stage-B-sample-reply.json'), JSON.stringify(sampleB, null, 1));

// ---- rejection evidence: stale revision, unknown id, unsupported action, missing asset, link/script, unauthorized scope, gap
const bad = (name, mutate, stage = 'B') => { const r = structuredClone(stage === 'A' ? sampleA : sampleB); mutate(r); return { name, reply: r }; };
const cases = [
  bad('stale revision', (r) => { r.baseRevision = d.revision - 1; }),
  bad('unknown scene id', (r) => { r.targetIds = ['s-nowhere']; r.proposals[0].sceneId = 's-nowhere'; }),
  bad('unsupported action (wave)', (r) => { r.proposals[0].shots[0].actionPhase = 'wave'; }),
  bad('unsupported camera move (track on a still insert)', (r) => { r.proposals[0].shots[1].camera.move = 'track'; }),
  bad('missing asset (a car)', (r) => { r.proposals[1].requiredAssets = ['car']; r.proposals[2].requiredAssets = ['courtyard', 'maya-story']; }, 'A'),
  bad('script / link in text', (r) => { r.proposals[0].shots[0].audioCue.intent = 'see https://example.com/payload'; }),
  bad('silent script change (text field)', (r) => { r.proposals[0].shots[2].text = 'Rewritten caption'; }),
  bad('unauthorized scope (other scene)', (r) => { r.targetIds = ['s-room']; }),
  bad('gap between shots', (r) => { r.proposals[0].shots[1].start = 51; }),
  bad('not JSON', () => {}),
];
const evidence = [];
for (const c of cases) {
  const text = c.name === 'not JSON' ? 'Sure! Here is your direction: {broken' : JSON.stringify(c.reply);
  const r = checkReply(d, text, c.name.includes('unauthorized') ? { stage: 'B', targetIds: ['s-table'] } : {});
  evidence.push({ case: c.name, accepted: r.ok, firstDiagnostic: r.diagnostics?.[0] ?? null });
}
const okA = checkReply(d, JSON.stringify(sampleA)), okB = checkReply(d, JSON.stringify(sampleB));
evidence.unshift({ case: 'valid Stage A sample', accepted: okA.ok, preview: okA.preview ?? null, diagnostics: okA.diagnostics }, { case: 'valid Stage B sample', accepted: okB.ok, preview: okB.preview ?? null, diagnostics: okB.diagnostics });
writeFileSync(root('local/cf03/samples/validation-evidence.json'), JSON.stringify(evidence, null, 1));
void frameFor;

// ---- the page
const rows = manifest.shots.map((s) => `<tr><td><a href="#" data-video="story" data-seek="${s.filmStart}">${s.filmStart.toFixed(1)}-${s.filmEnd.toFixed(1)}</a></td><td>${esc(s.scene)}</td><td>${esc(s.shot)}</td><td>${esc(s.purpose)}</td><td>${esc(s.framing)} / ${esc(s.subject)}</td><td>${esc(s.actionPhase)}</td><td>${Object.values(s.coverage).every((v) => v.startsWith('ready')) ? 'ready' : 'check'}</td></tr>`).join('\n');
const cov = coverage(d, packed, yard);
const chaptersStory = [['The goal and the search', 0], ['She finds it', 5], ['Grasp and lift', 11], ['Relief', 17], ['She leaves the room', 22.5], ['The garden path', 26.5], ['At the table', 43.2], ['Goal met', 56]];
const chaptersRoom = [['Discovery (search)', 0], ['Gaze settles on the notebook', 5], ['Grasp', 11], ['Cut on the lift', 17], ['Reaction', 24]];
const chapterButtons = (list, vid) => list.map(([n, t]) => `<button data-video="${vid}" data-seek="${t}">${esc(n)} (${t}s)</button>`).join(' ');
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CF03 review</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:1100px;margin:1.5rem auto;padding:0 1rem;color:#1d2430}h1{margin-bottom:.2rem}h2{margin-top:2.2rem;border-top:2px solid #ddd;padding-top:1rem}
video{width:100%;background:#000;border-radius:6px}.pair{display:grid;grid-template-columns:2fr 1fr;gap:1rem}.pair video.tall{max-height:560px;width:auto;margin:auto}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ccc;padding:3px 6px;text-align:left}button{margin:2px;padding:4px 10px;cursor:pointer}
.note{background:#fff7e0;border:1px solid #e5c76b;padding:.5rem .8rem;border-radius:6px}.warn{background:#fdeaea;border:1px solid #e0a0a0;padding:.5rem .8rem;border-radius:6px}.ok{color:#0a6a2f}.bad{color:#a01818}
textarea{width:100%;box-sizing:border-box;font:13px ui-monospace,monospace}pre{background:#f4f4f6;padding:.6rem;overflow:auto;max-height:260px;font-size:12px}#panel{border:2px solid #345;border-radius:8px;padding:1rem}
input[type=text]{width:70%;padding:6px}label{font-weight:600}.row{margin:.6rem 0}.col2{display:grid;grid-template-columns:1fr 1fr;gap:1rem}
</style>
<h1>CF03 review: cinematic direction</h1>
<p class="note"><b>Owner acceptance: pending.</b> Nothing here has been listened to or judged by a person yet. Watch the story muted first and say what happened; then with sound and note any cut, contact or cue that feels wrong, with its timestamp.</p>

<h2>1. Connected story: "${esc(d.title)}" (${totalSeconds(d)} s, 1920×1080, with sound)</h2>
<p><b>Goal:</b> ${esc(d.goal)} <b>Resolution:</b> ${esc(d.resolution)}</p>
<video id="story" controls preload="metadata" src="media/story-16x9.mp4"></video>
<div>${chapterButtons(chaptersStory, 'story')}</div>
<p><a href="native.html?film=story-16x9">Open the native preview</a> (the real Vession player drawing the compiled lesson live; needs the review server, GPU and a browser).
 Portrait 1080×1920: <a href="media/story-9x16.mp4">story-9x16.mp4</a></p>
<details open><summary>Scene and shot manifest (click a time to seek)</summary>
<table><tr><th>Film time</th><th>Scene</th><th>Shot</th><th>Purpose</th><th>Framing / subject</th><th>Action</th><th>Coverage</th></tr>${rows}</table>
<p>Requested mode: <b>${esc(cov.requested)}</b>, effective mode: <b>${esc(cov.effective)}</b> (every narrative subject and required world object is a 3D model or rig; the HDRI is used only for light and sky; titles are 2D text). Downgrading would need an explicit choice; none was made.</p>
<p>Full manifest: <a href="film/story-manifest.json">story-manifest.json</a>, direction project: <a href="film/story.direction.json">story.direction.json</a> (editable; the panel below edits it with undo/redo).</p></details>

<h2>2. Improved 30 s room film: "The Missing Notebook"</h2>
<div class="pair"><div><video id="room" controls preload="metadata" src="media/room30-16x9.mp4"><track kind="captions" src="captions-room30.vtt" srclang="en" label="English" default></video>
<div>${chapterButtons(chaptersRoom, 'room')}</div></div><div><video class="tall" controls preload="metadata" src="media/room30-9x16.mp4"></video><p>Portrait 1080×1920, same action and timing.</p></div></div>
<h3>Baseline (before)</h3>
<p>Same five shots, same 30 s, same room, Maya and notebook; the unchanged CF02.5 12 s acting clip played uniformly slowly (0.4×), no recorded sound.</p>
<div class="pair"><video controls preload="metadata" src="media/room30-baseline-16x9.mp4"></video><video class="tall" controls preload="metadata" src="media/room30-baseline-9x16.mp4"></video></div>
<p>Earlier checkpoint: the existing CF02.5 room shot exported at 1080p (12 s, silent): <a href="media/room-cf025-1080p.mp4">room-cf025-1080p.mp4</a>; CF02 export: <a href="media/room-cf02-baseline.mp4">room-cf02-baseline.mp4</a>.</p>

<h2>3. Direct the shot (offline, no AI service)</h2>
<div id="panel"><p id="offline" class="warn" hidden>The direction panel needs the local review server (<code>node lessons/catalog/cf03-server.mjs</code>); this page was opened without it, so the panel is inactive. The prompts and sample replies below are plain files.</p>
<div id="live">
<p><b>Revision <span id="rev">?</span></b> · <span id="secs"></span> s · <span id="hold"></span> <button id="undo">Undo</button> <button id="redo">Redo</button> <button id="reopen">Reopen saved project</button></p>
<div class="row"><label for="instr">What should change?</label><br><input type="text" id="instr" value="Hold the notebook close-up one second longer"> <button id="propose">Show proposed change</button> <button id="applyEdit">Apply</button></div>
<pre id="editOut">Supported offline: hold a still moment longer, make sound louder/quieter, reframe a shot to wide/medium/insert.</pre>
<details><summary>Advanced controls</summary><div class="row">Shot <select id="advShot"></select> Framing <select id="advFraming"><option>wide</option><option>medium</option><option>insert</option></select> <button id="advReframe">Reframe</button> · Sound <select id="advSound"><option value="ambience">ambience</option><option value="cues">contact and handling cues</option></select> <select id="advDb"><option value="-3">3 dB quieter</option><option value="3">3 dB louder</option></select> <button id="advApplySound">Apply</button></div></details>
<h3>External AI by hand (copy / paste)</h3>
<div class="col2"><div><label>Stage</label> <select id="stage"><option value="A">A: sequence / scenes</option><option value="B">B: selected scene(s) shots</option></select>
 <select id="sceneSel" multiple size="3"></select><br><label>Notes (optional)</label><br><textarea id="notes" rows="2"></textarea><br><button id="mkPrompt">Make prompt</button> <button id="copyPrompt">Copy prompt</button><textarea id="promptOut" rows="10" readonly></textarea></div>
<div><label>Paste the AI reply (JSON)</label><textarea id="replyIn" rows="14"></textarea><br><button id="checkReply">Validate and preview</button> <button id="applyReply">Apply</button><pre id="replyOut">Nothing checked yet.</pre></div></div>
<p>Export from this page: <button id="exp169">Export landscape 1080p</button> <button id="exp916">Export portrait 1080p</button> <span id="expState"></span></p>
<h4>Scenes now</h4><div id="scenes"></div></div></div>
<p>Static copies for use without the panel: <a href="prompts/stage-A-sequence.txt">Stage A prompt</a>, <a href="prompts/stage-B-scene-s-table.txt">Stage B prompt (scene s-table)</a>,
 <a href="samples/stage-A-sample-reply.json">Stage A sample reply</a>, <a href="samples/stage-B-sample-reply.json">Stage B sample reply</a> (both <b>deterministic engineering fixtures, not real AI output</b>),
 <a href="samples/validation-evidence.json">validation and rejection evidence</a>.</p>

<h2>4. Other rhythms with the same director (fictional)</h2>
<div class="col2"><div><video controls preload="metadata" src="media/street-cf02-16x9.mp4"></video><p>Street news reconstruction: <b>illustrative and fictional</b>, quick establishing cuts from above and the kerb. (CF02 export, reused; not re-edited in CF03.)</p></div>
<div><video controls preload="metadata" src="media/workshop-cf02-16x9.mp4"></video><p>Workshop teaching demonstration: steady, longer holds. (CF02 export, reused.)</p></div></div>

<h2>5. Provenance, rights, limits</h2>
<ul><li>Sound: five CC0 Freesound recordings (HQ previews; originals need sign-in), provenance in <code>docs/creator/cf03-audio.json</code>. <b>No voice recording exists; the voice gate is PARTIAL.</b> "There it is." is a caption only.</li>
<li>3D: Poly Haven CC0 tree, picnic table, ferns, flowers, two ground materials and an overcast courtyard HDRI (light and sky only); provenance and file digests in <code>docs/creator/cf03-assets.json</code>; DRAFT intelligence records in <code>knowledge/drafts/cf03-assets.json</code>: <b>not approved</b>.</li>
<li>Maya (VRoid sample, CC0), Quaternius walk (CC0) and the room props: unchanged CF02 provenance (<code>docs/creator/cf02-assets.json</code>). The notebook is an original object.</li></ul>
<p class="warn"><b>Known limits.</b> See <a href="LIMITS.md">LIMITS.md</a>.</p>
<h2>6. Stills (native 1920x1080), reproduction</h2>
<p><img src="stills/s1-insert.png" width="640" alt="Maya lifting the notebook, close"> <img src="stills/s2-garden-walk.png" width="640" alt="Maya walking the garden path with the notebook"> <img src="stills/s3-table.png" width="640" alt="Notebook set on the picnic table"></p>
<ul><li>Source commit: <code>6e33e0e</code> plus the uncommitted CF03 files in the working tree (nothing committed or pushed).</li>
<li>Server: <code>node lessons/catalog/cf03-server.mjs</code> then <a href="http://127.0.0.1:4180/">http://127.0.0.1:4180/</a> (127.0.0.1 only). Native preview: <code>native.html?film=story-16x9</code>.</li>
<li>MP4s: <code>local/cf03/media/story-16x9.mp4</code>, <code>story-9x16.mp4</code>, <code>room30-16x9.mp4</code>, <code>room30-9x16.mp4</code>, <code>room30-baseline-*.mp4</code>.</li>
<li>Reproduce: <code>npm run build</code>; <code>node lessons/catalog/build-cf03-courtyard.mjs</code>; Blender story clip (<code>lessons/catalog/cf03-story-blender.py</code>) then <code>node lessons/catalog/build-cf02-pack.mjs maya-story</code>; <code>node lessons/catalog/build-cf03-story.mjs</code>; <code>node lessons/catalog/cf03-export.mjs story local/cf03/film/story.direction.json both</code>. Needs Blender, FFmpeg, Chrome or Edge with GPU, and the local CC0 downloads under <code>local/</code>.</li>
<li>Portable review: <code>cf03-review.zip</code> (page, media, prompts, samples, stills; the live panel and native preview need the server).</li></ul>
<h2>7. Owner acceptance</h2><p><b>Pending.</b> Not listened to, not judged by a person, not tried on devices.</p>
<script>
const $ = (id) => document.getElementById(id);
document.querySelectorAll('[data-seek]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); const v = $(b.dataset.video); v.currentTime = Number(b.dataset.seek); v.play(); }));
const api = async (path, body) => { const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.json(); };
let lastCheck = null;
function showState(s) {
  $('rev').textContent = s.revision; $('secs').textContent = s.seconds.toFixed(1); $('hold').textContent = s.holds.length ? 'holds: ' + s.holds.map((h) => h.seconds + ' s at ' + h.at + ' s').join(', ') : 'no holds';
  $('undo').disabled = !s.canUndo; $('redo').disabled = !s.canRedo;
  $('scenes').innerHTML = s.scenes.map((sc) => '<p><b>' + sc.id + '</b> (' + sc.world + '): ' + sc.purpose + '<br>' + sc.shots.map((h) => h.id + ' ' + h.start + '-' + h.end + ' s ' + h.framing + '/' + h.subject).join(' · ') + '</p>').join('') + '<p>Coverage: requested ' + s.coverage.requested + ', effective ' + s.coverage.effective + '; blocked shots: ' + (s.coverage.shots.filter((x) => x.status !== 'ready').map((x) => x.shot + ' (' + x.status + ')').join(', ') || 'none') + '</p>';
  $('advShot').innerHTML = s.scenes.flatMap((sc) => sc.shots.map((h) => '<option>' + h.id + '</option>')).join('');
  if (!$('sceneSel').options.length) $('sceneSel').innerHTML = s.scenes.map((sc) => '<option value="' + sc.id + '">' + sc.id + '</option>').join('');
}
async function init() {
  try { showState(await api('/api/state')); } catch { $('offline').hidden = false; $('live').hidden = true; return; }
  $('propose').onclick = async () => { const r = await api('/api/edit', { instruction: $('instr').value }); $('editOut').textContent = r.ok ? r.notes.join('\\n') + '\\n\\nLater cues and cuts:\\n' + r.consequences.cues.map((c) => '  cue ' + c.id + ' ' + c.before + ' s -> ' + c.after + ' s').join('\\n') + '\\n' + r.consequences.shots.map((c) => '  shot ' + c.id + ' ' + c.before.join('-') + ' -> ' + c.after.join('-')).join('\\n') + '\\nTotal ' + r.consequences.seconds.before + ' -> ' + r.consequences.seconds.after + ' s\\nUnchanged: ' + r.untouched.join('; ') : 'Not applied: ' + r.reason; };
  $('applyEdit').onclick = async () => { const r = await api('/api/edit/apply', { instruction: $('instr').value }); $('editOut').textContent = r.ok ? 'Applied. ' + r.notes.join(' ') + ' Rebuilt; the native preview now shows it.' : 'Not applied: ' + r.reason; if (r.state) showState(r.state); };
  $('advReframe').onclick = async () => { const r = await api('/api/edit/apply', { instruction: 'reframe ' + $('advShot').value, edit: { type: 'reframe', shot: $('advShot').value, framing: $('advFraming').value } }); $('editOut').textContent = r.ok ? 'Applied. ' + r.notes.join(' ') : 'Not applied: ' + r.reason; if (r.state) showState(r.state); };
  $('advApplySound').onclick = async () => { const r = await api('/api/edit/apply', { instruction: 'sound', edit: { type: 'sound', target: $('advSound').value, db: Number($('advDb').value) } }); $('editOut').textContent = r.ok ? 'Applied. ' + r.notes.join(' ') : 'Not applied: ' + r.reason; if (r.state) showState(r.state); };
  $('undo').onclick = async () => { const r = await api('/api/undo', {}); showState(r.state); $('editOut').textContent = 'Undone.'; };
  $('redo').onclick = async () => { const r = await api('/api/redo', {}); showState(r.state); $('editOut').textContent = 'Redone.'; };
  $('reopen').onclick = async () => { const r = await api('/api/reopen', {}); showState(r.state); $('editOut').textContent = 'Reopened the saved project: revision ' + r.state.revision + '.'; };
  $('mkPrompt').onclick = async () => { const scenes = [...$('sceneSel').selectedOptions].map((o) => o.value); const r = await api('/api/prompt', { stage: $('stage').value, scenes, notes: $('notes').value }); if (r.error) { $('promptOut').value = r.error; return; } $('promptOut').value = r.text; lastCheck = { stage: $('stage').value, targetIds: r.targetIds }; };
  $('copyPrompt').onclick = async () => { await navigator.clipboard.writeText($('promptOut').value); };
  const run = async (apply) => { const r = await api(apply ? '/api/apply' : '/api/check', { text: $('replyIn').value, stage: lastCheck?.stage, targetIds: lastCheck?.targetIds }); $('replyOut').textContent = r.ok ? (apply ? 'APPLIED. ' : 'VALID. ') + JSON.stringify(r.preview, null, 1) : 'REJECTED:\\n' + r.diagnostics.map((x) => x.code + ' ' + x.path + ': ' + x.message + (x.fix ? ' (' + x.fix + ')' : '')).join('\\n'); if (r.state) showState(r.state); };
  $('checkReply').onclick = () => run(false); $('applyReply').onclick = () => run(true);
  const exp = async (tag) => { const r = await api('/api/export', { tag }); $('expState').textContent = r.ok ? 'started' : r.reason; const t = setInterval(async () => { const s = await api('/api/export'); $('expState').textContent = s.text; if (!s.running) clearInterval(t); }, 4000); };
  $('exp169').onclick = () => exp('16x9'); $('exp916').onclick = () => exp('9x16');
}
init();
</script></html>`;
writeFileSync(root('local/cf03/index.html'), html);
console.log('review page written; samples valid:', okA.ok, okB.ok, '; rejected cases:', evidence.filter((e) => e.accepted === false).length);
