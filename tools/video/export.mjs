#!/usr/bin/env node
/**
 * Export a compiled lesson as MP4 (authoring tool; never shipped, nothing is uploaded or published).
 *
 * The existing player draws every frame: headless Chrome or Edge seeks it to the frame's lesson time and a
 * local FFmpeg encodes the pictures. No wall-clock recording and no second renderer.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { Op } from '../../packages/protocol/dist/index.js';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';
import { videoRights } from '../build/dist/foundation/video-rights.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** Short side in pixels; the board is always laid out with a 720 px short side and scaled up. */
const SIZES = { '720p': 720, '1080p': 1080, '1440p': 1440, '4k': 2160 };
const ASPECTS = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] };
const QUALITY = { small: 27, standard: 21, high: 17 };
const PRESETS = { preview: { resolution: '720p', fps: '24', quality: 'small' }, final: { resolution: '1080p', fps: '30', quality: 'high' } };
const DEFAULT_MAX_MINUTES = 30;
const HARD_MAX_MINUTES = 180;
const MAX_ASSET_BYTES = 20_000_000;
const AUDIO_KIND = 2;
const RATE = 48_000;
const WINDOW = 48; // frames that may be captured ahead of the encoder
const MAX_OUTPUT_BYTES = 4_000_000_000;
const MIN_FREE_BYTES = 1_000_000_000;
const MAX_RUN_MS = 4 * 60 * 60 * 1000;
const LOCK = join(ROOT, 'local/video/.export.lock');

const USAGE = `Usage: npm run video -- <lesson.ves> [options]
  --out <file.mp4>        default: local/video/<name>-<resolution>.mp4
  --preset <p>            preview (720p24, small) or final (1080p30, high)
  --resolution <r>        720p, 1080p, 1440p or 4k (default 1080p)
  --aspect <a>            16:9, 9:16 or 1:1 (default 16:9)
  --fps <n>               24, 30 or 60 (default 30)
  --quality <q>           small, standard or high
  --renderer <r>          auto (GPU for 3D, else vector), gpu or vector (default auto)
  --encoder <e>           auto, nvenc, qsv, mf or x264 (default auto)
  --workers <n>           parallel capture browsers, 1-8
  --think <s>             seconds a question waits before the answer (default 5)
  --reveal <s>            seconds the answer stays (default 4)
  --demo <s>              seconds for each interaction demonstration (default 5)
  --no-questions          do not pause for questions
  --no-demos              do not demonstrate interactions
  --cinematic             hide interaction outlines, selection rings and focus rings
  --lighting <l>          GPU look: studio (default), technical or explainer
  --surfaces <dir>        opt-in quality profile: surfaces.json, an HDR environment and PBR maps (local files only)
  --clip-board            draw GPU 3D only inside the board (as the vector picture is)
  --scenes <n|a-b>        export only these scenes (1-based)
  --from <s> --to <s>     export a lesson time range
  --split-scenes          one file per scene
  --subtitles <f>         srt, vtt or both, written beside the video
  --no-captions           do not draw captions into the picture
  --silent                leave out recorded narration
  --no-normalize          do not normalize loudness
  --max-minutes <n>       refuse longer videos (default 30, at most 180)
  --assets <dir>          hashed asset folder (default: assets/ beside the lesson)
  --overwrite             replace existing output files
  --stdin-cancel          stop cleanly when "cancel" arrives on stdin
  --purpose <p>           preview (default, private) or distribution (rights-checked and recorded)
  --by <name>             who is distributing (distribution only)
  --no-intelligence       declare that no private knowledge was used (distribution only)
  --records <id@rev,...>  declare the knowledge records used (distribution only)
  --intel <dir>           intelligence store (default local/intelligence)
  --check                 report what would be exported and whether the tools are present
FFmpeg: put ffmpeg on PATH, or set VESSION_FFMPEG. Browser: Chrome or Edge, or set VESSION_BROWSER.
`;

class ExportError extends Error {}
/** A host look for the GPU adapter; never lesson data. */
function lightingOf(value) {
  const v = value ?? 'studio';
  if (!['studio', 'technical', 'explainer'].includes(v)) throw new ExportError('--lighting must be studio, technical or explainer');
  return v;
}
const refuse = (message) => { throw new ExportError(message); };

function readAsset(dir, asset) {
  const hash = Buffer.from(asset.sha256).toString('hex');
  const path = join(dir, hash);
  if (!existsSync(path)) return null;
  if (statSync(path).size !== asset.sizeBytes || asset.sizeBytes > MAX_ASSET_BYTES) refuse(`asset ${asset.id} has the wrong size`);
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== hash) refuse(`asset ${asset.id} failed its integrity check`);
  return { bytes, path };
}

/** When each narration cue is heard, following the player: in a scene, the first listed cue covering a moment wins. */
function cueSegments(lesson, sceneList) {
  const segments = [];
  for (const { scene, start } of sceneList) {
    const taken = [];
    for (const cue of lesson.narration.filter((c) => c.sceneId === scene.id)) {
      const end = Math.min(scene.durationTicks, cue.startTick + cue.durationTicks);
      let free = [[cue.startTick, end]];
      for (const [a, b] of taken) free = free.flatMap(([s, e]) => [[s, Math.min(e, a)], [Math.max(s, b), e]]).filter(([s, e]) => e > s);
      taken.push([cue.startTick, end]);
      for (const [s, e] of free) {
        segments.push({ assetId: cue.audioAssetId, text: lesson.strings[cue.textStringId] ?? '', at: start + s / 10, from: (cue.offsetTicks + s - cue.startTick) / 10, length: (e - s) / 10 });
      }
    }
  }
  return segments.sort((a, b) => a.at - b.at);
}

