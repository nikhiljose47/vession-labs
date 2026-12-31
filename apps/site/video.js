/* global document, window, location, URLSearchParams, setTimeout, Blob, URL */
// Step 5: export an MP4 with the existing local exporter and download it. Local only; nothing is uploaded.
import { compiled, previewPanel } from './editor.js';
import { api } from './generation.js';
import { planProblems } from './storyboard.mjs';
import { h } from './ui.js';
import { videoName } from './file-name.mjs';
import { titleOf } from './project.mjs';
import { savePanel } from './reuse.js';
import { PURPOSE_CARDS } from './purposes.mjs';
import { STATE_TEXT, filmIdOf, makeFilm, planParts } from './film.js';
import { loadRecord } from './journey.js';

const KEY = 'vession.create.exports.v1';
const memory = (() => { try { return JSON.parse(window.sessionStorage.getItem(KEY) ?? '{}'); } catch { return {}; } })(); // project id -> {job, revision, file}
const remember = () => { try { window.sessionStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* optional */ } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(file, title) {
  const bytes = await api(`/api/video?name=${encodeURIComponent(file)}`);
  const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })), download: videoName(title, file) });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function videoStep(ctx) {
  const project = ctx.project();
  const preview = previewPanel(ctx);
  const state = h('p', { role: 'status', 'aria-live': 'polite' });
  const errors = h('div', { role: 'alert' });
  const buttons = h('div', { class: 'row' });
  const quality = h('select', { id: 'quality' }, h('option', { value: '720p', text: 'Standard (720p)' }), h('option', { value: '1080p', text: 'High quality (1080p)' }));
  // Pack 03: optional professional renderer (Blender). Shown only when the local worker is configured; native stays the default and nothing switches silently.
  const backend = h('select', { id: 'backend', 'aria-label': 'Rendering' }, h('option', { value: 'native', text: 'Standard (built in)' }));
  const backendRow = h('p', { class: 'note', hidden: true }, 'Rendering: ', backend, ' Professional is slower, has no sound or on-screen text yet, and only suits 3D scenes with approved assets.');
  api('/api/blender-status').then((s) => { if (s?.available) { backend.append(h('option', { value: 'blender', text: `Professional (Blender ${s.version})` })); backendRow.hidden = false; frameRow.hidden = false; project.scenes.forEach((sc, i) => sceneSel.append(h('option', { value: String(i), text: `Scene ${i + 1}` }))); } }).catch(() => {});
  // Pack 03: look at ONE professional frame of the chosen scene (same revision, same backend) before making the whole video.
  const sceneSel = h('select', { id: 'inspect-scene', 'aria-label': 'Scene to check' });
  const frameOut = h('div', { role: 'status', 'aria-live': 'polite' });
  const frameRow = h('div', { class: 'note', hidden: true }, 'Check one frame before making the video: ', sceneSel, h('button', { class: 'btn', type: 'button', id: 'inspect-frame', onclick: async () => {
    frameOut.textContent = 'Drawing one professional frame…';
    try {
      const made = await compiled(ctx), at = ctx.project().scenes.slice(0, Number(sceneSel.value)).reduce((n, s) => n + s.durationMs, 0) / 1000 + ctx.project().scenes[Number(sceneSel.value)].durationMs / 2000;
      const job = await api('/api/run', { action: 'inspect-frame', ref: made.ref, seconds: at, aspect: project.aspect });
      let j; do { await wait(800); j = await api(`/api/job?id=${encodeURIComponent(job.id)}`); } while (j.status === 'running');
      if (j.exitCode !== 0 || !j.file) { frameOut.replaceChildren(h('p', { class: 'note bad', text: `This frame could not be drawn. ${String(j.output).split(String.fromCharCode(10)).filter((l) => /REFUSED|FAILED/.test(l)).pop() ?? ''}` })); return; }
      const bytes = await api(`/api/video?name=${encodeURIComponent(j.file)}`);
      frameOut.replaceChildren(h('img', { alt: `Professional frame of scene ${Number(sceneSel.value) + 1}, middle moment`, style: 'max-width:100%', src: URL.createObjectURL(new Blob([bytes], { type: 'image/png' })) }), h('p', { class: 'note', text: 'One frame from the professional renderer. Sound and on-screen text are not shown. Change the scene wording or look, then check again.' }));
    } catch (e) { frameOut.replaceChildren(h('p', { class: 'note bad', text: e.message })); }
  } }, 'Check one frame'), frameOut);
  // A long story (more than one 2D video can hold) is made in parts behind this same button: saved state, resume, one part again, simple progress.
  const rec = loadRecord(project.id), film = rec.film === true && Boolean(rec.storyId);
  const partsBox = h('div', { class: 'film-parts', role: 'status', 'aria-live': 'polite' });
  const bar = h('progress', { max: '100', value: '0', hidden: true, 'aria-label': 'Progress of your film' });
  let filmRunning = false;
  const showParts = (parts = [], warnings = []) => partsBox.replaceChildren(
    h('ol', { class: 'scene-list' }, parts.map((p) => h('li', {}, `${p.label} · ${Math.round(p.seconds)} s · ${STATE_TEXT[p.state] ?? p.state}`, p.error ? h('span', { class: 'note bad', text: ` ${p.error}` }) : null,
      !filmRunning && (p.state === 'done' || p.state === 'failed') ? h('button', { class: 'btn sm', type: 'button', id: `again-${p.id}`, onclick: () => startFilm([p.id]) }, 'Make this part again') : null))),
    ...(warnings.length ? [h('ul', { class: 'list' }, warnings.map((t) => h('li', { class: 'note warn', text: t })))] : []));
  async function startFilm(redo = []) {
    errors.replaceChildren(); buttons.replaceChildren(h('button', { class: 'btn', type: 'button', id: 'cancel-film', onclick: () => api('/api/cancel', {}).catch(() => {}) }, 'Pause')); heading.textContent = 'Your film is being made';
    filmRunning = true; bar.hidden = false;
    try {
      const story = await api(`/api/c35/state?id=${encodeURIComponent(rec.storyId)}`);
      const res = await makeFilm({ story, base: ctx.project(), redo, settings: { resolution: quality.value, aspect: project.aspect, fps: '30', ...(quality.value === '720p' ? { preset: 'preview' } : {}) },
        on: (u) => { state.textContent = u.text; bar.value = String(u.percent ?? 0); showParts(u.parts ?? planParts(story).map((p) => ({ ...p, state: 'pending' })), u.warnings ?? []); } });
      filmRunning = false; bar.hidden = true; showParts(res.parts, res.warnings);
      if (res.ok) { memory[project.id] = { revision: ctx.project().revision, file: res.file }; remember(); player.replaceChildren(); }
      else errors.replaceChildren(h('p', { class: 'note bad', text: `Not finished: ${res.error} Your finished parts are kept; press Make my video to continue.` }));
    } catch (error) { filmRunning = false; bar.hidden = true; errors.replaceChildren(h('p', { class: 'note bad', text: `We couldn’t make your film. ${error.message}` })); }
    idle();
  }
  const player = h('div', { class: 'made' });
  const showPlayer = async (file) => {
    try {
      const bytes = await api(`/api/video?name=${encodeURIComponent(file)}`);
      const src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
      player.replaceChildren(h('video', { controls: true, preload: 'metadata', src, 'aria-label': 'Your finished video' }));
    } catch (e) { player.replaceChildren(h('p', { class: 'note bad', text: `The finished video could not be opened here: ${e.message}. Try Download video.` })); }
  };

  const purposeOf = PURPOSE_CARDS.find((p) => p.templateId === project.templateId);
  const changesHref = () => (purposeOf ? `/create/${purposeOf.id}?id=${encodeURIComponent(project.id)}&stage=4` : ctx.url(project.id, 4));
  const heading = h('h1', { text: 'Your video' });
  const idle = () => {
    const last = memory[project.id];
    const current = last?.file && last.revision === ctx.project().revision;
    if (current && !player.firstChild) showPlayer(last.file);
    state.textContent = current ? 'Watch your video and save a copy if you like it. Saved in My videos.' : last?.file ? 'Your last video is out of date. Make it again to include your changes.' : 'You have not made this video yet.';
    heading.textContent = current ? 'You made a video!' : 'Your video';
    buttons.replaceChildren(
      current ? h('button', { class: 'btn primary', type: 'button', id: 'download', onclick: () => download(last.file, titleOf(ctx.project())).catch((e) => errors.replaceChildren(h('p', { class: 'note bad', text: e.message }))) }, 'Download video') : '',
      h('button', { class: `btn${current ? '' : ' primary'}`, type: 'button', id: 'export', onclick: start }, current ? 'Make it again' : 'Make my video'),
      current ? h('a', { class: 'btn', href: changesHref(), text: 'Make changes' }) : '',
      current ? h('a', { class: 'btn', href: '/create', text: 'Make another video' }) : '');
  };

  async function follow(id) {
    buttons.replaceChildren(h('button', { class: 'btn', type: 'button', onclick: () => api('/api/cancel', {}).catch(() => {}) }, 'Cancel'), h('a', { class: 'btn', href: '/create/video', text: 'Go to My videos' }));
    heading.textContent = 'Your video is being made';
    let job;
    try {
      do {
        await wait(800);
        job = await api(`/api/job?id=${encodeURIComponent(id)}`);
        const percent = [...job.output.matchAll(/progress\s+(\d+)%/g)].pop()?.[1];
        state.textContent = job.status === 'running' ? (percent ? `Making your video: ${percent}% of frames done.` : 'Preparing your scenes.') : state.textContent;
        if (!state.isConnected) return; // the job keeps running; coming back follows it again
      } while (job.status === 'running');
    } catch (error) { delete memory[project.id]; remember(); errors.replaceChildren(h('p', { class: 'note bad', text: `We couldn’t finish your video. ${error.message}` })); idle(); return; }
    if (job.exitCode === 0 && job.file) { memory[project.id] = { revision: memory[project.id].revision, file: job.file }; player.replaceChildren(); }
    else {
      delete memory[project.id];
      errors.replaceChildren(h('p', { class: 'note bad', text: 'We couldn’t finish your video. Your work is saved.' }), h('details', {}, h('summary', { text: 'See details' }), h('pre', { class: 'out', text: job.output.trim().split('\n').slice(-8).join('\n') })),
        h('p', { class: 'small', text: 'Making a video needs FFmpeg and Chrome or Edge on this computer.' }));
    }
    remember(); idle();
  }

  async function start() {
    if (film) return startFilm();
    errors.replaceChildren(); state.textContent = 'Preparing…'; buttons.replaceChildren();
    try {
      const made = await compiled(ctx);
      const job = await api('/api/run', { action: 'export-video', ref: made.ref, aspect: project.aspect, resolution: quality.value, fps: '30', ...(backend.value === 'blender' ? { backend: 'blender' } : {}), ...(quality.value === '720p' ? { preset: 'preview' } : {}) });
      memory[project.id] = { job: job.id, revision: made.revision }; remember();
      await follow(job.id);
    } catch (error) { errors.replaceChildren(h('p', { class: 'note bad', text: error.message })); idle(); }
  }

  idle();
  if (memory[project.id]?.job) setTimeout(() => follow(memory[project.id].job), 0);
  else if (new URLSearchParams(location.search).get('make') === '1' && !(memory[project.id]?.file && memory[project.id].revision === project.revision)) {
    window.history.replaceState({}, '', ctx.url(project.id, 5)); setTimeout(start, 0);
  }
  const seconds = Math.round(project.scenes.reduce((n, s) => n + s.durationMs, 0) / 1000);
  if (film) api(`/api/film-status?id=${filmIdOf(rec.storyId)}`).then((st) => { if (st?.parts) showParts(st.parts, st.warnings); }).catch(() => {});
  return [heading, player, preview.node, backendRow, frameRow,
    h('ul', { class: 'list' }, [`Format: ${project.aspect === '9:16' ? 'vertical 9:16' : 'wide 16:9'} MP4`, `Length: about ${film ? 'the whole story, made in parts' : `${seconds} s`}`, 'Sound: no sound in this video. It uses on-screen text.'].map((t) => h('li', { text: t }))),
    planProblems(project).map((t) => h('p', { class: 'note warn', text: t })),
    h('p', { class: 'small', text: 'Watch the whole preview and check every fact before you publish. Your video is made on this computer.' }),
    h('label', { for: 'quality', text: 'Quality' }), quality, h('p', { class: 'small', text: 'High quality takes longer to make.' }), state, bar, partsBox, errors, buttons,
    savePanel(ctx),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: ctx.url(project.id, 4), text: 'Back' }), h('a', { class: 'btn', href: '/create/video', text: 'My videos' }))];
}
