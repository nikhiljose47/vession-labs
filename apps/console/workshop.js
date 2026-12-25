// Workshop V1 client: Explore, My Work, Review, Library; Improve is a step flow on a component. All decisions are made by the server.
// Text from records is shown with textContent only. Local test identities are a labelled development mode, not authentication.
const token = document.body.dataset.token, header = document.body.dataset.header;
const $ = (id) => document.getElementById(id);
const ALL_ROLES = 'owner,contributor,reviewer,publisher,evaluator';
let me = { roles: [], mode: '' };
const ident = () => window.localStorage.getItem('ws-identity') || '';
async function api(path, body) {
  const headers = { [header]: token, 'content-type': 'application/json' };
  if (me.mode !== 'production-auth' && ident()) headers['x-dev-actor'] = `${ident()}:${ALL_ROLES}`; // the server roster decides the roles
  const r = await fetch('/api/intel' + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const ws = (name, body) => api('/workshop/' + name, body);
function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const list = (xs, empty) => (xs.length ? h('ul', {}, xs.map((x) => h('li', {}, x))) : h('p', { className: 'muted' }, empty));
const say = (msg, bad) => { $('status').textContent = msg; $('status').className = bad ? 'err' : 'muted'; };
const has = (...r) => me.roles.some((x) => r.includes(x));
const STATE = { draft: 'Draft', submitted: 'Submitted', in_review: 'In review', changes_requested: 'Needs changes', rejected: 'Rejected', approved: 'Approved', published: 'Published', revoked: 'Revoked', superseded: 'Superseded' };
const b64 = async (file) => { const buf = new Uint8Array(await file.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode(...buf.subarray(i, i + 32768)); return btoa(s); };
const guard = (fn) => async (...a) => { try { say(''); await fn(...a); } catch (e) { say(e.message, true); } };

async function boot() {
  me = await ws('me');
  if (me.mode === 'local-developer') {
    $('notice').hidden = false; $('notice').textContent = me.notice;
    const sel = $('identity'); sel.hidden = false;
    sel.replaceChildren(h('option', { value: '', textContent: 'Choose a test identity' }), ...me.roster.map((n) => h('option', { value: n, textContent: n, selected: n === ident() })));
    sel.onchange = async () => { window.localStorage.setItem('ws-identity', sel.value); me = { ...(await ws('me')), roster: me.roster }; route(); };
    if (ident()) me = { ...(await ws('me')), roster: me.roster };
  }
  window.addEventListener('hashchange', route);
  const q = new window.URLSearchParams(window.location.search); // legacy links: /intelligence?cat=..., /intelligence/improve?group=...
  if (!window.location.hash && q.get('component')) window.location.hash = `#component/${q.get('component')}`;
  route();
}

async function route() {
  $('who').textContent = me.actor && me.roles.some((r) => r !== 'public') ? `${me.actor} (${me.roles.join(', ')})` : 'No identity with a Workshop role';
  $('nav-review').hidden = !has('owner', 'reviewer'); $('adv').hidden = !has('owner');
  const [view, ...rest] = (window.location.hash.slice(1) || 'explore').split('/');
  for (const a of document.querySelectorAll('.wrap nav a')) { if (a.getAttribute('href') === `#${view}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  const v = $('view'); v.replaceChildren(h('p', { className: 'muted', textContent: 'Loading…' }));
  try {
    if (!me.roles.some((r) => r !== 'public')) { v.replaceChildren(h('p', { textContent: 'Choose an identity that has a Workshop role to continue.' })); return; }
    const out = await ({ explore, component, improve, work, review, record, library, assets }[view] ?? explore)(rest.join('/'));
    v.replaceChildren(...[out].flat()); v.focus();
  } catch (e) { v.replaceChildren(h('p', { className: 'err', textContent: e.message })); }
}

/* ---------------- Explore ---------------- */
async function explore() {
  const data = await ws('explore'), search = h('input', { type: 'search', placeholder: 'Search components', 'aria-label': 'Search components' });
  const filter = h('select', { 'aria-label': 'Filter' }, [['', 'All'], ['usable', 'Usable'], ['improve', 'Needs improvement'], ['drafts', 'Has drafts'], ['noevidence', 'No demonstration']].map(([value, t]) => h('option', { value, textContent: t })));
  const grid = h('div', { className: 'grid' });
  const draw = () => {
    const s = search.value.toLowerCase(), f = filter.value;
    grid.replaceChildren(...data.categories.map((c) => {
      const comps = c.components.filter((x) => (!s || x.name.toLowerCase().includes(s) || c.label.toLowerCase().includes(s))
        && (f !== 'usable' || x.maturity === 'Implemented') && (f !== 'improve' || x.defects > 0) && (f !== 'noevidence' || !x.media) && (f !== 'drafts' || c.counts.drafts));
      if ((s || f) && !comps.length) return null;
      return h('section', { className: 'card' }, h('h3', { textContent: c.label }),
        comps.length ? h('ul', {}, comps.map((x) => h('li', {}, h('a', { href: `#component/${x.id}`, textContent: x.name }), h('span', { className: 'muted', textContent: ` · ${x.maturity}${x.media ? '' : ' · no demonstration'}` })))) : h('p', { className: 'muted', textContent: 'No usable components in this category yet.' }),
        h('p', { className: 'muted', textContent: `${c.adjustable} adjustable setting${c.adjustable === 1 ? '' : 's'} · ${c.counts.drafts} draft · ${c.counts.submitted} awaiting review · ${c.counts.approved} approved` }));
    }));
  };
  search.oninput = draw; filter.onchange = draw; draw();
  return [h('div', { className: 'bar' }, search, filter), grid, h('p', { className: 'muted', textContent: 'Counts are distinct Workshop records and capability cards in this checkout.' })];
}