/** Questions and interactions become pauses in the video, at the lesson time where the player meets them. */
function findHolds(lesson, sceneList, options) {
  const holds = [];
  for (const { scene, start } of sceneList) {
    for (const event of scene.events) {
      const at = start + event.tick / 10;
      if (event.opcode === Op.QUESTION_SHOW && options.questions) {
        const q = lesson.questions.find((item) => item.id === event.fields[0]);
        if (!q) continue;
        const choices = q.optionStringIds.map((id) => lesson.strings[id] ?? '');
        const right = choices.length ? [q.correct].flat() : [];
        const answer = choices.length ? right.map((i) => choices[i]).join('; ') : String(q.correct[0] / 1000);
        holds.push({ kind: 'question', at, seconds: options.think + options.reveal, think: options.think,
          card: { prompt: lesson.strings[q.promptStringId] ?? '', choices, right, answer, explanation: lesson.strings[q.explanationStringId] ?? '' } });
      } else if (event.opcode === Op.INTERACT && options.demos) {
        holds.push({ kind: 'demo', at, seconds: options.demo, id: event.fields[0], prompt: lesson.strings[event.fields[4]] ?? '' });
      }
    }
  }
  return holds.sort((a, b) => a.at - b.at);
}

/** The output timeline: stretches of lesson playback with the pauses between them. */
function buildTimeline(holds, from, to) {
  const parts = [];
  let lesson = from;
  let out = 0;
  for (const hold of holds.filter((h) => h.at >= from && h.at < to)) {
    if (hold.at > lesson) { parts.push({ kind: 'play', out, from: lesson, seconds: hold.at - lesson }); out += hold.at - lesson; lesson = hold.at; }
    parts.push({ ...hold, out });
    out += hold.seconds;
  }
  if (to > lesson) { parts.push({ kind: 'play', out, from: lesson, seconds: to - lesson }); out += to - lesson; }
  return { parts, seconds: out };
}

/** Move cue segments onto the output timeline; narration waits while the picture is paused. */
function placeCues(segments, parts) {
  const placed = [];
  for (const part of parts.filter((p) => p.kind === 'play')) {
    for (const s of segments) {
      const a = Math.max(s.at, part.from);
      const b = Math.min(s.at + s.length, part.from + part.seconds);
      if (b - a > 0.001) placed.push({ ...s, at: part.out + a - part.from, from: s.from + a - s.at, length: b - a });
    }
  }
  return placed.sort((a, b) => a.at - b.at);
}

/** One mono WAV as long as the video, with short fades at cue edges so cuts do not click. */
function mixAudio(ffmpeg, segments, files, seconds, out) {
  const samples = Math.round(seconds * RATE);
  const mix = Buffer.alloc(44 + samples * 2);
  const decoded = new Map();
  for (const segment of segments) {
    let pcm = decoded.get(segment.assetId);
    if (!pcm) {
      const run = spawnSync(ffmpeg, ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-i', files.get(segment.assetId), '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'],
        { windowsHide: true, maxBuffer: 200_000_000, timeout: 300_000 });
      if (run.error || run.status !== 0) refuse(`recording ${segment.assetId} could not be decoded; use --silent to export without narration`);
      pcm = run.stdout;
      decoded.set(segment.assetId, pcm);
    }
    const from = Math.round(segment.from * RATE);
    const to = Math.round(segment.at * RATE);
    const count = Math.max(0, Math.min(Math.round(segment.length * RATE), Math.floor(pcm.length / 2) - from, samples - to));
    const fade = Math.min(Math.round(RATE * 0.008), Math.floor(count / 2));
    for (let i = 0; i < count; i++) {
      const gain = fade ? Math.min(1, i / fade, (count - 1 - i) / fade) : 1;
      mix.writeInt16LE(Math.round(pcm.readInt16LE((from + i) * 2) * gain), 44 + (to + i) * 2);
    }
  }
  mix.write('RIFF', 0); mix.writeUInt32LE(36 + samples * 2, 4); mix.write('WAVEfmt ', 8); mix.writeUInt32LE(16, 16);
  mix.writeUInt16LE(1, 20); mix.writeUInt16LE(1, 22); mix.writeUInt32LE(RATE, 24); mix.writeUInt32LE(RATE * 2, 28);
  mix.writeUInt16LE(2, 32); mix.writeUInt16LE(16, 34); mix.write('data', 36); mix.writeUInt32LE(samples * 2, 40);
  writeFileSync(out, mix);
}

function subtitleText(cues, vtt) {
  const two = (n) => String(n).padStart(2, '0');
  const stamp = (seconds) => {
    const ms = Math.round(seconds * 1000);
    return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)}${vtt ? '.' : ','}${String(ms % 1000).padStart(3, '0')}`;
  };
  const clean = (text) => {
    const flat = text.replace(/\s+/g, ' ').trim();
    return vtt ? flat.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') : flat.replaceAll('-->', '->');
  };
  const blocks = cues.filter((c) => c.text.trim()).map((c, i) => `${i + 1}\n${stamp(c.at)} --> ${stamp(c.at + c.length)}\n${clean(c.text)}\n`);
  return `${vtt ? 'WEBVTT\n\n' : ''}${blocks.join('\n')}`;
}

function page(captions, [width, height], cinematic) {
  const caption = captions ? (height > width ? 150 : 64) : 0;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>export</title>
<style>
html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;background:#fff;color:#000;font:16px/1.5 system-ui,sans-serif}
#player .vession-player{margin:0;padding:0;border:0;width:${width}px;max-width:none}
#player .vession-player>:not(.vp-stage):not(.vp-caption):not(style){display:none!important}
#player .vp-stage{height:${height - caption}px!important;min-height:0;border:0;margin:0}
#player .vp-caption{height:${caption}px;margin:0;padding:0 32px;overflow:hidden;display:${captions ? 'flex' : 'none'}!important;align-items:center;justify-content:center;text-align:center;font-size:20px;line-height:1.35}
#card{position:fixed;left:5%;right:5%;bottom:${caption + 16}px;max-height:60%;overflow:hidden;background:#fff;color:#000;border:2px solid #000;border-radius:8px;padding:14px 20px;font-size:20px;line-height:1.35;z-index:10}
#card[hidden],#pointer[hidden]{display:none}#card h2{font-size:22px;margin:0 0 8px}#card p{margin:4px 0}#card .right{font-weight:700;text-decoration:underline}
#pointer{position:fixed;width:36px;height:36px;margin:-18px 0 0 -18px;border:4px solid #0057b8;border-radius:50%;box-shadow:0 0 0 3px #fff;z-index:11;pointer-events:none}
*{transition:none!important;animation:none!important;caret-color:transparent}
${cinematic ? '[data-vp-interactive],#player :focus,#player :focus-visible{outline:none!important}#player .vp-spatial-ring{display:none!important}#player [data-vp-picked]:not(.vp-demo-pick){stroke:none!important}' : ''}
</style>
<script type="importmap">{"imports":{"katex":"/node_modules/katex/dist/katex.mjs","three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/","@vession/codec":"/packages/codec/dist/index.js","@vession/player":"/packages/player/dist/index.js","@vession/runtime":"/packages/runtime/dist/index.js","@vession/runtime/spatial":"/packages/runtime/dist/spatial/index.js","@vession/runtime/deform":"/packages/runtime/dist/deform/index.js","@vession/runtime/cloth":"/packages/runtime/dist/cloth/index.js","@vession/runtime/particles":"/packages/runtime/dist/particles/index.js","@vession/runtime/regions":"/packages/runtime/dist/world/regions.js","@vession/runtime/world":"/packages/runtime/dist/world/index.js","@vession/runtime/coupling":"/packages/runtime/dist/coupling/index.js","@vession/runtime/physics":"/packages/runtime/dist/physics/index.js","@dimforge/rapier3d-deterministic-compat":"/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs","@vession/protocol":"/packages/protocol/dist/index.js","@vession/runtime/meshopt":"/packages/runtime/dist/spatial/meshopt.js","meshoptimizer":"/node_modules/meshoptimizer/meshopt_decoder.module.js","@vession/gpu3d":"/packages/gpu3d/dist/index.js"}}</script>
<div id="player"></div><div id="card" hidden></div><div id="pointer" hidden></div><script type="module" src="/page.js"></script>`;
}

