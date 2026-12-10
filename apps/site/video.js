/* global document, window, setTimeout, Blob, URL */
// Step 5: export an MP4 with the existing local exporter and download it. Local only; nothing is uploaded.
import { compiled, previewPanel } from './editor.js';
import { api } from './generation.js';
import { planProblems } from './storyboard.mjs';
import { h } from './ui.js';
import { savePanel } from './reuse.js';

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
  const quality = h('select', { id: 'quality' }, h('option', { value: '1080p', text: 'Full quality (1080p)' }), h('option', { value: '720p', text: 'Fast check (720p)' }));

  const idle = () => {
    const last = memory[project.id];
    const current = last?.file && last.revision === ctx.project().revision;
    state.textContent = current ? 'Download ready.' : last?.file ? 'Your last video is out of date. Export again.' : 'Not exported yet.';
    buttons.replaceChildren(
      h('button', { class: `btn${current ? '' : ' primary'}`, type: 'button', id: 'export', onclick: start }, 'Export MP4'),
      current ? h('button', { class: 'btn primary', type: 'button', id: 'download', onclick: () => download(last.file).catch((e) => errors.replaceChildren(h('p', { class: 'note bad', text: e.message }))) }, 'Download video') : '');
  };

  async function follow(id) {
    buttons.replaceChildren(h('button', { class: 'btn', type: 'button', onclick: () => api('/api/cancel', {}).catch(() => {}) }, 'Cancel export'));
    let job;
    try {
      do {
        await wait(800);
        job = await api(`/api/job?id=${encodeURIComponent(id)}`);
        const percent = [...job.output.matchAll(/progress\s+(\d+)%/g)].pop()?.[1];
        state.textContent = job.status === 'running' ? (percent ? `Rendering: ${percent}% of frames.` : 'Preparing…') : state.textContent;
        if (!state.isConnected) return; // the job keeps running; coming back follows it again
      } while (job.status === 'running');
    } catch (error) { delete memory[project.id]; remember(); errors.replaceChildren(h('p', { class: 'note bad', text: `The export was lost: ${error.message}` })); idle(); return; }
    if (job.exitCode === 0 && job.file) memory[project.id] = { revision: memory[project.id].revision, file: job.file };
    else {
      delete memory[project.id];
      errors.replaceChildren(h('p', { class: 'note bad', text: 'The video was not made. Your draft is safe.' }), h('pre', { class: 'out', text: job.output.trim().split('\n').slice(-8).join('\n') }),
        h('p', { class: 'small', text: 'Export needs FFmpeg and Chrome or Edge on this computer.' }));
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
  const seconds = Math.round(project.scenes.reduce((n, s) => n + s.durationMs, 0) / 1000);
  return [h('h1', { style: 'font-size:2rem', text: 'Your video' }), preview.node,
    h('ul', { class: 'list' }, [`Format: ${project.aspect === '9:16' ? 'vertical 9:16' : 'wide 16:9'} MP4`, `Length: about ${seconds} s`, 'Audio: none. This is a silent video with captions, not a narrated one.'].map((t) => h('li', { text: t }))),
    planProblems(project).map((t) => h('p', { class: 'note warn', text: t })),
    h('p', { class: 'small', text: 'Watch the whole preview and check every fact before you publish. Export runs on this computer.' }),
    h('label', { for: 'quality', text: 'Quality' }), quality, state, errors, buttons,
    savePanel(ctx),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: ctx.url(project.id, 4), text: 'Back to edit' }), h('a', { class: 'btn', href: '/create/video', text: 'All drafts' }))];
}
