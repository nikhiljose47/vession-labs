/* global document, Event, navigator, requestAnimationFrame, setTimeout, createImageBitmap, FileReader, Blob, URL, fetch */
// Steps 3 and 4 of video Create: the scene plan and the scene editor. Pictures come from the real compiled lesson
// in the real player; there is no second renderer. All author and AI text goes in as text or form values.
import { DATA_KINDS, SAMPLE_POPULATION, parseData } from './data.mjs';
import { api, compileLessonText } from './generation.js';
import { playBytes, stopPlayer } from './player.js';
import { ASSETS, buildLesson, headlineFit } from './recipes.mjs';
import { EXPRESSIONS, POSES } from './art-vector.mjs';
import { PROJECT_LIMITS } from './project.mjs';
import { CAMERAS, MAX_SCENE_SHOTS } from './shots.mjs';
import { buildScenePrompt, checkSceneReply, editScene, planProblems, planStoryboard, sceneText, suggestHeadline, syncScenes } from './storyboard.mjs';
import { h, toast } from './ui.js';
import { BLOCKS, blocksFor, chooseBlock, resetVisuals } from './templates.mjs';
import { savePanel } from './reuse.js';

const built = new Map(); // project id -> {revision, ref, bytes, thumbs}
const chosen = new Map(); // project id -> selected scene id
let queue = Promise.resolve(); // one compile at a time: the local server runs one job

const paint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const total = (project) => Math.round(project.scenes.reduce((n, s) => n + s.durationMs, 0) / 1000);

/** One still per scene, taken near its end from the real player, off screen. */
async function takeStills(project, bytes, count = project.scenes.length) {
  const host = h('div', { 'aria-hidden': 'true', style: 'position:fixed;left:-10000px;top:0;width:480px' });
  document.body.append(host);
  const stills = [];
  const kept = new Map();
  try {
    const { controller } = await playBytes(host, bytes);
    let start = 0;
    for (const scene of project.scenes.slice(0, count)) {
      await controller.seek((start + scene.durationMs * 0.9) / 1000);
      await paint();
      const board = [...host.querySelectorAll('.vp-stage svg')].find((s) => s.getBoundingClientRect().width > 100);
      const copy = board ? board.cloneNode(true) : null;
      // The player frees its picture URLs when it stops, so a still keeps its own.
      for (const image of copy?.querySelectorAll('image') ?? []) {
        const href = image.getAttribute('href');
        if (!href?.startsWith('blob:')) continue;
        if (!kept.has(href)) kept.set(href, URL.createObjectURL(await (await fetch(href)).blob()));
        image.setAttribute('href', kept.get(href));
      }
      stills.push(copy);
      start += scene.durationMs;
    }
  } finally { stopPlayer(); host.remove(); }
  return stills;
}

/** The compiled lesson for the project as it is now. Reused until the project changes. */
export function compiled(ctx) {
  const run = async () => {
    const project = ctx.project();
    const have = built.get(project.id);
    if (have?.revision === project.revision) return have;
    // The map outline is fetched only for videos that show a map.
    const land = project.scenes.some((s) => s.data?.kind === 'map') ? (await import('./land.mjs')).LAND : null;
    const result = await compileLessonText(JSON.stringify(buildLesson(project, { land })));
    if (!result.ok) throw new Error(result.errors.join(' '));
    let thumbs = [];
    try { thumbs = await takeStills(project, result.bytes); } catch { /* the cards say the picture is not available */ }
    const made = { revision: project.revision, ref: result.ref, bytes: result.bytes, thumbs };
    built.set(project.id, made);
    if (ctx.project().revision === project.revision) ctx.update({ compiled: { ref: result.ref, revision: project.revision } }, { sameRevision: true });
    return made;
  };
  queue = queue.then(run, run);
  return queue;
}

