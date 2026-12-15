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
import { AssetKind, LIMITS, Op } from '../../packages/protocol/dist/index.js';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';
import { videoRights } from '../build/dist/foundation/video-rights.js';
import { PAGE_JS, page } from './page.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** Short side in pixels; the board is always laid out with a 720 px short side and scaled up. */
const SIZES = { '720p': 720, '1080p': 1080, '1440p': 1440, '4k': 2160 };
const ASPECTS = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] };
const QUALITY = { small: 27, standard: 21, high: 17 };
const PRESETS = { preview: { resolution: '720p', fps: '24', quality: 'small' }, final: { resolution: '1080p', fps: '30', quality: 'high' } };
const DEFAULT_MAX_MINUTES = 30;
const HARD_MAX_MINUTES = 180;
const MAX_ASSET_BYTES = {
  [AssetKind.IMAGE]: LIMITS.maxImageBytes,
  [AssetKind.AUDIO]: LIMITS.maxAudioBytes,
  [AssetKind.MODEL]: LIMITS.maxModelBytes,
  [AssetKind.DEFORM]: LIMITS.maxDeformBytes,
  [AssetKind.CLOTH]: LIMITS.maxClothBytes,
  [AssetKind.REGIONS]: LIMITS.maxRegionsBytes,
  [AssetKind.PARTICLES]: LIMITS.maxParticlesBytes,
  [AssetKind.COUPLING]: LIMITS.maxCouplingBytes,
  [AssetKind.PHYSICS]: LIMITS.maxPhysicsBytes,
};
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
  --music <file>          one local music file under the narration (wav, mp3, ogg, flac or m4a); needs --music-rights
  --music-rights <text>   who owns the music and the licence that allows this export (recorded in the output log, never checked online)
  --music-gain-db <n>     music level before ducking, -40..0 (default -18)
  --music-duck-db <n>     how far the music drops while narration speaks, 0..24 (default 12)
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
  const cap = MAX_ASSET_BYTES[asset.kind] ?? LIMITS.maxModelBytes;
  if (statSync(path).size !== asset.sizeBytes || asset.sizeBytes > cap) refuse(`asset ${asset.id} has the wrong size`);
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

/** Music under the narration: looped to the exact length, faded at both ends, ducked by the narration with a side-chain compressor, then summed. */
function mixMusic(ffmpeg, narration, music, seconds, out) {
  const fade = Math.min(1.5, seconds / 4), gain = music.gainDb;
  const graph = `[1:a]aresample=${RATE},aformat=channel_layouts=mono,volume=${gain}dB,afade=t=in:d=${fade.toFixed(3)},afade=t=out:st=${(seconds - fade).toFixed(3)}:d=${fade.toFixed(3)}[m];[0:a]asplit=2[n][k];[m][k]sidechaincompress=threshold=0.02:ratio=${Math.max(1, music.duckDb / 2 + 1).toFixed(2)}:attack=30:release=500:makeup=1[d];[n][d]amix=inputs=2:normalize=0:duration=first[o]`;
  const run = spawnSync(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-protocol_whitelist', 'file,pipe', '-i', narration, '-stream_loop', '-1', '-i', music.file, '-filter_complex', graph, '-map', '[o]', '-t', seconds.toFixed(6), '-ar', String(RATE), '-ac', '1', '-c:a', 'pcm_s16le', out], { windowsHide: true, timeout: 300_000, encoding: 'utf8' });
  if (run.error || run.status !== 0) refuse(`the music could not be mixed: ${(run.stderr ?? '').slice(0, 200)}`);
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

/** Shared page HTML and script live in ./page.mjs so tools/assets/character-proof.mjs imports them cleanly. */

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
    const sound = audio.length > 0 || job.music !== null;
    if (sound) mixAudio(ffmpeg, audio, job.audioFiles, seconds, wav);
    if (job.music) { const bed = join(work, 'bed.wav'); mixMusic(ffmpeg, wav, job.music, seconds, bed); renameSync(bed, wav); }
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
      ...(sound ? ['-i', wav, ...(job.normalize ? ['-af', 'loudnorm=I=-16:TP=-1.5:LRA=11'] : []), '-ar', String(RATE), '-c:a', 'aac', '-b:a', '160k'] : []),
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
    if (sound) checkStreams(ffmpeg, partial, seconds, 1 / fps);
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
    process.stdout.write(`written    ${out} (${statSync(out).size} bytes, ${pixels[0]}x${pixels[1]}, ${fps} fps, ${seconds.toFixed(2)} s, ${audio.length ? (job.music ? 'narration and music' : 'with narration') : (job.music ? 'music only' : 'silent')}, 3D ${gpuUsed ? 'GPU' : 'vector'}, captured in ${took} s)\n`);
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
      music: text, 'music-rights': text, 'music-gain-db': text, 'music-duck-db': text,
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
  let music = null;
  if (values.music !== undefined) {
    if (values['split-scenes'] || values.scenes !== undefined || values.from !== undefined || values.to !== undefined) refuse('music is mixed over the whole film; do not combine --music with --scenes, --from, --to or --split-scenes');
    const file = resolve(values.music), rightsText = (values['music-rights'] ?? '').trim(), gainDb = Number(values['music-gain-db'] ?? -18), duckDb = Number(values['music-duck-db'] ?? 12);
    if (!existsSync(file) || !['.wav', '.mp3', '.ogg', '.flac', '.m4a'].includes(extname(file).toLowerCase())) refuse('give an existing local music file (wav, mp3, ogg, flac or m4a)');
    if (statSync(file).size > 100_000_000) refuse('the music file is larger than 100 MB');
    if (rightsText.length < 8) refuse('--music-rights must say who owns the music and which licence allows this export');
    if (!(gainDb >= -40 && gainDb <= 0) || !(duckDb >= 0 && duckDb <= 24)) refuse('--music-gain-db must be -40..0 and --music-duck-db 0..24');
    music = { file, gainDb, duckDb, rights: rightsText.slice(0, 200) };
    process.stdout.write(`music      ${basename(file)} at ${gainDb} dB, ducked ${duckDb} dB under narration; rights as stated by the owner: ${music.rights}
`);
  }
  const playerFiles = new Map();
  const job = {
    music, rights, playerFiles, deadline: Date.now() + MAX_RUN_MS,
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
