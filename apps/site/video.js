/* global document, window, location, URLSearchParams, setTimeout, Blob, URL */
// Step 5: export an MP4 with the existing local exporter and download it. Local only; nothing is uploaded.
import { compiled, previewPanel } from './editor.js';
import { api } from './generation.js';
import { planProblems } from './storyboard.mjs';
import { h } from './ui.js';
import { savePanel } from './reuse.js';
import { PURPOSE_CARDS } from './purposes.mjs';

const KEY = 'vession.create.exports.v1';
const memory = (() => { try { return JSON.parse(window.sessionStorage.getItem(KEY) ?? '{}'); } catch { return {}; } })(); // project id -> {job, revision, file}
const remember = () => { try { window.sessionStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* optional */ } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(file) {
  const bytes = await api(`/api/video?name=${encodeURIComponent(file)}`);
  const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })), download: file });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function videoStep(ctx) {
  const project = ctx.project();
  const preview = previewPanel(ctx);
  const state = h('p', { role: 'status', 'aria-live': 'polite' });
  const errors = h('div', { role: 'alert' });
  const buttons = h('div', { class: 'row' });
  const quality = h('select', { id: 'quality' }, h('option', { value: '720p', text: 'Standard (720p)' }), h('option', { value: '1080p', text: 'High quality (1080p)' }));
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
  const heading = h('h1', { style: 'font-size:2rem', text: 'Your video' });
  const idle = () => {
    const last = memory[project.id];
    const current = last?.file && last.revision === ctx.project().revision;
    if (current && !player.firstChild) showPlayer(last.file);
    state.textContent = current ? 'Watch your video and save a copy if you like it. Saved in My videos.' : last?.file ? 'Your last video is out of date. Make it again to include your changes.' : 'You have not made this video yet.';
    heading.textContent = current ? 'You made a video!' : 'Your video';
    buttons.replaceChildren(
      current ? h('button', { class: 'btn primary', type: 'button', id: 'download', onclick: () => download(last.file).catch((e) => errors.replaceChildren(h('p', { class: 'note bad', text: e.message }))) }, 'Download video') : '',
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
    errors.replaceChildren(); state.textContent = 'Preparing…'; buttons.replaceChildren();
    try {
      const made = await compiled(ctx);
      const job = await api('/api/run', { action: 'export-video', ref: made.ref, aspect: project.aspect, resolution: quality.value, fps: '30', ...(quality.value === '720p' ? { preset: 'preview' } : {}) });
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
  return [heading, player, preview.node,
    h('ul', { class: 'list' }, [`Format: ${project.aspect === '9:16' ? 'vertical 9:16' : 'wide 16:9'} MP4`, `Length: about ${seconds} s`, 'Sound: no sound in this video. It uses on-screen text.'].map((t) => h('li', { text: t }))),
    planProblems(project).map((t) => h('p', { class: 'note warn', text: t })),
    h('p', { class: 'small', text: 'Watch the whole preview and check every fact before you publish. Your video is made on this computer.' }),
    h('label', { for: 'quality', text: 'Quality' }), quality, h('p', { class: 'small', text: 'High quality takes longer to make.' }), state, errors, buttons,
    savePanel(ctx),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: ctx.url(project.id, 4), text: 'Back' }), h('a', { class: 'btn', href: '/create/video', text: 'My videos' }))];
}