/* ---------------- Component ---------------- */
async function component(id) {
  const d = await ws('component?id=' + encodeURIComponent(id)), c = d.component;
  const media = c.media.find((m) => m.available);
  const demo = media ? h('div', { className: 'demo' }, h('video', { src: `/intelligence/render/${c.id}/${media.i}`, controls: true, muted: true, playsInline: true, preload: 'metadata' }), h('p', { className: 'muted', textContent: media.label })) : h('p', { className: 'warn', textContent: 'No preview available: no render of this component exists in this checkout yet.' });
  const live = Object.values(d.params).flat().filter((p) => p.status === 'implemented');
  return [
    h('p', {}, h('a', { href: '#explore', textContent: '← Explore' })),
    h('h2', { textContent: c.name }), h('p', {}, h('span', { className: 'tag', textContent: c.maturity }), h('span', { className: 'muted', textContent: `${live.length} adjustable setting(s) with a real consumer` })),
    demo,
    h('div', { className: 'bar' }, has('owner', 'contributor') ? h('button', { className: 'main', textContent: 'Improve', onclick: () => { window.location.hash = `#improve/${c.id}`; } }) : h('span', { className: 'muted', textContent: 'Your role cannot draft improvements.' })),
    h('div', { className: 'cols' }, h('div', {}, h('h3', { textContent: 'What works' }), list(c.can ?? [], 'Nothing verified yet.')), h('div', {}, h('h3', { textContent: 'What needs improvement' }), list([...(c.defects ?? []).map((x) => x.text), ...(c.cannot ?? [])], 'None recorded.'))),
    h('details', {}, h('summary', { textContent: 'History and source' }), list(d.history.map((r) => `${r.name} — ${STATE[r.state] ?? r.state} (${String(r.updatedAt).slice(0, 10)})`), 'No Workshop records for this component yet.'),
      list((c.history ?? []).map((x) => `${x.date} ${x.commit} ${x.subject}`), 'No code history found.'), list(c.files ?? [], 'No source files listed.')),
  ];
}