const PAGE_JS = `import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer, prepareLesson } from '@vession/player';
const errors = [];
const paint = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
window.addEventListener('error', (e) => errors.push(e.message));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
const card = document.getElementById('card');
const pointer = document.getElementById('pointer');
const line = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; card.append(el); };
async function start() {
  const lesson = decodeLessonStrict(new Uint8Array(await (await fetch('/lesson.ves')).arrayBuffer()));
  await prepareLesson(lesson);
  const host = document.getElementById('player');
  host.addEventListener('error', (e) => errors.push(e.detail?.message ?? 'player error'));
  host.addEventListener('asseterror', (e) => errors.push(e.detail?.message ?? 'asset error'));
  const asset = async (id) => { const r = await fetch('/asset/' + id); if (!r.ok) throw new Error('missing asset ' + id); return new Uint8Array(await r.arrayBuffer()); };
  const query = new URLSearchParams(location.search);
  const gpu = query.get('gpu') === '1';
  const ratio = Number(query.get('ratio')) || 2;
  const lighting = ['technical', 'explainer'].includes(query.get('lighting')) ? query.get('lighting') : 'studio';
  const loadGpu = async () => {
    const mod = await import('@vession/gpu3d');
    const realism = query.get('surfaces') === '1'
      ? await mod.loadRealism(async (file) => { const r = await fetch('/surfaces/' + file); if (!r.ok) throw new Error('missing surface file ' + file); return r.arrayBuffer(); })
      : undefined;
    class Native {
      constructor(host, options) {
        try { return new mod.GpuSpatialRenderer(host, { ...options, maxPixelRatio: ratio, adaptive: false, lighting, realism }); }
        catch { return new mod.GpuSpatialRenderer(host, { ...options, adaptive: false, lighting, realism }); }
      }
    }
    return { gpuAvailable: mod.gpuAvailable, GpuSpatialRenderer: Native };
  };
  const player = mountPlayer(host, lesson, { reducedMotion: false, resolveImageAsset: asset, resolveModelAsset: asset, ...(gpu ? { loadGpu } : {}),
    // Optional runtime modules: the player imports one only when this lesson names that kind of asset.
    loadDeform: () => import('@vession/runtime/deform'), loadCloth: () => import('@vession/runtime/cloth'), clothProfile: 'desktop', loadParticles: () => import('@vession/runtime/particles'), loadCoupling: () => import('@vession/runtime/coupling'), loadPhysics: () => import('@vession/runtime/physics'), loadRapier: () => import('@dimforge/rapier3d-deterministic-compat'), loadMeshopt: async () => (await import('meshoptimizer')).MeshoptDecoder, ktx2TranscoderPath: '/node_modules/three/examples/jsm/libs/basis/', loadRegions: () => import('@vession/runtime/regions'), regionProfile: 'desktop', ...(query.get('clip') === '1' ? { clipSpatialToBoard: true } : {}) });
  let completed = null;
  host.addEventListener('interaction', (e) => { if (e.detail.how === 'completed') completed = e.detail.interactionId; });
  await document.fonts.ready;
  const busy = () => player.pendingImageUrls.size + player.pendingModels.size > 0 || player.gpuState === 'loading' || player.regionState === 'loading'
    || [...player.deformState.values(), ...player.clothState.values(), ...player.particleState.values()].includes('loading')
    || [...(player.gpu?.models?.entries?.values() ?? [])].some((m) => m.state === 'loading')
    || (!!player.coupling && !player.coupling.world && !errors.length);
  const settle = async () => {
    await paint();
    // Images, models and the GPU adapter load on first sight; never record a half-drawn frame.
    for (let i = 0; busy(); i++) { if (i > 900) throw new Error('an asset did not finish loading'); await paint(); }
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
    if (errors.length) throw new Error(errors.join('; '));
  };
  // A demonstration may move the drawing; whatever it touched is put back before the lesson goes on.
  let demo = null;
  const restore = () => {
    if (!demo) return;
    delete player.interaction.update;
    player.interaction.reset();
    for (const [el, name, value] of demo.saved) { if (value === null) el.removeAttribute(name); else el.setAttribute(name, value); }
    demo = null;
  };
  const clear = () => { restore(); card.hidden = true; pointer.hidden = true; card.replaceChildren(); };
  const seek = async (seconds) => { clear(); await player.seek(seconds); if (cinematic) player.interaction.reset(); await settle(); };
  const cinematic = query.get('clean') === '1';
  window.__frame = async (seconds) => {
    await seek(seconds);
    const canvas = player.gpu?.canvas;
    return { state: player.gpuState, width: canvas?.width ?? 0, height: canvas?.height ?? 0 };
  };
  window.__question = (q, revealed, left) => {
    card.replaceChildren(); card.hidden = false;
    line('h2', q.prompt);
    q.choices.forEach((text, i) => {
      const right = revealed && q.right.includes(i);
      line('p', String.fromCharCode(65 + i) + '. ' + text + (right ? '  (correct)' : ''), right ? 'right' : '');
    });
    if (revealed) { line('p', 'Answer: ' + q.answer, 'right'); line('p', q.explanation); }
    else line('p', 'Pause and think: ' + left);
    return paint();
  };

  // Demonstrations drive the player's own interaction controller to the authored goal, so its own rule judges them.
  // Each pose is a function of progress alone. Only this export page does this; the player is unchanged.
  const element = (id) => player.stage.querySelector('[data-object-id="' + id + '"]');
  const mix = (a, b, t) => a + (b - a) * t;
  window.__demoStart = async (seconds, id, prompt) => {
    await seek(seconds);
    const frame = player.interactionFrame;
    const found = frame.state.interactions.find((item) => item.id === id);
    // The persist flag on this copy only keeps the reached pose on screen.
    const d = found ? { ...found, flags: found.flags | 8 } : null;
    demo = { d, prompt, message: '', done: false, saved: [], start: null };
    completed = null;
    if (!d) return;
    const controller = player.interaction;
    const original = Object.getPrototypeOf(controller).update;
    controller.update = (scene, list, blocking, exists) => original.call(controller, scene, [d], d.id, exists);
    controller.update(frame.sceneId, [d], d.id, () => true);
    const el = element(d.objectId);
    if (el) for (const name of ['transform', 'x1', 'y1', 'x2', 'y2']) demo.saved.push([el, name, el.getAttribute(name)]);
    if (d.mode === 5) demo.start = controller.startChordD();
    if (d.mode === 6) demo.start = [...player.three.orientations.get(d.objectId) ?? sampleOrientation(d.objectId)];
    if (d.mode === 8) demo.start = player.interaction.host.simVariable(d.targetId, d.snapRadius);
  };
  const sampleOrientation = (id) => player.interaction.host.orientation(id);
  const goalOffset = (d) => {
    const c = player.interaction;
    if (d.mode === 3) {
      const a = c.el.getBoundingClientRect(), b = c.targetEl.getBoundingClientRect(), scale = Math.abs(c.parentMatrix().a);
      return { x: (b.x + b.width / 2 - a.x - a.width / 2) / scale, y: (b.y + b.height / 2 - a.y - a.height / 2) / scale };
    }
    // A free move has no authored goal: take the longer way the bounds and axis allow.
    const tries = [[60, 0], [-60, 0], [0, 60], [0, -60]].map(([x, y]) => c.clamp(x, y));
    return tries.sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y))[0];
  };
  const pose = (d, t) => {
    const c = player.interaction;
    if (c.current?.id !== d.id) return;
    if ((d.mode === 2 || d.mode === 3) && c.el) {
      demo.goal ??= goalOffset(d);
      c.offset = { x: demo.goal.x * t, y: demo.goal.y * t };
      c.lastValid = { ...c.offset };
      c.applyOffset();
    } else if (d.mode === 5) c.setChord(mix(demo.start, 0, t));
    else if (d.mode === 6) c.rotateTo(demo.start[0] + (d.snapRadius * 10 || 900) * t + (t === 1 ? 10 : 0), demo.start[1]);
    else if (d.mode === 8 && demo.start) {
      const v = demo.start;
      const goal = v.maxMilli - v.valueMilli >= v.valueMilli - v.minMilli ? v.maxMilli : v.minMilli;
      c.host.setSimVariable(d.targetId, d.snapRadius, Math.round(mix(v.valueMilli, goal, t)));
    } else if (d.mode === 7 && t === 1) {
      // Turn the solid until the wanted face is visible, then choose it.
      const find = () => c.faceElements().find((f) => f.getAttribute('data-solid-face') === c.wantedFace());
      for (const [yaw, pitch] of [[null, null], [300, 300], [1200, 300], [2100, 300], [3000, 300], [300, -300], [2100, -300]]) {
        if (yaw !== null) c.host.setOrientation(d.objectId, [yaw, pitch]);
        const face = find();
        if (face) { c.highlightFace(face); face.classList.add('vp-demo-pick'); break; }
      }
    }
  };
  const conclude = (d) => {
    const c = player.interaction;
    if (c.current?.id !== d.id) return;
    if (d.mode === 1 || d.mode === 4) element(d.objectId)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    else if (d.mode === 2 || d.mode === 8) c.finish('completed', d.successStringId);
    else if (d.mode === 3) c.dropOnTarget();
    else if (d.mode === 5) c.evaluateChord();
    else if (d.mode === 6) c.evaluateSolid(true);
    else if (d.mode === 7) c.judgeFace();
  };
  window.__demo = async (progress) => {
    const d = demo.d;
    if (d && !demo.done) {
      if (progress >= 0.2) pose(d, Math.min(1, (progress - 0.2) / 0.45));
      if (progress >= 0.7) { pose(d, 1); conclude(d); demo.done = true; }
    }
    const bar = player.interaction.message?.textContent ?? '';
    if (demo.done && bar && bar !== demo.prompt) demo.message = bar;
    card.replaceChildren(); card.hidden = false;
    line('h2', 'Try it: ' + demo.prompt);
    if (demo.message) line('p', demo.message);
    const live = d && element(d.objectId);
    pointer.hidden = !live || demo.done;
    if (!pointer.hidden) {
      const r = live.getBoundingClientRect();
      pointer.style.left = (r.x + r.width / 2) + 'px';
      pointer.style.top = (r.y + r.height / 2) + 'px';
    }
    await settle();
    return !d ? 'missing' : !demo.done ? 'pending' : completed === d.id || d.mode === 4 ? 'reached' : 'not reached';
  };
}
window.__ready = start().then(() => '', (e) => String(e?.message ?? e));
`;

