/* global URL, Blob, setTimeout */
// 3D machine starters in Quick Create: play a finished demonstration in the real player, or export it to MP4 through the
// existing Console jobs. Nothing is edited or generated here, and the page says so.
import { api } from './generation.js';
import { playBytes, stopPlayer } from './player.js';
import { soundOf, startersFor } from './purposes.mjs';
import { h } from './ui.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(action, body) {
  let job = await api('/api/run', { action, ...body });
  while (job.status === 'running') { await wait(700); job = await api(`/api/job?id=${encodeURIComponent(job.id)}`); }
  return job;
}

export function machineSection(purposeId) {
  const list = startersFor(purposeId);
  if (!list.length) return null;
  const host = h('div', {}); const status = h('p', { role: 'status', 'aria-live': 'polite', class: 'small muted' });
  api('/api/lessons').then(async ({ lessons }) => {
    const have = new Set(lessons.map((l) => l.ref));
    const rows = [];
    for (const m of list) {
      if (!have.has(m.ref)) { rows.push(h('li', { class: 'starter off' }, h('strong', { text: m.title }), h('span', { class: 'small muted', text: ' Not installed on this computer, so it is not offered.' }))); continue; }
      let sound = null;
      try { sound = soundOf(JSON.parse((await api(`/api/lesson?ref=${encodeURIComponent(m.ref)}`)).text)); } catch { /* unknown stays unknown */ }
      rows.push(h('li', { class: 'starter' }, h('strong', { text: m.title }), h('span', { class: 'small muted', text: sound ? (sound.any ? ' Sound: this demonstration includes narration or audio.' : ' Sound: none (silent).') : ' Sound: could not be checked.' }),
        h('button', { class: 'btn sm', type: 'button', onclick: () => open(m, sound) }, 'Open this demonstration')));
    }
    host.replaceChildren(h('ul', { class: 'starters' }, rows));
  }).catch(() => host.replaceChildren(h('p', { class: 'note warn', text: 'Machine demonstrations are available only when Vession runs on your own computer.' })));

  const stage = h('div', { class: 'machine-stage' });
  async function open(m, sound) {
    stopPlayer(); stage.replaceChildren();
    const player = h('div', { class: 'player-host', role: 'region', 'aria-label': `Player: ${m.title}` });
    const quality = h('select', { id: 'mq' }, h('option', { value: '720p', text: 'Fast preview (720p)' }), h('option', { value: '1080p', text: 'Final export (1080p)' }));
    const result = h('div', { class: 'made' }); const state = h('p', { role: 'status', 'aria-live': 'polite' });
    const make = h('button', { class: 'btn primary', type: 'button', id: 'make-machine', onclick: async () => {
      make.disabled = true; result.replaceChildren(); state.textContent = 'Preparing the demonstration…';
      try {
        const c = await run('compile', { ref: m.ref }); if (c.exitCode !== 0) throw new Error(c.output.trim().split('\n').slice(-2).join(' '));
        state.textContent = 'Exporting the video. A 3D machine can take several minutes…';
        const e = await run('export-video', { ref: m.ref, aspect: '16:9', resolution: quality.value, fps: '30', ...(quality.value === '720p' ? { preset: 'preview' } : {}) });
        if (e.exitCode !== 0 || !e.file) throw new Error(e.output.trim().split('\n').slice(-3).join(' ') || 'The export did not finish.');
        const bytes = await api(`/api/video?name=${encodeURIComponent(e.file)}`); const src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
        result.replaceChildren(h('video', { controls: true, preload: 'metadata', src, 'aria-label': `Exported video: ${m.title}` }), h('a', { class: 'btn primary', href: src, download: e.file, text: 'Download video' }));
        state.textContent = 'Your exported video is ready. It is the finished demonstration, unchanged.';
      } catch (error) { state.textContent = ''; result.replaceChildren(h('p', { class: 'note bad', text: `The video was not made: ${error.message}. Export needs FFmpeg and Chrome or Edge on this computer.` })); }
      finally { make.disabled = false; }
    } }, 'Make video');
    stage.append(h('h3', { text: m.title }), h('p', { class: 'note', text: 'Example demonstration, not edited by you. Its words and numbers are fixed here; change them through Customize more or in Dev mode.' }),
      h('p', { class: 'small', text: sound ? (sound.any ? 'Sound: includes narration or audio.' : 'Sound: none. This is a silent video.') : 'Sound: could not be checked.' }),
      player, h('label', { for: 'mq', text: 'Quality' }), quality, h('div', { class: 'row' }, make), state, result);
    stage.scrollIntoView({ block: 'nearest' });
    try { const ves = new Uint8Array(await api(`/api/output?ref=${encodeURIComponent(m.ref)}&kind=ves`)); await playBytes(player, ves); }
    catch { player.textContent = 'Press Make video: the demonstration is compiled first, then it can be played and exported.'; }
  }
  return h('section', { class: 'machine', 'aria-labelledby': 'machine-h' }, h('h2', { id: 'machine-h', text: 'Or start from a 3D machine demonstration' }),
    h('p', { class: 'muted', text: 'Finished, verified demonstrations of a crank-slider, a compressor and a workstation. 2.5D and mixed 2D/3D starters are not available yet.' }),
    status, host, stage);
}