/* ---------------- Improve (Examine → Improve → Compare → Submit) ---------------- */
async function improve(id) {
  const d = await ws('component?id=' + encodeURIComponent(id)), c = d.component, saveKey = `ws-draft-${me.actor}-${id}`;
  const st = Object.assign({ step: 1, group: d.groups[0] ?? '', method: '', problem: '', expected: '', timecode: '', defectClass: 'physical', typed: {}, project: '', key: '', version: 0, job: '', license: '', author: '', sourceLink: '', assets: [] }, JSON.parse(window.localStorage.getItem(saveKey) || '{}'));
  const save = () => window.localStorage.setItem(saveKey, JSON.stringify(st));
  const box = h('div');
  const steps = ['Examine', 'Improve', 'Compare', 'Submit'];
  const nav = (n) => { st.step = n; save(); draw(); };
  const field = (lab, el) => h('div', {}, h('label', { textContent: lab, htmlFor: el.id = el.id || `f${Math.random().toString(36).slice(2, 8)}` }), el);
  const bind = (el, k) => { el.value = st[k] ?? ''; el.oninput = () => { st[k] = el.value; save(); }; return el; };
  function draw() {
    const out = [h('ol', { className: 'steps', 'aria-label': 'Steps' }, steps.map((s, i) => h('li', { textContent: `${i + 1}. ${s}`, ...(st.step === i + 1 ? { 'aria-current': 'step' } : {}) })))];
    if (st.key) out.push(h('p', { className: 'muted' }, 'Saved draft: ', h('a', { href: `#record/${encodeURIComponent(st.key)}`, textContent: st.key })));
    if (st.step === 1) {
      out.push(field('Category', bind(h('select', {}, d.groups.map((g) => h('option', { value: g, textContent: g }))), 'group')),
        field('What is wrong or missing? (be specific)', bind(h('textarea', { rows: 3, maxLength: 900 }), 'problem')),
        field('What should it look or behave like instead?', bind(h('textarea', { rows: 2, maxLength: 900 }), 'expected')),
        field('Reference time in the demonstration (optional)', bind(h('input', { placeholder: 'e.g. 0:12', maxLength: 40 }), 'timecode')),
        field('Kind of issue', bind(h('select', {}, [['physical', 'Defect you can see or measure'], ['preference', 'Preference (taste)'], ['factual', 'Fact correction']].map(([v, t]) => h('option', { value: v, textContent: t }))), 'defectClass')),
        h('div', { className: 'bar' }, h('button', { className: 'main', textContent: 'Next', onclick: () => (st.problem.trim() ? nav(2) : say('Describe the problem first.', true)) })));
    }
    if (st.step === 2) {
      const params = d.params[st.group] ?? [], live = params.filter((p) => p.status === 'implemented'), gaps = params.filter((p) => p.status !== 'implemented');
      const pick = (m, t) => h('button', { textContent: t, 'aria-pressed': String(st.method === m), onclick: () => { st.method = m; save(); draw(); } });
      out.push(h('div', { className: 'bar', role: 'group', 'aria-label': 'Method' }, pick('adjust', 'Adjust a setting'), pick('add', 'Add or replace an asset'), pick('develop', 'Develop (needs engineering)')));
      if (st.method === 'adjust') {
        if (!live.length) out.push(h('p', { className: 'warn', textContent: 'No setting in this category has a working consumer yet. Use Develop to request one.' }));
        out.push(field('Preview in production', bind(h('select', {}, h('option', { value: '', textContent: 'Choose a production' }), d.projects.map((p) => h('option', { value: p.id, textContent: `${p.title} (r${p.revision})` }))), 'project')));
        for (const p of live) {
          const el = p.type === 'enum' ? h('select', {}, h('option', { value: '', textContent: 'unchanged' }), (p.values ?? []).map((v) => h('option', { value: v, textContent: v }))) : h('input', { type: 'number', min: p.min, max: p.max, step: 'any', placeholder: `unchanged (default ${p.default ?? '-'})` });
          el.value = st.typed[p.name] ?? '';
          el.oninput = () => { if (el.value === '') delete st.typed[p.name]; else st.typed[p.name] = p.type === 'enum' ? el.value : Number(el.value); save(); };
          out.push(field(`${p.label}${p.type === 'number' ? ` (${p.min}–${p.max})` : ''}`, el), h('p', { className: 'muted', textContent: `Used by: ${p.consumer}` }));
        }
        if (gaps.length) out.push(h('details', {}, h('summary', { textContent: `${gaps.length} setting(s) need development first` }), list(gaps.map((p) => `${p.label} — ${p.status}: ${p.note || p.consumer}`), '')));
      }
      if (st.method === 'add') {
        const file = h('input', { type: 'file', accept: '.png,.glb' });
        out.push(h('p', { className: 'muted', textContent: 'Uploads go to quarantine. A reviewed asset becomes a library reference; Create can only use asset types it already imports, so a new asset may still need integration.' }),
          field('File (PNG reference or GLB model)', file), field('Author', bind(h('input', { maxLength: 120 }), 'author')), field('Original link', bind(h('input', { maxLength: 300 }), 'sourceLink')), field('Licence (required)', bind(h('input', { maxLength: 120 }), 'license')),
          h('button', { textContent: 'Upload to quarantine', onclick: guard(async () => {
            const f = file.files[0]; if (!f) throw new Error('choose a file');
            if (!st.license.trim()) throw new Error('state the licence first');
            const r = await api('/asset', { base64: await b64(f), source: st.sourceLink || f.name, rights: { creator: st.author || me.actor, license: st.license, evidence: st.sourceLink || 'uploaded in Workshop', permittedUses: ['reference'], providers: [] } });
            st.assets = [...new Set([...st.assets, r.digest])]; save(); say(`Uploaded: ${r.state}, ${r.size} bytes.`); draw();
          }) }), list(st.assets.map((x) => `asset ${x.slice(0, 12)}…`), 'No file uploaded yet.'));
      }
      if (st.method === 'develop') out.push(h('p', { textContent: 'Workshop will turn this into an engineering brief with the real source files, limits and acceptance. It does not change the film until engineering integrates and a reviewer approves the result.' }));
      out.push(h('div', { className: 'bar' }, h('button', { textContent: 'Back', onclick: () => nav(1) }), h('button', { className: 'main', textContent: st.key ? 'Save changes' : 'Save draft', disabled: !st.method, onclick: guard(async () => {
        if (st.key) { await ws('edit', { key: st.key, problem: st.problem, expected: st.expected, typed: st.typed }); nav(3); return; }
        const r = await ws('draft', { component: id, group: st.group, method: st.method, problem: st.problem, expected: st.expected, timecode: st.timecode, defectClass: st.defectClass, typed: st.typed, project: st.method === 'adjust' ? st.project : '', assets: st.assets, license: st.license, author: st.author, sourceLink: st.sourceLink });
        st.key = r.key; st.version = r.version; st.job = ''; nav(3);
      }) })));
    }
    if (st.step === 3) {
      const area = h('div');
      if (st.method === 'adjust') {
        const run = h('button', { className: 'main', textContent: 'Make before/after preview', onclick: guard(async () => { const r = await ws('preview', { key: st.key, project: st.project }); st.job = r.id; save(); poll(area); }) });
        out.push(h('p', { className: 'muted', textContent: 'Renders a short clip of the same scene and time twice through the real Create pipeline: as it is, and with your values. It can take a few minutes; the film itself is not changed.' }), run, area);
        if (st.job) poll(area);
      } else if (st.method === 'develop') {
        out.push(area); ws('brief?key=' + encodeURIComponent(st.key)).then((b) => area.replaceChildren(h('pre', { textContent: b.markdown }), h('button', { textContent: 'Copy brief', onclick: () => navigator.clipboard.writeText(b.markdown) }))).catch((e) => say(e.message, true));
      } else out.push(h('p', { textContent: st.assets.length ? 'The uploaded file is in quarantine. A reviewer inspects it before it can be used outside this draft.' : 'No file uploaded: go back and upload one, or continue with a reference-only description.' }));
      out.push(h('div', { className: 'bar' }, h('button', { textContent: 'Back', onclick: () => nav(2) }), h('button', { className: 'main', textContent: 'Next', onclick: () => nav(4) })));
    }
    if (st.step === 4) {
      const summary = h('textarea', { rows: 2, maxLength: 300, placeholder: 'One or two sentences for the reviewer' });
      const checks = [['rights', 'I have the right to submit this and the licence is stated truthfully'], ['same', st.method === 'adjust' ? 'The preview compares the same scene and time' : 'The description is specific enough to act on']].map(([k, t]) => h('label', { style: 'font-weight:400' }, h('input', { type: 'checkbox', name: k }), ` ${t}`));
      out.push(field('Summary', summary), ...checks, h('p', { className: 'muted', textContent: 'Submitting does not change any production. A reviewer decides; approved settings become available to productions only after they are made available and pinned in Create.' }),
        h('div', { className: 'bar' }, h('button', { textContent: 'Back', onclick: () => nav(3) }), h('button', { className: 'main', textContent: 'Submit for review', onclick: guard(async () => {
          if (checks.some((c) => !c.querySelector('input').checked)) throw new Error('confirm both statements');
          await ws('submit', { key: st.key, summary: summary.value });
          window.localStorage.removeItem(saveKey); window.location.hash = `#record/${encodeURIComponent(st.key)}`; say('Submitted for review.');
        }) })));
    }
    box.replaceChildren(...out);
  }
  async function poll(area) {
    for (;;) {
      const j = await ws('job?id=' + st.job).catch((e) => ({ stage: 'failed', error: e.message }));
      if (j.stage === 'done' && j.manifest) {
        const m = j.manifest;
        area.replaceChildren(h('div', { className: 'pair' }, ['before', 'after'].map((t) => h('figure', {}, h('video', { src: `/workshop/preview/${st.job}/${t}.mp4`, controls: true, muted: true, loop: true, playsInline: true }), h('figcaption', { className: 'muted', textContent: t === 'before' ? 'Current' : 'With your values' })))),
          h('p', { className: 'muted', textContent: `${m.project} revision ${m.productionRevision}, ${m.clip.from}–${m.clip.to} s, scenes ${m.scenes.join(', ')}. Pixel difference ${m.diff.meanAbsDiff ?? 'n/a'} (changed ${m.diff.changedPixelsPct ?? 'n/a'}%). ${m.limits}` }),
          h('button', { textContent: 'Attach this preview as evidence', onclick: guard(async () => { await ws('evidence', { key: st.key, job: st.job }); say('Preview attached to the draft.'); }) }));
        return;
      }
      if (j.stage === 'failed') { area.replaceChildren(h('p', { className: 'err', textContent: `Preview failed: ${j.error}` })); return; }
      area.replaceChildren(h('p', { className: 'muted', textContent: `Preview running: ${j.stage}…` }));
      if (!document.body.contains(area)) return;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  draw();
  return [h('p', {}, h('a', { href: `#component/${id}`, textContent: `← ${c.name}` })), h('h2', { textContent: `Improve: ${c.name}` }), box];
}

/* ---------------- 3D Assets: awaiting review ---------------- */
const kb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
const SOURCE = { 'Vession project': 'Vession' };
const IMPROVE_KINDS = { geometry: 'Geometry and silhouette', material: 'Material, colour and detail', rig: 'Rig and skin', animation: 'Animation', parts: 'Semantic parts and anchors', scale: 'Scale and optimisation' };
/** Draws one still of the model in the browser. Returns false when this browser cannot draw WebGL, so the card says so instead of showing nothing. */
async function previewModel(canvas, digest) {
  try {
    const [THREE, { GLTFLoader }] = await Promise.all([import('/node_modules/three/build/three.module.js'), import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js')]);
    const content = await ws('asset-model?digest=' + digest);
    const bin = Uint8Array.from(atob(content.base64), (c) => c.charCodeAt(0));
    const gltf = await new Promise((ok, no) => new GLTFLoader().parse(bin.buffer, '', ok, no));
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(1); renderer.setSize(canvas.width, canvas.height, false); renderer.setClearColor(0xeef1f6);
    const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f98, 1.6)); const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 4, 3); scene.add(sun);
    scene.add(gltf.scene);
    const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const cam = new THREE.PerspectiveCamera(35, canvas.width / canvas.height, 0.01, 10000), r = Math.max(size.x, size.y, size.z) * 1.6 || 1;
    const draw = (turn) => { cam.position.set(mid.x + r * Math.sin(turn), mid.y + r * 0.25, mid.z + r * Math.cos(turn)); cam.lookAt(mid); renderer.render(scene, cam); };
    draw(0.6); canvas.dataset.draw = '1';
    let turn = 0.6; canvas.onclick = () => { turn += Math.PI / 4; draw(turn); };
    return true;
  } catch (e) { canvas.dataset.error = e.message.slice(0, 120); return false; }
}
async function assets() {
  const data = await ws('assets');
  const STATUS = { awaiting: 'Awaiting review', approved: 'Approved', published: 'Published', rejected: 'Rejected', 'not-imported': 'Not imported' };
  const decide = (a, decision) => guard(async () => {
    const reason = decision === 'reject' ? window.prompt('Why is this version rejected? (it stays unusable)') : '';
    if (decision === 'reject' && !reason) return;
    await ws('asset-decision', { digest: a.sha256, decision, reason }); say(decision === 'approve' ? `${a.name} version ${a.revision} approved: Create can now use it.` : `${a.name} version ${a.revision} rejected.`); route();
  });
  const ratingBox = (a) => {
    const pick = h('select', { 'aria-label': 'Rating from 1 to 5' }, [1, 2, 3, 4, 5].map((n) => h('option', { value: String(n), textContent: `${n}` }))), remark = h('input', { type: 'text', maxLength: 300, placeholder: 'Remark (optional)', 'aria-label': 'Remark' });
    return h('div', { className: 'bar' }, h('span', { textContent: 'Your rating (visual quality, separate from approval):' }), pick, remark, h('button', { type: 'button', textContent: 'Save rating', onclick: guard(async () => { await ws('asset-rating', { digest: a.sha256, rating: Number(pick.value), remark: remark.value }); say(`Rating saved for ${a.name} version ${a.revision}.`); route(); }) }));
  };
  const improveBox = (a) => {
    const category = h('select', { 'aria-label': 'What kind of improvement' }, Object.entries(IMPROVE_KINDS).map(([k, t]) => h('option', { value: k, textContent: t }))), change = h('textarea', { rows: 2, maxLength: 400, placeholder: 'What should look or work differently?', 'aria-label': 'Desired change' }), scope = h('input', { type: 'text', maxLength: 200, placeholder: 'Scope (default: this version only)', 'aria-label': 'Scope' }), accept = h('input', { type: 'text', maxLength: 300, placeholder: 'Acceptance evidence you will attach', 'aria-label': 'Acceptance evidence' }), out = h('pre', { hidden: true, style: 'white-space:pre-wrap' }), panel = h('div', { hidden: true }, h('p', { className: 'muted', textContent: 'Creates a plain-text brief for an employee working in the asset repository. Nothing is run, changed or approved here.' }), category, change, scope, accept,
      h('button', { type: 'button', textContent: 'Create brief', onclick: guard(async () => {
        await ws('asset-improve', { digest: a.sha256, category: category.value, change: change.value, scope: scope.value, acceptance: accept.value });
        const q = new window.URLSearchParams({ digest: a.sha256, category: category.value, change: change.value, scope: scope.value, acceptance: accept.value });
        out.textContent = (await ws(`asset-brief?${q}`)).markdown; out.hidden = false; say('Improvement recorded and brief created.');
      }) }), h('button', { type: 'button', textContent: 'Copy brief', onclick: () => { if (out.textContent) navigator.clipboard?.writeText(out.textContent); } }), out);
    const open = h('button', { type: 'button', textContent: 'Improve this version', onclick: () => { panel.hidden = !panel.hidden; open.setAttribute('aria-expanded', String(!panel.hidden)); } });
    open.setAttribute('aria-expanded', 'false');
    return h('div', {}, open, panel);
  };
  const card = (a) => {
    const canvas = h('canvas', { width: 360, height: 220, role: 'img', 'aria-label': `${a.name} version ${a.revision} preview. Click to turn it.`, style: 'width:100%;background:#eef1f6;border-radius:8px;cursor:pointer' });
    const note = h('p', { className: 'muted', textContent: 'Loading the model preview…' });
    previewModel(canvas, a.sha256).then((ok) => { note.textContent = ok ? 'Click the picture to turn the model.' : 'This browser could not draw the model. Details below are still correct.'; });
    const details = h('div', { hidden: true }, h('ul', {}, [
      `Source: ${a.upstream}`, `Rights evidence: ${a.evidenceRef}`, `Allowed uses: ${a.permittedUses.join(', ')}`, `Triangles: ${a.triangles.toLocaleString()}${a.clips?.length ? `, ${a.clips.length} animations (${a.clips.join(', ')})` : ''}`,
      `Parts: ${a.parts.join(', ') || 'none'}. Anchors: ${a.anchors.join(', ') || 'none'}. Rig: ${a.rigFamily ?? 'none (rigid)'}`, `How it was made: ${a.recipe || 'not recorded'}`,
      `Known limits: ${a.knownLimits.join('; ') || 'none recorded'}`, `File fingerprint: ${a.sha256.slice(0, 16)}…`,
    ].map((t) => h('li', { textContent: t }))));
    const more = h('button', { type: 'button', textContent: 'Review details', onclick: () => { details.hidden = !details.hidden; more.setAttribute('aria-expanded', String(!details.hidden)); } });
    more.setAttribute('aria-expanded', 'false');
    const waiting = a.status === 'awaiting';
    const blocked = data.mayReview ? (a.ownSubmission ? 'You submitted this asset, so you cannot approve it.' : '') : 'Only a reviewer or the owner can decide.';
    return h('div', { className: 'card' }, h('h3', { textContent: `Version ${a.revision}` }), h('span', { className: 'tag', textContent: STATUS[a.status] ?? a.status }), canvas, note,
      h('div', {}, h('div', { textContent: `Source: ${SOURCE[a.creator] ?? a.creator}` }), h('div', { textContent: `Licence: ${a.license}` }), h('div', { textContent: `Size: ${kb(a.bytes)}` }), a.rejectedReason ? h('div', { className: 'err', textContent: `Rejected: ${a.rejectedReason}` }) : ''),
      h('div', { className: 'bar' }, more,
        waiting ? h('button', { className: 'main', type: 'button', textContent: 'Approve', disabled: Boolean(blocked), title: blocked, onclick: decide(a, 'approve') }) : '',
        waiting ? h('button', { type: 'button', textContent: 'Reject', disabled: Boolean(blocked), title: blocked, onclick: decide(a, 'reject') }) : ''),
      h('p', { className: 'muted', textContent: a.clips?.length ? `Can do: ${a.clips.join(', ')}.` : 'Static: no animation.' }),
      h('p', { className: 'muted', textContent: a.ratings.length ? `Human ratings: ${a.ratings.map((r) => `${r.rating}/5 by ${r.actor}${r.remark ? ': ' + r.remark : ''}`).join('; ')}` : 'No human rating yet (optional; a rating is not an approval).' }),
      blocked && waiting ? h('p', { className: 'muted', textContent: blocked }) : '', details, data.mayReview ? ratingBox(a) : '', data.mayImprove ? improveBox(a) : '');
  };
  const families = [...new Set(data.assets.map((a) => a.assetId))];
  const waitingCount = data.assets.filter((a) => a.status === 'awaiting').length;
  const KIND = { character: 'Characters', object: 'Objects', environment: 'Environments', material: 'Materials', motion: 'Motion' };
  const blocks = families.map((id) => {
    const versions = data.assets.filter((a) => a.assetId === id).sort((x, y) => x.revision - y.revision);
    const cmp = data.compare?.[id];
    const delta = cmp && versions.length > 1 ? h('p', { className: 'muted', textContent: `Version ${versions[0].revision} to ${versions.at(-1).revision}: ${cmp.compatible ? 'compatible (no parts, anchors or clips lost)' : `NOT compatible: ${cmp.issues.join('; ')}`}. Triangles ${versions[0].triangles.toLocaleString()} to ${versions.at(-1).triangles.toLocaleString()}, size ${kb(versions[0].bytes)} to ${kb(versions.at(-1).bytes)}. Same camera and light for each picture.` }) : '';
    return h('section', {}, h('h3', { textContent: `${versions[0].name}${versions.length > 1 ? ` (${versions.length} versions)` : ''}` }), delta, h('div', { className: 'grid' }, versions.map(card)));
  });
  const movable = (id) => data.assets.some((x) => x.assetId === id && x.clips?.length);
  const body = h('div', {});
  const kindFilter = h('select', { 'aria-label': 'Show kind' }, [['all', 'All kinds'], ...Object.entries(KIND)].map(([k, t]) => h('option', { value: k, textContent: t })));
  const moveFilter = h('input', { type: 'checkbox', id: 'only-movable' });
  const draw = () => body.replaceChildren(...Object.entries(KIND).map(([kind, title]) => {
    if (kindFilter.value !== 'all' && kindFilter.value !== kind) return [];
    const inKind = families.filter((id) => data.assets.find((a) => a.assetId === id).kind === kind && (!moveFilter.checked || movable(id)));
    return inKind.length ? [h('h2', { textContent: `${title} (${data.assets.filter((a) => a.kind === kind && inKind.includes(a.assetId)).length})` }), ...inKind.map((id) => blocks[families.indexOf(id)])] : [];
  }).flat());
  kindFilter.onchange = draw; moveFilter.onchange = draw; draw();
  const count = (st) => data.assets.filter((a) => a.status === st).length;
  return [h('h2', { textContent: '3D Assets' }), h('p', { className: 'muted', textContent: `${families.length} families, ${data.assets.length} versions: ${waitingCount} awaiting review, ${count('approved') + count('published')} approved, ${count('rejected')} rejected; ${families.filter(movable).length} families can open or move. Only approved versions can be used in a production. Nothing here is approved automatically.` }),
    h('div', { className: 'bar' }, h('label', { textContent: 'Kind ' }, kindFilter), h('label', { textContent: ' Can open or move ' }, moveFilter)), body];
}

/* ---------------- My Work, Review, record, Library ---------------- */
const rowsTable = (rows, empty) => (rows.length ? h('table', {}, h('tr', {}, ['Contribution', 'Method', 'Status', 'Updated'].map((t) => h('th', { textContent: t }))),
  rows.map((r) => h('tr', {}, h('td', {}, h('a', { href: `#record/${encodeURIComponent(r.key)}`, textContent: r.name })), h('td', { textContent: r.body.method ?? '-' }), h('td', { textContent: STATE[r.state] ?? r.state }), h('td', { textContent: String(r.updatedAt).slice(0, 16).replace('T', ' ') })))) : h('p', { className: 'muted', textContent: empty }));
async function work() {
  const d = await ws('work'), by = (...s) => d.rows.filter((r) => s.includes(r.state));
  return [h('h2', { textContent: 'Assigned to me' }), list(d.assignments.map((a) => `${a.key} (priority ${a.priority}, from ${a.by})`), 'No assignments. Pick a component in Explore.'),
    h('h2', { textContent: 'Needs changes' }), rowsTable(by('changes_requested'), 'Nothing to fix.'), h('h2', { textContent: 'Drafts' }), rowsTable(by('draft'), 'No drafts.'),
    h('h2', { textContent: 'Submitted' }), rowsTable(by('submitted', 'in_review'), 'Nothing waiting.'), h('h2', { textContent: 'Completed' }), rowsTable(by('approved', 'published', 'rejected', 'revoked', 'superseded'), 'Nothing completed yet.')];
}
async function review() {
  const d = await ws('queue');
  return [h('h2', { textContent: 'Waiting for review' }), rowsTable(d.rows.sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt))), 'The queue is empty.'), h('p', { className: 'muted', textContent: 'Oldest first. You cannot review your own contributions.' })];
}
async function record(keyEnc) {
  const key = decodeURIComponent(keyEnc), d = await api('/record?key=' + encodeURIComponent(key)), r = d.record, b = r.body;
  const own = b.requestedBy === me.actor || r.authorId === me.actor, out = [h('h2', { textContent: r.name }), h('p', {}, h('span', { className: 'tag', textContent: STATE[r.reviewState] ?? r.reviewState }), h('span', { className: 'muted', textContent: `revision ${r.revision} · ${b.method ?? ''} · by ${b.requestedBy ?? r.authorId}` }))];
  const vals = Object.entries(b).filter(([k]) => k.startsWith('p_'));
  if (b.beforeMedia && /^ws-[a-f0-9]{16}\/before$/.test(b.beforeMedia)) { const job = b.beforeMedia.slice(3, 19); out.push(h('div', { className: 'pair' }, ['before', 'after'].map((t) => h('figure', {}, h('video', { src: `/workshop/preview/${job}/${t}.mp4`, controls: true, muted: true, loop: true, playsInline: true }), h('figcaption', { className: 'muted', textContent: t === 'before' ? 'Current' : 'Candidate' }))))); }
  out.push(h('div', { className: 'cols' }, h('div', {}, h('h3', { textContent: 'Problem' }), h('p', { textContent: b.before || b.failure || '-' }), h('h3', { textContent: 'Expected' }), h('p', { textContent: b.after || '-' })),
    h('div', {}, h('h3', { textContent: 'Changed values' }), list(vals.map(([k, v]) => `${k.slice(2)} = ${v}`), 'No setting changes.'), h('h3', { textContent: 'Evidence' }), h('p', { className: 'muted', textContent: b.measurements || 'No preview attached.' }), b.assetDigests ? list(b.assetDigests.map((x) => `asset ${x.slice(0, 16)}…`), '') : null)));
  const bar = h('div', { className: 'bar' });
  if (b.method === 'develop') bar.append(h('button', { textContent: 'Show engineering brief', onclick: guard(async () => { const x = await ws('brief?key=' + encodeURIComponent(key)); out2.replaceChildren(h('pre', { textContent: x.markdown })); }) }));
  if (own && r.reviewState === 'draft' && b.component) bar.append(h('button', { textContent: 'Edit in Improve', onclick: () => {
    window.localStorage.setItem(`ws-draft-${me.actor}-${b.component}`, JSON.stringify({ step: 2, group: b.group, method: b.method, problem: b.before ?? '', expected: b.after ?? '', timecode: b.timestamp ?? '', defectClass: b.defectClass, typed: Object.fromEntries(vals.map(([k, v]) => [k.slice(2), v])), project: b.projectId ?? '', key, assets: b.assetDigests ?? [] }));
    window.location.hash = `#improve/${b.component}`;
  } }));
  if (own && r.reviewState === 'draft') bar.append(h('button', { className: 'main', textContent: 'Submit for review', onclick: guard(async () => { await ws('submit', { key }); route(); }) }));
  if (own && r.reviewState === 'changes_requested') bar.append(h('button', { className: 'main', textContent: 'Start a corrected revision', onclick: guard(async () => { const x = await ws('revise', { key, reason: 'addressing review notes' }); window.location.hash = `#record/${encodeURIComponent(x.key)}`; }) }));
  const out2 = h('div');
  if (has('owner', 'reviewer') && !own && ['submitted', 'in_review'].includes(r.reviewState)) {
    const note = h('textarea', { rows: 2, maxLength: 300, placeholder: 'Decision note (required)' }), rubric = h('div', {}, (await ws('queue')).rubric.map((k) => h('label', { style: 'font-weight:400' }, h('input', { type: 'checkbox', name: k }), ` ${k}`)));
    const risk = h('select', { 'aria-label': 'Risk level' }, ['MEDIUM', 'HIGH', 'LOW'].map((x) => h('option', { value: x, textContent: 'Risk ' + x })));
    const decide = (decision) => guard(async () => { await ws('decide', { key, decision, note: note.value, riskLevel: risk.value, rubric: Object.fromEntries([...rubric.querySelectorAll('input')].map((i) => [i.name, i.checked])), evidenceKind: 'observed' }); say(`Recorded: ${decision}.`); route(); });
    out.push(h('div', { className: 'box' }, h('h3', { textContent: 'Review' }), h('p', { className: 'muted', textContent: b.method === 'adjust' ? 'Production-eligible if approved: it can be made available to productions.' : 'Reference or brief: approval does not make anything usable in a film.' }), rubric, note, risk,
      h('div', { className: 'bar' }, h('button', { textContent: 'Request changes', onclick: decide('changes_requested') }), h('button', { textContent: 'Reject', onclick: decide('reject') }), h('button', { className: 'main', textContent: 'Approve', onclick: decide('approve') }))));
  }
  if (has('owner', 'publisher') && ['approved', 'published'].includes(r.reviewState) && vals.length) bar.append(h('button', { className: 'main', textContent: 'Make available to productions', onclick: guard(async () => { const x = await ws('project', { key }); say(`Profile ${x.profileId} v${x.version}${x.existing ? ' (already available)' : ''}. ${x.note}`); }) }));
  out.push(bar, out2, h('details', {}, h('summary', { textContent: 'History' }), list(d.audit.map((e) => `${String(e.at).slice(0, 16).replace('T', ' ')} ${e.actor} ${e.event}${e.detail ? ': ' + e.detail : ''}`), 'No history.')));
  return [h('p', {}, h('a', { href: '#work', textContent: '← My Work' })), ...out];
}
async function library() {
  const d = await ws('library');
  return [h('h2', { textContent: 'Approved contributions' }), rowsTable(d.rows, 'Nothing approved yet.'),
    h('h2', { textContent: 'Profiles available to productions' }), h('p', { className: 'muted' }, 'Pin a version on scenes in ', h('a', { href: '/', textContent: 'Create' }), '. Existing films keep the version they pinned.'),
    h('table', {}, h('tr', {}, ['Profile', 'Version', 'State', 'Source', 'Values'].map((t) => h('th', { textContent: t }))),
      d.profiles.flatMap((p) => p.versions.map((v) => h('tr', {}, h('td', { textContent: p.id }), h('td', { textContent: `v${v.version}` }), h('td', { textContent: v.review }), h('td', { textContent: v.source ? `Workshop ${v.source.key}` : 'before Workshop (legacy)' }), h('td', { textContent: Object.entries(v.params).map(([k, x]) => `${k}=${x}`).join(', ') }))))),
    h('details', {}, h('summary', { textContent: `Earlier dashboard pins (read only, ${d.legacyPins.history.length} history entries)` }), h('pre', { textContent: JSON.stringify(d.legacyPins, null, 1) }))];
}
boot().catch((e) => say(e.message, true));