async function serve(lessonBytes, assets, captions, layout, cinematic, player, surfaces) {
  let port = 0;
  const server = createServer((request, response) => {
    const send = (status, type, body) => { response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); response.end(body); };
    if (request.method !== 'GET' || request.headers.host !== `127.0.0.1:${port}`) return send(403, 'text/plain', 'refused');
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') return send(200, 'text/html; charset=utf-8', page(captions, layout, cinematic));
    if (pathname === '/page.js') return send(200, 'text/javascript', PAGE_JS);
    if (pathname === '/lesson.ves') return send(200, 'application/octet-stream', lessonBytes);
    const surface = surfaces && /^\/surfaces\/([A-Za-z0-9_-]{1,60}\.(?:json|hdr|jpg|png))$/.exec(pathname);
    if (surface) { const file = join(surfaces, surface[1]); return existsSync(file) ? send(200, 'application/octet-stream', readFileSync(file)) : send(404, 'text/plain', 'no'); }
    const asset = /^\/asset\/(\d+)$/.exec(pathname);
    if (asset) { const bytes = assets.get(Number(asset[1])); return bytes ? send(200, 'application/octet-stream', bytes) : send(404, 'text/plain', 'no'); }
    if (pathname !== '/node_modules/katex/dist/katex.mjs' && pathname !== '/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs' && pathname !== '/node_modules/meshoptimizer/meshopt_decoder.module.js'
      && pathname !== '/node_modules/three/examples/jsm/libs/basis/basis_transcoder.wasm' &&!/^\/node_modules\/three\/(build|examples\/jsm)\/[A-Za-z0-9_./-]+\.js$/.test(pathname)
      && !/^\/packages\/(protocol|codec|runtime|player|gpu3d)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.test(pathname)) return send(404, 'text/plain', 'no');
    const path = resolve(ROOT, pathname.slice(1));
    if (!path.startsWith(resolve(ROOT) + sep) || !existsSync(path)) return send(404, 'text/plain', 'no');
    player.set(pathname, statSync(path).size);
    response.writeHead(200, { 'Content-Type': pathname.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' });
    createReadStream(path).pipe(response);
  });
  await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  port = server.address().port;
  return { url: `http://127.0.0.1:${port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** The first working H.264 encoder: a listed hardware encoder can still fail without its driver, so each is tried. */
function pickEncoder(ffmpeg, wanted, crf, fast) {
  const options = {
    nvenc: ['-c:v', 'h264_nvenc', '-preset', fast ? 'p2' : 'p5', '-rc', 'vbr', '-cq', String(crf + 2), '-b:v', '0'],
    qsv: ['-c:v', 'h264_qsv', '-global_quality', String(crf + 2)],
    mf: ['-c:v', 'h264_mf', '-rate_control', 'quality', '-quality', String(100 - crf * 2)],
    x264: ['-c:v', 'libx264', '-preset', fast ? 'veryfast' : 'medium', '-crf', String(crf)],
  };
  for (const name of wanted === 'auto' ? ['nvenc', 'qsv', 'x264'] : [wanted]) {
    const probe = spawnSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=1280x720:d=0.2', '-pix_fmt', 'yuv420p', ...options[name], '-f', 'null', '-'], { windowsHide: true, timeout: 30_000 });
    if (probe.status === 0) return { name, args: options[name] };
  }
  return null;
}

/** The encoded file must hold both streams for the whole timeline, or narration and picture have drifted apart. */
function checkStreams(ffmpeg, file, seconds, frame) {
  const length = (map) => {
    const run = spawnSync(ffmpeg, ['-nostdin', '-v', 'error', '-i', file, '-map', map, '-c', 'copy', '-f', 'null', '-progress', 'pipe:1', '-'], { windowsHide: true, timeout: 300_000, encoding: 'utf8' });
    const found = [...(run.stdout ?? '').matchAll(/^out_time_us=(\d+)$/gm)].pop();
    return run.status === 0 && found ? Number(found[1]) / 1e6 : refuse('the encoded video could not be checked');
  };
  const video = length('0:v:0');
  const sound = length('0:a:0');
  // Copy timestamps stop at the last packet's start, and AAC adds priming: allow a quarter second.
  if (Math.abs(video - seconds) > 0.25 + frame || Math.abs(sound - seconds) > 0.25) refuse(`audio and video lengths disagree (video ${video.toFixed(2)} s, audio ${sound.toFixed(2)} s, expected ${seconds.toFixed(2)} s)`);
  process.stdout.write(`sync       video ${video.toFixed(2)} s, audio ${sound.toFixed(2)} s, timeline ${seconds.toFixed(2)} s (stream lengths only; listen to judge lip and cue sync)\n`);
}

/** Capture one output range and encode it. A work unit is one playback frame, or a whole pause (it has state). */
async function render(job, timeline, out, cues) {
  const { fps, pixels, layout, ffmpeg } = job;
  const frames = Math.ceil(timeline.seconds * fps - 1e-6);
  const seconds = frames / fps;
  const units = [];
  let next = 0;
  timeline.parts.forEach((part, index) => {
    const end = index === timeline.parts.length - 1 ? frames : Math.min(frames, Math.ceil((part.out + part.seconds) * fps - 1e-6));
    const list = Array.from({ length: Math.max(0, end - next) }, (_, k) => next + k);
    next = Math.max(next, end);
    if (part.kind === 'play') for (const f of list) units.push({ part, list: [f] });
    else units.push({ part, list });
  });

  const partial = `${out}.${process.pid}.partial.mp4`;
  const work = mkdtempSync(join(tmpdir(), 'vession-video-'));
  const format = job.fast ? 'jpeg' : 'png';
  const sessions = [];
  let server = null;
  let child = null;
  try {
    const audio = cues.filter((c) => c.assetId !== null && job.audioFiles.has(c.assetId));
    const wav = join(work, 'narration.wav');
    if (audio.length) mixAudio(ffmpeg, audio, job.audioFiles, seconds, wav);
    server = await serve(job.lessonBytes, job.visual, job.captions, layout, job.cinematic, job.playerFiles, job.surfaces);
    for (let w = 0; w < job.workers; w++) {
      // The picture profile uploads large textures: a first frame is slow on a small GPU, and Chrome's fast screenshot path
      // never returns once they pile up, so the ordinary one is used.
      const options = { gpu: job.gpu, ...(job.surfaces ? { commandTimeoutMs: 240_000, fastCapture: false } : {}) };
      const session = new BrowserSession(job.browser, options);
      sessions.push(session);
      await session.start();
      await session.resize(layout[0], layout[1], job.scale);
      await session.navigate(`${server.url}?gpu=${job.gpu ? 1 : 0}&ratio=${Math.min(4, job.scale)}&clean=${job.cinematic ? 1 : 0}&lighting=${job.lighting}&clip=${job.clipBoard ? 1 : 0}&surfaces=${job.surfaces ? 1 : 0}`);
      const failure = await session.evaluate('window.__ready');
      if (failure !== '') refuse(`the player could not load the lesson: ${failure ?? 'page script did not run'}`);
    }

    child = spawn(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-f', 'image2pipe', '-c:v', format === 'png' ? 'png' : 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0',
      ...(audio.length ? ['-i', wav, ...(job.normalize ? ['-af', 'loudnorm=I=-16:TP=-1.5:LRA=11'] : []), '-ar', String(RATE), '-c:a', 'aac', '-b:a', '160k'] : []),
      '-vf', `scale=${pixels[0]}:${pixels[1]}:flags=lanczos,format=yuv420p`, ...job.encoder.args,
      '-r', String(fps), '-t', seconds.toFixed(6), '-movflags', '+faststart', partial], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let log = '';
    child.stderr.on('data', (chunk) => { log = (log + chunk).slice(-2000); });
    child.stdin.on('error', () => { /* reported by the exit status */ });
    let exited = false;
    const closed = new Promise((done) => { child.once('error', () => { exited = true; done(-1); }); child.once('close', (code) => { exited = true; done(code); }); });

    const ready = new Map();
    let written = 0;
    let unit = 0;
    let failed = null;
    let gpuUsed = false;
    let gpuSize = null;
    const outcomes = [];
    let writing = Promise.resolve();
    let reported = -1;
    const started = Date.now();
    const pause = () => new Promise((done) => setTimeout(done, 5));
    const stop = () => {
      if (job.cancelled()) refuse('cancelled');
      if (Date.now() > job.deadline) refuse('the export ran past its time limit');
      if (existsSync(partial) && statSync(partial).size > MAX_OUTPUT_BYTES) refuse('the video passed the output size limit');
      if (failed) throw failed;
      if (exited) refuse(`FFmpeg stopped early: ${log.trim().split(/\r?\n/).pop() ?? ''}`);
    };
    // Frames arrive out of order from the workers and leave in order.
    const deliver = (index, image) => {
      ready.set(index, image);
      writing = writing.then(async () => {
        while (ready.has(written) && !exited) {
          const buffer = ready.get(written);
          ready.delete(written++);
          if (!child.stdin.write(buffer)) await Promise.race([once(child.stdin, 'drain'), closed]);
          const percent = Math.floor((written / frames) * 20) * 5;
          if (percent > reported) {
            reported = percent;
            const eta = Math.round(((Date.now() - started) / written) * (frames - written) / 1000);
            process.stdout.write(`progress   ${percent}% (${written}/${frames} frames, about ${eta} s left)\n`);
          }
        }
      });
    };

    const results = await Promise.allSettled(sessions.map(async (session) => {
      try {
        while (unit < units.length) {
          const { part, list } = units[unit++];
          if (!list.length) continue;
          let image = null;
          let key = null;
          if (part.kind === 'question') await session.evaluate(`window.__frame(${part.at + 1e-6})`);
          if (part.kind === 'demo') await session.evaluate(`window.__demoStart(${part.at + 1e-6}, ${Number(part.id)}, ${JSON.stringify(part.prompt)})`);
          for (const index of list) {
            while (index > written + WINDOW) { stop(); await pause(); }
            stop();
            const into = Math.max(0, index / fps - part.out);
            if (part.kind === 'play') {
              const drawn = await session.evaluate(`window.__frame(${part.from + into})`);
              if (drawn.state === 'ready') { gpuUsed = true; if (drawn.width) gpuSize = `${drawn.width}x${drawn.height}`; }
              image = await session.capture(format);
            } else if (part.kind === 'question') {
              const revealed = into >= part.think;
              const left = revealed ? 0 : Math.ceil(part.think - into);
              if (key !== `${revealed}:${left}`) {
                key = `${revealed}:${left}`;
                await session.evaluate(`window.__question(${JSON.stringify(part.card)}, ${revealed}, ${left})`);
                image = await session.capture(format);
              }
            } else {
              const state = await session.evaluate(`window.__demo(${into / part.seconds})`);
              if (index === list[list.length - 1]) outcomes.push(`demonstration ${part.id} at ${part.at.toFixed(1)} s: ${state}`);
              image = await session.capture(format);
            }
            deliver(index, image);
          }
        }
      } catch (error) { failed ??= error; throw error; }
    }));
    if (failed) throw failed;
    if (results.some((r) => r.status === 'rejected')) refuse('a capture worker failed');
    stop();
    await writing;
    child.stdin.end();
    const status = await closed;
    if (status !== 0) refuse(`FFmpeg failed (${status}): ${log.trim().split(/\r?\n/).pop() ?? ''}`);
    if (job.requireGpu && !gpuUsed) refuse('--renderer gpu was requested but no frame was drawn by the GPU adapter');
    if (audio.length) checkStreams(ffmpeg, partial, seconds, 1 / fps);
    // Recorded before the file takes its final name: a refused record leaves no distributable file behind.
    job.rights.record(createHash('sha256').update(readFileSync(partial)).digest('hex'));
    renameSync(partial, out);
    for (const outcome of outcomes) process.stdout.write(`${outcome}\n`);
    if (gpuSize) {
      const native = Math.min(4, job.scale);
      process.stdout.write(`gpu        3D canvas ${gpuSize} for a ${pixels[0]}x${pixels[1]} video (asked ${native}x; a smaller canvas is scaled up)\n`);
    }
    for (const kind of job.subtitles) {
      const path = out.replace(/\.mp4$/i, `.${kind}`);
      writeFileSync(path, subtitleText(cues, kind === 'vtt'), { flag: job.overwrite ? 'w' : 'wx' });
      process.stdout.write(`subtitles  ${path}\n`);
    }
    const took = ((Date.now() - started) / 1000).toFixed(1);
    process.stdout.write(`written    ${out} (${statSync(out).size} bytes, ${pixels[0]}x${pixels[1]}, ${fps} fps, ${seconds.toFixed(2)} s, ${audio.length ? 'with narration' : 'silent'}, 3D ${gpuUsed ? 'GPU' : 'vector'}, captured in ${took} s)\n`);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) { const gone = once(child, 'close'); child.kill(); await gone.catch(() => {}); }
    await Promise.all(sessions.map((session) => session.close()));
    server?.close();
    rmSync(work, { recursive: true, force: true });
    rmSync(partial, { force: true });
  }
}

async function main(argv) {
  const flag = { type: 'boolean', default: false };
  const text = { type: 'string' };
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      out: text, preset: text, resolution: text, aspect: text, fps: text, quality: text, renderer: text, encoder: text, workers: text,
      think: text, reveal: text, demo: text, scenes: text, from: text, to: text, subtitles: text, assets: text, 'max-minutes': text,
      'no-questions': flag, 'no-demos': flag, 'split-scenes': flag, 'no-captions': flag, silent: flag, 'no-normalize': flag,
      overwrite: flag, cinematic: flag, 'stdin-cancel': flag, check: flag, help: flag, lighting: text, surfaces: text, 'clip-board': flag,
      purpose: text, by: text, 'no-intelligence': flag, records: text, intel: text,
    },
  });
  if (values.help || positionals.length !== 1) { process.stdout.write(USAGE); return values.help ? 0 : 2; }
  const input = resolve(positionals[0]);
  if (extname(input).toLowerCase() !== '.ves' || !existsSync(input)) refuse('give an existing compiled .ves lesson');
  const pick = (table, value, name) => (Object.hasOwn(table, value) ? table[value] : refuse(`${name} must be one of ${Object.keys(table).join(', ')}`));
  const preset = values.preset === undefined ? {} : pick(PRESETS, values.preset, '--preset');
  const resolution = (values.resolution ?? preset.resolution ?? '1080p').toLowerCase();
  const short = pick(SIZES, resolution, '--resolution');
  const aspect = values.aspect ?? '16:9';
  const layout = pick(ASPECTS, aspect, '--aspect');
  const crf = pick(QUALITY, values.quality ?? preset.quality ?? 'standard', '--quality');
  const fps = Number(values.fps ?? preset.fps ?? 30);
  if (![24, 30, 60].includes(fps)) refuse('--fps must be 24, 30 or 60');
  const number = (value, fallback, min, max, name) => {
    const n = value === undefined ? fallback : Number(value);
    return Number.isFinite(n) && n >= min && n <= max ? n : refuse(`${name} must be from ${min} to ${max}`);
  };
  const think = number(values.think, 5, 1, 60, '--think');
  const reveal = number(values.reveal, 4, 1, 60, '--reveal');
  const demo = number(values.demo, 5, 2, 30, '--demo');
  const maxMinutes = number(values['max-minutes'], DEFAULT_MAX_MINUTES, 0.1, HARD_MAX_MINUTES, '--max-minutes');
  const workers = Math.floor(number(values.workers, Math.max(1, Math.min(resolution === '4k' ? 2 : 4, Math.floor(availableParallelism() / 4))), 1, 8, '--workers'));
  const renderer = values.renderer ?? 'auto';
  if (!['auto', 'gpu', 'vector'].includes(renderer)) refuse('--renderer must be auto, gpu or vector');
  const wantedEncoder = values.encoder ?? 'auto';
  if (!['auto', 'nvenc', 'qsv', 'mf', 'x264'].includes(wantedEncoder)) refuse('--encoder must be auto, nvenc, qsv, mf or x264');
  const subtitles = values.subtitles === undefined ? [] : pick({ srt: ['srt'], vtt: ['vtt'], both: ['srt', 'vtt'] }, values.subtitles, '--subtitles');

  const lessonBytes = readFileSync(input);
  const lesson = decodeLessonStrict(lessonBytes);
  const byId = new Map(lesson.scenes.map((s) => [s.id, s]));
  let total = 0;
  const sceneList = lesson.metadata.main.map((id) => { const scene = byId.get(id); const entry = { scene, start: total }; total += scene.durationTicks / 10; return entry; });
  if (total <= 0) refuse('the lesson has no duration');

  let from = number(values.from, 0, 0, total, '--from');
  let to = number(values.to, total, 0, total, '--to');
  const sceneStart = (i) => (i < sceneList.length ? sceneList[i].start : total);
  if (values.scenes !== undefined) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(values.scenes);
    const first = m ? Number(m[1]) - 1 : -1;
    const last = m ? Number(m[2] ?? m[1]) - 1 : -1;
    if (first < 0 || last < first || last >= sceneList.length) refuse(`--scenes must lie within 1-${sceneList.length}`);
    from = sceneStart(first);
    to = sceneStart(last + 1);
  }
  if (to <= from) refuse('the selected section is empty');

  const holds = findHolds(lesson, sceneList, { questions: !values['no-questions'], demos: !values['no-demos'], think, reveal, demo });
  const segments = cueSegments(lesson, sceneList);
  const ranges = values['split-scenes']
    ? sceneList.map((s, i) => ({ suffix: `-s${String(i + 1).padStart(2, '0')}`, from: Math.max(from, s.start), to: Math.min(to, sceneStart(i + 1)) })).filter((r) => r.to > r.from)
    : [{ suffix: '', from, to }];
  const outputs = ranges.map((range) => {
    const timeline = buildTimeline(holds, range.from, range.to);
    if (timeline.seconds > maxMinutes * 60) refuse(`the video would be ${(timeline.seconds / 60).toFixed(1)} minutes; raise --max-minutes (now ${maxMinutes})`);
    return { suffix: range.suffix, timeline, cues: placeCues(segments, timeline.parts) };
  });

  const heard = new Set(values.silent ? [] : outputs.flatMap((o) => o.cues.map((c) => c.assetId)).filter((id) => id !== null));
  const assetDir = resolve(values.assets ?? join(dirname(input), 'assets'));
  const visual = new Map();
  const audioFiles = new Map();
  for (const asset of lesson.assets) {
    if (asset.kind === AUDIO_KIND && !heard.has(asset.id)) continue;
    const found = readAsset(assetDir, asset);
    if (!found) refuse(`asset ${asset.id} is not in ${assetDir}${asset.kind === AUDIO_KIND ? '; pass --assets, or --silent to export without narration' : '; pass --assets'}`);
    if (asset.kind === AUDIO_KIND) audioFiles.set(asset.id, found.path); else visual.set(asset.id, found.bytes);
  }

  const ffmpeg = process.env.VESSION_FFMPEG || 'ffmpeg';
  const pixels = [layout[0] * short / 720, layout[1] * short / 720];
  const encoder = pickEncoder(ffmpeg, wantedEncoder, crf, values.preset === 'preview');
  const browser = findBrowser();
  const length = outputs.reduce((n, o) => n + o.timeline.seconds, 0);
  const count = (kind) => outputs.reduce((n, o) => n + o.timeline.parts.filter((p) => p.kind === kind).length, 0);
  process.stdout.write(`lesson     ${basename(input)}: ${total.toFixed(2)} s, ${sceneList.length} scene(s)\n`);
  process.stdout.write(`video      ${pixels[0]}x${pixels[1]} (${aspect}) at ${fps} fps, ${outputs.length} file(s), ${length.toFixed(2)} s, ${count('question')} question pause(s), ${count('demo')} demonstration(s)\n`);
  if (!heard.size) process.stdout.write(`warning    ${values.silent ? 'narration left out (--silent)' : 'no recorded narration: the video is silent'}\n`);
  if (!encoder) refuse('no usable FFmpeg H.264 encoder. Install FFmpeg (winget install Gyan.FFmpeg), set VESSION_FFMPEG, or try --encoder x264');
  if (!browser) refuse('Chrome or Edge was not found; set VESSION_BROWSER');
  process.stdout.write(`tools      encoder ${encoder.name}, renderer ${renderer}, ${workers} capture worker(s)\n`);
  const purpose = values.purpose ?? 'preview';
  if (!['preview', 'distribution'].includes(purpose)) refuse('--purpose must be preview or distribution');
  let rights;
  try {
    rights = videoRights({
      intelDir: resolve(values.intel ?? join(ROOT, 'local/intelligence')), purpose,
      lesson: { lessonId: lesson.metadata.lessonId, revision: lesson.metadata.revision, locale: lesson.metadata.locale, sha256: createHash('sha256').update(lessonBytes).digest('hex') },
      assetDigests: lesson.assets.map((a) => Buffer.from(a.sha256).toString('hex')),
      by: values.by, noIntelligenceUsed: values['no-intelligence'], records: values.records?.split(',').map((k) => k.trim()).filter(Boolean),
    });
  } catch (error) { refuse(error.message); }
  process.stdout.write(`rights     ${rights.summary}\n`);
  const sizeOf = (kindIsAudio) => lesson.assets.filter((a) => (a.kind === AUDIO_KIND) === kindIsAudio).reduce((n, a) => n + a.sizeBytes, 0);
  process.stdout.write(`bytes      instructions ${lessonBytes.length}, audio assets ${sizeOf(true)}, other assets ${sizeOf(false)}\n`);
  if (values.check) return 0;

  const base = resolve(values.out ?? join(ROOT, 'local/video', `${basename(input, extname(input))}-${resolution}.mp4`));
  if (extname(base).toLowerCase() !== '.mp4') refuse('--out must end in .mp4');
  const paths = outputs.map((o) => base.replace(/\.mp4$/i, `${o.suffix}.mp4`));
  if (!values.overwrite) {
    for (const path of paths.flatMap((p) => [p, ...subtitles.map((k) => p.replace(/\.mp4$/i, `.${k}`))])) if (existsSync(path)) refuse(`${path} already exists; pass --overwrite`);
  }
  mkdirSync(dirname(base), { recursive: true });
  const disk = statfsSync(dirname(base));
  if (disk.bavail * disk.bsize < MIN_FREE_BYTES) refuse('less than 1 GB is free on the output drive');

  let cancelled = false;
  const cancel = () => { cancelled = true; };
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  if (values['stdin-cancel']) {
    process.stdin.on('data', (chunk) => { if (String(chunk).includes('cancel')) cancel(); });
    process.stdin.unref?.();
  }
  // One export at a time on this machine: capture browsers and the encoder already use it fully.
  mkdirSync(dirname(LOCK), { recursive: true });
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  try { writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); } catch {
    if (alive(Number(readFileSync(LOCK, 'utf8')))) refuse('another video export is running');
    writeFileSync(LOCK, String(process.pid));
  }
  process.once('exit', () => rmSync(LOCK, { force: true }));
  const playerFiles = new Map();
  const job = {
    rights, playerFiles, deadline: Date.now() + MAX_RUN_MS,
    fps, pixels, layout, scale: short / 720, ffmpeg, encoder, browser, workers, lessonBytes, visual, audioFiles, subtitles,
    captions: !values['no-captions'] && (lesson.narration?.length ?? 0) > 0, normalize: !values['no-normalize'], overwrite: values.overwrite, fast: values.preset === 'preview',
    cinematic: values.cinematic, lighting: lightingOf(values.lighting), surfaces: values.surfaces === undefined ? null : resolve(values.surfaces), clipBoard: values['clip-board'] === true, gpu: renderer !== 'vector', requireGpu: renderer === 'gpu', cancelled: () => cancelled,
  };
  for (let i = 0; i < outputs.length; i++) {
    if (cancelled) refuse('cancelled');
    const cues = values.silent ? outputs[i].cues.map((c) => ({ ...c, assetId: null })) : outputs[i].cues;
    await render(job, outputs[i].timeline, paths[i], cues);
  }
  process.stdout.write(`bytes      player ${[...playerFiles.values()].reduce((n, b) => n + b, 0)} (uncompressed scripts this lesson loaded); media made locally, no provider cost measured\n`);
  return 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`video export: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = error instanceof ExportError ? 1 : 2;
}
if (process.argv.includes('--stdin-cancel')) process.stdin.destroy();