const samples = new Map(); // key -> Promise of one still
/** The first frame of a template's own sample video, from the same compiler and player. Cached by what it shows. */
export function sampleStill(project, key) {
  if (!samples.has(key)) {
    const run = async () => {
      const result = await compileLessonText(JSON.stringify(buildLesson(project)));
      if (!result.ok) throw new Error(result.errors.join(' '));
      return (await takeStills(project, result.bytes, 1))[0];
    };
    queue = queue.then(run, run);
    samples.set(key, queue.catch((error) => { samples.delete(key); throw error; }));
  }
  return samples.get(key);
}

export function still(thumb, label, project) {
  const box = h('div', { class: `still ${project.aspect === '9:16' ? 'tall' : 'wide'}`, role: 'img', 'aria-label': label });
  if (thumb) { const copy = thumb.cloneNode(true); copy.setAttribute('aria-hidden', 'true'); copy.setAttribute('style', 'position:static;display:block;width:100%;height:100%'); copy.removeAttribute('class'); copy.removeAttribute('width'); copy.removeAttribute('height');
    // The player fits the board into its own window; a still shows the whole frame instead.
    copy.setAttribute('viewBox', project.aspect === '9:16' ? '0 0 720 1280' : '0 0 1280 720');
    for (const layer of copy.querySelectorAll(':scope > g[transform]')) layer.removeAttribute('transform');
    box.append(copy); } else box.append(h('span', { class: 'small muted', text: 'Draft: no picture yet' }));
  return box;
}

function sceneOps(ctx, index, count, scene) {
  const act = (action) => {
    const changes = editScene(ctx.project(), action, index);
    if (!changes) { toast('That is not possible for this scene.'); return; }
    ctx.update(changes, { keepUndo: true, redraw: true });
  };
  let armed = false;
  const button = (action, label, disabled = false) => h('button', { class: 'btn sm quiet', type: 'button', id: `${action}-${scene.id}`, 'aria-label': `${label}, scene ${index + 1}`, disabled, onclick: () => act(action) }, label);
  return h('div', { class: 'row' }, button('up', 'Move up', index === 0), button('down', 'Move down', index === count - 1),
    button('split', 'Split', scene.blockIds.length < 2), button('merge', 'Join next', index === count - 1), button('duplicate', 'Duplicate'),
    h('button', { class: 'btn sm quiet', type: 'button', id: `delete-${scene.id}`, 'aria-label': `Delete scene ${index + 1} and its words`, disabled: count === 1,
      onclick: (e) => { if (!armed) { armed = true; e.currentTarget.textContent = 'Delete its words too?'; return; } act('delete'); } }, 'Delete'));
}

/** Narration, headline and duration of one scene. Typing saves; it never redraws the page. */
function sceneFields(ctx, scene, onChange) {
  const patch = (changes) => { ctx.update({ scenes: ctx.project().scenes.map((s) => (s.id === scene.id ? { ...s, ...changes } : s)) }); onChange(); };
  const words = scene.blockIds.map((id, i) => {
    const block = ctx.project().blocks.find((b) => b.id === id);
    return ctx.textField(`n-${id}`, scene.blockIds.length > 1 ? `Narration, part ${i + 1}` : 'Narration', block.text.trimEnd(), PROJECT_LIMITS.script, (value) => {
      const blocks = ctx.project().blocks.map((b) => (b.id === id ? { ...b, text: value.replace(/\s*$/, '') + /\s*$/.exec(b.text)[0] } : b));
      ctx.update({ blocks, script: blocks.map((b) => b.text).join('') });
      // A headline and length that still follow the script are refreshed with it.
      ctx.update({ scenes: syncScenes(ctx.project()) });
      const now = ctx.project().scenes.find((s) => s.id === scene.id);
      const head = document.getElementById(`h-${scene.id}`); const time = document.getElementById(`d-${scene.id}`);
      if (now && head) head.value = now.onScreenText;
      if (now && time) time.value = String(now.durationMs / 1000);
      showFit();
      onChange();
    }, { area: true });
  });
  const seconds = h('input', { type: 'number', id: `d-${scene.id}`, min: String(PROJECT_LIMITS.minSceneMs / 1000), max: String(PROJECT_LIMITS.maxSceneMs / 1000), step: '0.5', value: String(scene.durationMs / 1000) });
  seconds.addEventListener('change', () => { patch({ durationMs: Number(seconds.value) * 1000, autoTime: false }); });
  // Long words on screen are shown smaller; a shorter line is only ever suggested, never applied unasked.
  const advice = h('div', { 'aria-live': 'polite' });
  const showFit = () => {
    const project = ctx.project(); const now = project.scenes.find((s) => s.id === scene.id);
    if (!now) return;
    const check = (t) => headlineFit(t, project.aspect, project.themeId, Boolean(now.data));
    const fit = check(now.onScreenText);
    if (!fit.cut && fit.size >= fit.base) { advice.replaceChildren(); return; }
    const better = suggestHeadline(now.onScreenText, (t) => { const f = check(t); return !f.cut && f.size >= Math.min(fit.base - 4, f.base); });
    advice.replaceChildren(h('p', { class: `small note${fit.cut ? ' warn' : ''}`, text: fit.cut ? 'Too long to show in full: the end is cut. Please shorten it.' : 'A long headline: it is shown in full, in smaller type.' }),
      better ? h('p', { class: 'small' }, `Suggested: “${better.text}”. Leaves out: “${better.left}”. `, h('button', { class: 'btn sm', type: 'button', id: `short-${scene.id}`, onclick: () => {
        patch({ onScreenText: better.text, autoText: false });
        const el = document.getElementById(`h-${scene.id}`); if (el) el.value = better.text;
        showFit();
      } }, 'Use the shorter line')) : h('p', { class: 'small muted', text: 'No shorter version keeps every number and name. Edit it yourself if you want it larger.' }));
  };
  showFit();
  return [words, ctx.textField(`h-${scene.id}`, 'Words on screen', scene.onScreenText, PROJECT_LIMITS.text, (v) => { patch({ onScreenText: v, autoText: false }); showFit(); }), advice, h('label', { for: `d-${scene.id}`, text: 'Seconds' }), seconds];
}

function assistant(ctx) {
  const reply = h('textarea', { id: 'plan-reply', class: 'mono', maxlength: '30000' });
  const result = h('div', { 'aria-live': 'polite' });
  const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast(ok); } catch { result.replaceChildren(h('p', { class: 'small', text: 'Copy this:' }), h('pre', { class: 'out', text })); } };
  return h('details', { class: 'adv' }, h('summary', { text: 'Improve the visuals with my AI tool (optional)' }),
    h('p', { class: 'small', text: 'Copy the request, open your AI tool, paste it, then paste the reply here. Your script is not changed. Vession sends nothing.' }),
    h('button', { class: 'btn sm', type: 'button', onclick: () => copy(buildScenePrompt(ctx.project()), 'Request copied') }, 'Copy request'),
    h('label', { for: 'plan-reply', text: 'Reply from your AI tool' }), reply,
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn sm', type: 'button', onclick: () => {
      const checked = checkSceneReply(ctx.project(), reply.value);
      if (!checked.ok) {
        result.replaceChildren(h('p', { class: 'note bad', text: 'Nothing was changed. The reply needs fixing:' }), h('ul', { class: 'list' }, checked.errors.map((t) => h('li', { text: t }))),
          h('button', { class: 'btn sm', type: 'button', onclick: () => copy(checked.repair, 'Correction request copied') }, 'Copy a correction request'));
        return;
      }
      ctx.update({ scenes: checked.scenes }, { keepUndo: true, redraw: true }); toast(`${checked.count} scene(s) updated`);
    } }, 'Check reply')), result);
}

export function planStep(ctx) {
  const project = ctx.project();
  const status = h('p', { class: 'small muted', role: 'status', text: 'Drawing scene pictures…' });
  const frames = project.scenes.map((_, i) => h('div', {}, still(null, `Scene ${i + 1}, draft`, project)));
  const problems = h('div', { 'aria-live': 'polite' });
  const showProblems = () => problems.replaceChildren(...planProblems(ctx.project()).map((t) => h('p', { class: 'note warn', text: t })));
  const stale = () => { status.textContent = 'Changed: pictures update when you open Preview & edit or press Redraw.'; showProblems(); };
  const drawStills = async () => {
    status.textContent = 'Drawing scene pictures…';
    try {
      const made = await compiled(ctx);
      if (!status.isConnected || made.revision !== ctx.project().revision) return;
      frames.forEach((frame, i) => frame.replaceChildren(still(made.thumbs[i], `Picture of scene ${i + 1}`, ctx.project())));
      status.textContent = 'Pictures are real frames from your video.';
    } catch (error) { if (status.isConnected) status.textContent = `The pictures could not be drawn: ${error.message}`; }
  };
  setTimeout(drawStills, 0);
  showProblems();
  return [h('h1', { style: 'font-size:2rem', text: 'Your scene plan' }), h('p', { class: 'muted', text: `${project.scenes.length} scene(s) · about ${total(project)} s (estimate)` }), status,
    h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: drawStills }, 'Redraw pictures'),
      h('button', { class: 'btn sm quiet', type: 'button', onclick: () => ctx.update({ scenes: planStoryboard(ctx.project()) }, { keepUndo: true, redraw: true }) }, 'Start the plan again'), ctx.undoButton()),
    project.scenes.map((scene, i) => h('section', { class: 'section-card scene', 'aria-label': `Scene ${i + 1}` }, frames[i],
      h('div', {}, h('h2', { style: 'font-size:1.1rem', text: `Scene ${i + 1}` }), sceneFields(ctx, scene, stale),
        ctx.textField(`v-${scene.id}`, 'Visual note (for you and your AI tool)', scene.visualNote, PROJECT_LIMITS.text, (v) => ctx.update({ scenes: ctx.project().scenes.map((s) => (s.id === scene.id ? { ...s, visualNote: v } : s)) })),
        sceneOps(ctx, i, project.scenes.length, scene)))),
    problems, assistant(ctx),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: ctx.url(project.id, 2), text: 'Back' }), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => ctx.go(ctx.url(project.id, 4)) }, 'Fine-tune scenes'), h('button', { class: 'btn primary', type: 'button', id: 'make-video', onclick: () => ctx.go(`${ctx.url(project.id, 5)}&make=1`) }, 'Make video')))];
}

/** The player for the current compiled video, with an honest "out of date" state. */
export function previewPanel(ctx, startScene = 0, onBuilt = () => {}) {
  const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Video preview', style: ctx.project().aspect === '9:16' ? 'max-width:360px;margin:0 auto' : '' });
  const status = h('p', { class: 'small muted', role: 'status', text: 'Building your preview…' });
  const refresh = h('button', { class: 'btn sm', type: 'button', onclick: () => load() }, 'Refresh preview');
  async function load() {
    status.textContent = 'Building your preview…'; refresh.disabled = true;
    try {
      const made = await compiled(ctx);
      if (!host.isConnected) return;
      if (made.revision !== ctx.project().revision) { await load(); return; } // changed while building: build again
      const { controller } = await playBytes(host, made.bytes);
      const before = ctx.project().scenes.slice(0, startScene).reduce((n, s) => n + s.durationMs, 0);
      // Show the chosen scene once its pictures have arrived.
      const shown = ctx.project().scenes[startScene];
      if (shown) await controller.seek((before + Math.min(1500, shown.durationMs * 0.6)) / 1000);
      status.textContent = 'Preview is up to date.';
      onBuilt(made);
    } catch (error) { status.textContent = `The preview could not be built: ${error.message}`; } finally { refresh.disabled = false; }
  }
  setTimeout(load, 0);
  return { node: h('div', {}, host, h('div', { class: 'row' }, status, refresh)), stale: () => { status.textContent = 'Preview is out of date. Press Refresh preview.'; } };
}

/** Redrawn in the browser so camera metadata (location, device) never reaches the project. */
export async function uploadPhoto(file, ratio, credit) {
  const image = await createImageBitmap(file);
  let [w, high] = [image.width, image.height];
  if (ratio) { if (w / high > ratio) w = Math.round(high * ratio); else high = Math.round(w / ratio); }
  const k = Math.min(1, 1600 / Math.max(w, high));
  const canvas = h('canvas', { width: String(Math.max(1, Math.round(w * k))), height: String(Math.max(1, Math.round(high * k))) });
  canvas.getContext('2d').drawImage(image, (image.width - w) / 2, (image.height - high) / 2, w, high, 0, 0, canvas.width, canvas.height);
  const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise((done) => canvas.toBlob(done, mime, 0.9));
  const data = await new Promise((done) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
  const saved = await api('/api/image-upload', { data });
  return { ...saved, w: canvas.width, h: canvas.height, credit };
}

function photoPanel(ctx) {
  const photo = ctx.project().photo;
  const file = h('input', { type: 'file', id: 'photo-file', accept: 'image/png,image/jpeg' });
  const crop = h('select', { id: 'photo-crop' }, [['', 'Keep the whole picture'], ['1', 'Crop square'], ['0.8', 'Crop 4:5 (tall)']].map(([v, t]) => h('option', { value: v, text: t })));
  const credit = h('input', { type: 'text', id: 'photo-credit', maxlength: '160', value: photo?.credit ?? '' });
  const mine = h('input', { type: 'checkbox', id: 'photo-rights' });
  const state = h('p', { class: 'small', role: 'status', text: photo ? `Picture added (${photo.w} × ${photo.h}). Choose it as the main picture of a scene.` : 'No picture added.' });
  const add = async () => {
    if (!file.files[0]) { state.textContent = 'Choose a PNG or JPEG first.'; return; }
    if (!mine.checked || !credit.value.trim()) { state.textContent = 'Say who made it and confirm you may use it.'; return; }
    try {
      state.textContent = 'Adding…';
      ctx.update({ photo: await uploadPhoto(file.files[0], Number(crop.value), credit.value.trim()) }, { keepUndo: true, redraw: true });
    } catch (error) { state.textContent = `The picture could not be added: ${error.message}`; }
  };
  return h('details', { class: 'adv' }, h('summary', { text: 'My own picture (product photo)' }),
    h('label', { for: 'photo-file', text: 'PNG or JPEG' }), file, h('label', { for: 'photo-crop', text: 'Crop' }), crop,
    h('label', { for: 'photo-credit', text: 'Credit and licence (for example: my own photo)' }), credit,
    h('label', { class: 'row' }, mine, ' I own this picture or may use and share it'),
    h('button', { class: 'btn sm', type: 'button', onclick: add }, photo ? 'Replace picture' : 'Add picture'), state);
}

const sceneNow = (ctx, id) => ctx.project().scenes.find((s) => s.id === id);

function dataPanel(ctx, scene, patch) {
  const data = scene.data;
  const problems = h('ul', { class: 'list', 'aria-live': 'polite' });
  const show = (d) => problems.replaceChildren(...parseData(d).errors.slice(0, 4).map((t) => h('li', { text: t })));
  const kind = h('select', { id: 'data-kind' }, h('option', { value: '', text: 'None' }), Object.entries(DATA_KINDS).map(([id, k]) => h('option', { value: id, text: k.label })));
  kind.value = data?.kind ?? '';
  const change = (changes) => { const next = { ...sceneNow(ctx, scene.id).data, ...changes }; patch({ data: next }); show(next); };
  kind.addEventListener('change', () => { patch({ data: kind.value ? { title: '', unit: '', source: '', text: '', route: false, ...sceneNow(ctx, scene.id).data, kind: kind.value } : null }); ctx.draw(); });
  const out = [h('label', { for: 'data-kind', text: 'Show evidence instead of pictures' }), kind];
  if (data) {
    show(data);
    const route = h('input', { type: 'checkbox', id: 'data-route', checked: data.route });
    route.addEventListener('change', () => change({ route: route.checked }));
    out.push(ctx.textField('data-title', 'Title', data.title, 90, (v) => change({ title: v })),
      h('p', { class: 'hint', text: DATA_KINDS[data.kind].hint }),
      ctx.textField('data-text', 'Rows', data.text, 2000, (v) => change({ text: v }), { area: true }),
      data.kind === 'line' || data.kind === 'bar' ? ctx.textField('data-unit', 'Unit', data.unit, 30, (v) => change({ unit: v })) : null,
      data.kind === 'map' ? h('label', { class: 'row' }, route, ' Join the places in order (a schematic route)') : null,
      ctx.textField('data-source', 'Source and date', data.source, 160, (v) => change({ source: v })), problems);
  }
  out.push(h('button', { class: 'btn sm quiet', type: 'button', onclick: () => { patch({ data: { ...SAMPLE_POPULATION } }); ctx.draw(); } }, 'Use sample: India population (World Bank)'));
  return h('details', { class: 'adv', open: Boolean(data) }, h('summary', { text: 'Chart, timeline or map' }), out);
}

/** One camera choice per shot; the shots share the scene's time equally. No choice leaves the recipe's camera. */
function shotPanel(ctx, scene, patch) {
  const shots = scene.shots ?? [];
  const set = (next) => { patch({ shots: next }); ctx.draw(); };
  const length = Math.round((scene.durationMs / Math.max(1, shots.length)) / 100) / 10;
  const rows = shots.map((camera, i) => {
    const el = h('select', { id: `shot-${i}` }, Object.entries(CAMERAS).map(([v, t]) => h('option', { value: v, text: t })));
    el.value = camera;
    el.addEventListener('change', () => set(shots.map((c, j) => (j === i ? el.value : c))));
    return h('div', {}, h('label', { for: `shot-${i}`, text: `Shot ${i + 1}, from ${(i * length).toFixed(1)} s, about ${length} s` }), el,
      h('button', { class: 'btn sm quiet', type: 'button', id: `shot-remove-${i}`, onclick: () => set(shots.filter((_, j) => j !== i)) }, `Remove shot ${i + 1}`));
  });
  return h('details', { class: 'adv', open: shots.length > 0 }, h('summary', { text: 'Camera shots' }),
    h('p', { class: 'hint', text: 'Each shot starts with a cut. The picture and words stay as they are; only the view changes. A detail shot may crop the words on screen.' }),
    rows, h('button', { class: 'btn sm', type: 'button', id: 'shot-add', disabled: shots.length >= MAX_SCENE_SHOTS, onclick: () => set([...shots, shots.length ? 'detail' : 'wide']) }, 'Add a shot'));
}

function layerPanel(ctx, scene, patch) {
  const rows = [['midground', 'Place'], ['subject', 'Main picture'], ['foreground', 'Foreground object']].flatMap(([role, label]) => {
    const now = () => ({ dx: 0, dy: 0, scale: 100, hidden: false, ...sceneNow(ctx, scene.id).adjust[role] });
    const set = (changes) => patch({ adjust: { ...sceneNow(ctx, scene.id).adjust, [role]: { ...now(), ...changes } } });
    const number = (key, text, min, max) => {
      const el = h('input', { type: 'number', id: `l-${role}-${key}`, min: String(min), max: String(max), step: '5', value: String(now()[key]) });
      el.addEventListener('change', () => set({ [key]: Number(el.value) }));
      return h('label', {}, text, el);
    };
    const hidden = h('input', { type: 'checkbox', id: `l-${role}-hide`, checked: now().hidden });
    hidden.addEventListener('change', () => set({ hidden: hidden.checked }));
    return [h('h3', { style: 'font-size:1rem', text: label }), h('div', { class: 'row' }, number('dx', 'Right %', -50, 50), number('dy', 'Down %', -50, 50), number('scale', 'Size %', 30, 200), h('label', {}, hidden, ' Hide'))];
  });
  return h('details', { class: 'adv' }, h('summary', { text: 'Move, resize or hide layers' }), rows);
}

const pictures = new Map(); // sha -> blob URL
async function pictureUrl(a) {
  if (!pictures.has(a.sha)) pictures.set(a.sha, URL.createObjectURL(new Blob([await api(`/api/image-asset?sha=${a.sha}`)], { type: a.mime })));
  return pictures.get(a.sha);
}

/** A grid of the ready-made pictures for one role; loaded only when opened. */
function thumbnails(role, pick) {
  const grid = h('div', { class: 'thumbs' });
  const box = h('details', { class: 'adv' }, h('summary', { text: role === 'subject' ? 'Browse characters' : 'Browse places' }), grid);
  box.addEventListener('toggle', () => {
    if (!box.open || grid.childElementCount) return;
    for (const [id, a] of Object.entries(ASSETS).filter(([, x]) => x.role === role && x.sha)) {
      const image = h('img', { alt: '', loading: 'lazy' });
      const mime = a.mime ?? 'image/jpeg';
      pictureUrl({ sha: a.sha, mime }).then((url) => { image.src = url; }, () => {});
      grid.append(h('button', { type: 'button', title: a.label, onclick: () => pick(id) }, image, h('span', { text: a.label })));
    }
  });
  return box;
}

export function editStep(ctx) {
  const project = ctx.project();
  const index = Math.max(0, project.scenes.findIndex((s) => s.id === chosen.get(project.id)));
  const scene = project.scenes[index];
  const thumbs = project.scenes.map(() => h('span', {}));
  const preview = previewPanel(ctx, index, (made) => thumbs.forEach((t, i) => t.replaceChildren(still(made.thumbs[i], '', ctx.project()))));
  // What the author changes here is marked as theirs, so a new look or template keeps it.
  const patch = (changes, ...own) => {
    const marks = [...own, ...['layout', 'adjust', 'data', 'cast'].filter((k) => Object.hasOwn(changes, k))];
    ctx.update({ scenes: ctx.project().scenes.map((s) => (s.id === scene.id ? { ...s, ...changes, own: [...new Set([...s.own, ...marks])] } : s)) }, { keepUndo: true });
    preview.stale();
  };
  const useBlock = (blockId, all) => {
    ctx.update({ scenes: ctx.project().scenes.map((s) => (s.id === scene.id || (all && !s.data) ? chooseBlock(s, blockId) : s)) }, { keepUndo: true, redraw: true });
  };

  const picture = (role, label) => {
    const el = h('select', { id: `p-${role}` }, h('option', { value: '', text: 'Chosen for you' }), [...new Set(Object.values(ASSETS).filter((a) => a.role === role).map((a) => a.group ?? 'Products'))].map((group) => h('optgroup', { label: group }, Object.entries(ASSETS).filter(([, a]) => a.role === role && (a.group ?? 'Products') === group).map(([id, a]) => h('option', { value: id, text: a.label })))), role === 'subject' && ctx.project().photo ? h('option', { value: 'photo', text: 'My picture' }) : null);
    const roleOf = (id) => (id === 'photo' ? 'subject' : ASSETS[id]?.role);
    el.value = scene.layers.find((l) => roleOf(l.assetId) === role)?.assetId ?? '';
    el.addEventListener('change', () => {
      const rest = ctx.project().scenes[index].layers.filter((l) => roleOf(l.assetId) !== role);
      patch({ layers: el.value ? [...rest, { role, assetId: el.value, motion: 'none' }] : rest }, 'pictures');
    });
    return [h('label', { for: `p-${role}`, text: label }), el, role === 'foreground' ? null : thumbnails(role, (id) => { el.value = id; el.dispatchEvent(new Event('change')); })];
  };
  const select = (id, label, options, value, onPick) => {
    const el = h('select', { id }, options.map(([v, t]) => h('option', { value: v, text: t })));
    el.value = value; el.addEventListener('change', () => onPick(el.value));
    return [h('label', { for: id, text: label }), el];
  };
  const motion = scene.layers.find((l) => l.motion !== 'none')?.motion ?? '';
  const drawn = project.themeId !== 'whiteboard' && !scene.data;
  const inspector = h('div', { class: 'panel' }, h('h2', { style: 'font-size:1.2rem', text: `Scene ${index + 1} of ${project.scenes.length}` }),
    sceneFields(ctx, scene, preview.stale),
    select('block', 'Scene layout', [['', 'Automatic'], ...blocksFor(project.themeId).map(([id, b]) => [id, b.label])], BLOCKS[scene.block]?.themes.includes(project.themeId) ? scene.block : '', (v) => useBlock(v, false)),
    scene.block && scene.block !== 'evidence' && project.scenes.length > 1 ? h('button', { class: 'btn sm', type: 'button', id: 'block-all', onclick: () => useBlock(scene.block, true) }, `Apply this layout to all ${project.scenes.filter((s) => !s.data).length} picture scenes`) : null,
    drawn ? [picture('subject', 'Main picture'),
      select('pose', 'Pose (drawn characters)', Object.entries(POSES), scene.cast.pose, (v) => patch({ cast: { ...sceneNow(ctx, scene.id).cast, pose: v } })),
      select('expression', 'Expression (drawn characters)', Object.entries(EXPRESSIONS), scene.cast.expression, (v) => patch({ cast: { ...sceneNow(ctx, scene.id).cast, expression: v } })),
      project.themeId !== 'product-showcase' ? picture('midground', 'Place') : null, picture('foreground', 'Foreground object'),
      select('layout', 'Layout', [['auto', 'Automatic'], ['left', 'Picture on the left'], ['center', 'Picture in the middle'], ['right', 'Picture on the right']], scene.layout, (v) => patch({ layout: v })),
      select('motion', 'Movement', [['', 'Automatic'], ['enter', 'Enter from the side'], ['drift', 'Slow drift'], ['reveal', 'Fade in'], ['pan', 'Pan with depth (parallax)'], ['still', 'Hold still'], ['bob', 'Talking nod']], motion, (v) => {
        const layers = ctx.project().scenes[index].layers.filter((l) => l.assetId).map((l) => ({ ...l, motion: 'none' }));
        patch({ layers: v ? [...layers, { role: 'overlay', assetId: null, motion: v }] : layers }, 'motion');
      }), layerPanel(ctx, scene, patch), photoPanel(ctx)] : scene.data ? null : h('p', { class: 'hint', text: 'The whiteboard draws sums such as 2 × 3 and fractions such as 1/2 from your words.' }),
    dataPanel(ctx, scene, patch),
    shotPanel(ctx, scene, patch),
    h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'btn sm quiet', type: 'button', id: 'reset-scene', onclick: () => { ctx.update({ scenes: resetVisuals(ctx.project(), scene.id) }, { keepUndo: true, redraw: true }); } }, 'Reset pictures'), ctx.undoButton()),
    savePanel(ctx));

  const list = h('ol', { class: 'strip', 'aria-label': 'Scenes' }, project.scenes.map((s, i) => h('li', {},
    h('button', { type: 'button', id: `pick-${s.id}`, 'aria-current': i === index ? 'true' : 'false', onclick: () => { chosen.set(project.id, s.id); ctx.draw(); } },
      thumbs[i], h('span', { text: `${i + 1}. ${s.onScreenText || sceneText(ctx.project(), s).trim().slice(0, 30)}` })))));
  const made = built.get(project.id);
  if (made) thumbs.forEach((t, i) => t.replaceChildren(still(made.thumbs[i], '', project)));
  return [h('h1', { style: 'font-size:2rem', text: 'Edit video' }), h('div', { class: 'editor' }, h('div', {}, preview.node, list), inspector),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: ctx.url(project.id, 3), text: 'Back' }), h('button', { class: 'btn primary', type: 'button', onclick: () => ctx.go(ctx.url(project.id, 5)) }, 'Get video'))];
}

