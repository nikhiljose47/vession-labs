#!/usr/bin/env node
/**
 * Vession Console: a very small local GUI over the existing command-line tools.
 *
 * It adds no capability of its own. Every action is one of the existing `vession` or `caretaker`
 * commands, started with a fixed argument list and no shell, so a browser can only choose a lesson
 * id and a switch, never a command. It binds the loopback interface only, refuses any Host header
 * that is not loopback, and needs a per-run secret token on every API call. It writes only under
 * local/ and never runs the human-only Caretaker steps (apply, mark, approve, knowledge, release).
 * It holds no model credential: "Ask my AI" is the existing `create --provider`, which reads the
 * git-ignored local/caretaker.json, and it needs an explicit confirmation each time.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, unlinkSync, copyFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile as compileLesson, compileSemantic, convertProposal, presentationIssues } from '../../packages/authoring/dist/index.js';
import { LIMITS } from '../../packages/protocol/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { buildReviewRequest, buildRevisionPrompt, buildSpatialPrompt, spatialExample, validateSpatialImport, VARIANTS } from './spatial.mjs';
import { gzipSync } from 'node:zlib';
import { handleIntel } from './intel-mount.mjs';
import { createDraft as curriculumDraft, markItem as curriculumMark, overview as curriculumOverview, readOutput as curriculumFile, saveItem as curriculumSave } from './curriculum-hub.mjs';
import { createStudio } from './studio-hub.mjs';
import { handleDirected } from './directed-mount.mjs';
import { convertImage, importIntoLesson } from '../../lessons/catalog/image-to-vession.mjs';
import { acceptPlan, acceptedBrief, checkPlan, flowConfig, generationPrompt, intentErrors, planPrompt, repairPrompt, supported } from './flow.mjs';
import { buildReport, compareReports, snapshotOf } from './scoring.mjs';
import { appendHistory, listHistory, listRatings, loadProfile, loadRegistry, loadRubric, saveProfileDecision, saveRating, validateRating } from './quality-store.mjs';
// Lessons may declare a bare language ("en"); narration needs a regional code.
const narrationLocale = (l) => typeof l !== 'string' ? null : (/^[a-z]{2}$/i.test(l) ? `${l.toLowerCase()}-IN` : l);
import { makePlan, validatePlan } from '../../tools/build/dist/narration/script.js';
import { buildBundle, bundleManifest, renderBundle } from '../../tools/caretaker/dist/authoring-bundle.js';
import { TEACHER_VOICES } from '../../tools/build/dist/narration/voices.js';
import { loadProviderConfig } from '../../tools/caretaker/dist/provider.js';
import { NOTES_NAME, buildAuthoringPrompt, buildNotes, listFeedback, listReviews, payloadReport, resolveFeedback, saveFeedback, saveReview, validateFeedback, validateReview } from './quality.mjs';
import { SAMPLES_DIR, SLUG_RE, SOURCE_DIRS, audioPaths, buildIntake, parseNarrationScript, parseRef, readLessonText, reportRunId } from './lib.mjs';

const ROOT = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const port = Number(process.env.VESSION_CONSOLE_PORT ?? 4175);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  process.stderr.write('VESSION_CONSOLE_PORT must be an integer between 1024 and 65535.\n');
  process.exit(2);
}
process.chdir(ROOT); // the Content Factory keeps plan paths relative to the repository root
const studio = createStudio(ROOT, process.env.VESSION_STUDIO_DIR ? { base: process.env.VESSION_STUDIO_DIR, audioCache: join(process.env.VESSION_STUDIO_DIR, 'audio-cache'), intelDir: join(process.env.VESSION_STUDIO_DIR, 'intelligence') } : {});
/** Teacher Studio POST routes: local files, and the configured local AI only through "start". */
const STUDIO_POST = {
  collection: (b) => ({ id: studio.putCollection(b) }), check: studio.checkIntake, import: studio.importTopics, topic: studio.putTopic, plan: studio.planBatch, batch: studio.createBatch,
  reply: (b) => studio.importReply(b.job, String(b.name ?? '').slice(0, 120), b.text), start: (b) => studio.start(b.job, b), control: (b) => studio.control(b.job, b.action, Array.isArray(b.lessons) ? b.lessons.map(String) : []),
  layout: (b) => studio.layout(b.job, b.lesson, b.moves, b.keep === true), edit: (b) => studio.edit(b.job, b.lesson, b.changes, b.keep === true), look: (b) => studio.look(b.job, b.lesson, b.choices, b.keep === true), remake: (b) => studio.remake(b.job, b.lesson, b.choices), restore: (b) => studio.restore(b.job, b.lesson, b.revision), archive: (b) => studio.archive(b.items, b.on), copy: (b) => studio.copyIn(b),
  recording: (b) => studio.recording(b.job, b.lesson, b.cue, b.name, b.data), 'sound-plan': (b) => studio.soundPlan(b.job, b.lesson, b), sound: (b) => studio.sound(b.job, b.lesson, b), sample: (b) => studio.sample(b.job, b.lesson, b),
  'edit-view': (b) => studio.editView(b), 'edit-save': (b) => studio.editSave(b), 'edit-recording': (b) => studio.editRecording(b.name, b.data),
  'import-ves': (b) => studio.importBundle(b), 'attach-source': (b) => studio.attachSource(b.id, b.text), 'export-plan': (b) => studio.exportPlan(b.scope, b.kind), export: (b) => studio.exportLessons(b),
};
const STUDIO_GET = {
  home: () => studio.home(), collection: (q) => studio.collection(q('id')), topic: (q) => studio.topic(q('collection'), q('id')), job: (q) => studio.jobView(q('id')), estimate: (q) => studio.estimate(q('id')), lessons: () => ({ lessons: studio.lessons(), imports: studio.imports() }),
  lesson: (q) => studio.lesson(q('job'), q('id')), exports: () => ({ exports: studio.exportsMade(), choices: studio.exportChoices() }),
};
const TOKEN = randomBytes(24).toString('hex');
const MAX_BODY = 11_000_000;
const MAX_OUTPUT = 300_000;
const JOB_TIMEOUT_MS = 20 * 60_000;
const RUN_RE = /^[A-Za-z0-9._-]{1,80}$/;
const SHOT_RE = /^[A-Za-z0-9._-]{1,120}\.png$/;
const VESSION_CLI = 'tools/build/dist/cli.js';
const CARETAKER_CLI = 'tools/caretaker/dist/cli.js';
const MIME = { '.mjs': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.map': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const DEMO_LESSON = 'examples/smoke-circle-starter';

const devHtml = readFileSync(join(ROOT, 'apps/console/dev/index.html'), 'utf8');
const aboutHtml = readFileSync(join(ROOT, 'apps/console/about.html'), 'utf8');
const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(devHtml)?.[1] ?? '';
// Public site (apps/site): static shell + modules, deployable separately from this workspace. It shares the import map so the CSP hash matches.
const siteHtml = readFileSync(join(ROOT, 'apps/site/index.html'), 'utf8').replace('__IMPORTMAP__', () => importMap);
const SITE_ROUTE = /^\/(?:create(?:\/[a-z0-9-]{1,41}){0,2}(?:\/brief)?|for\/[a-z]{1,20})\/?$/;
const SITE_FILE = /^\/apps\/site\/(?:site\.css|theme\.css|nav\.js|teacher-studio\.m?js|studio-create\.js|studio-library\.js|studio-ui\.js|scene-looks\.mjs|edit-lesson\.js|bulk\.mjs|app\.js|purposes\.mjs|assist\.mjs|progress\.mjs|story\.mjs|scene3d\.mjs|journey\.js|film\.js|scenes\.mjs|expand\.mjs|diagrams\.mjs|science\.mjs|math\.mjs|pictures\.mjs|compose\.mjs|attach\.mjs|place\.mjs|layers\.mjs|promo\.mjs|rig2d\.mjs|motion\.mjs|assets2d\.mjs|sceneroute\.mjs|workspace\.mjs|kind-info\.mjs|quick\.js|explain\.js|teacher\.mjs|teacher-examples.mjs|teacher-config.mjs|teacher-flow.js|teacher-flow.mjs|experiment\.m?js|prob.mjs|semantic.mjs|intelligence.mjs|curriculum.mjs|teaching-request.mjs|teaching-policy.mjs|scenario.mjs|zip.mjs|file-name\.mjs|coach-timing\.mjs|coach-flow\.mjs|coach-art\.mjs|machine\.js|brief\.mjs|registry\.mjs|looks\.mjs|drafts\.mjs|create\.js|project\.mjs|storyboard\.mjs|recipes\.mjs|shots\.mjs|production\.mjs|shot-editor\.js|data\.mjs|land\.mjs|templates\.mjs|kits\.mjs|reuse\.js|art-vector\.mjs|library\.mjs|editor\.js|video\.js|generation\.js|player\.js|showcase\.js|ui\.js)$/;
const CSP = [
  "default-src 'none'", `script-src 'self' 'wasm-unsafe-eval' 'sha256-${createHash('sha256').update(importMap.replace(/\r\n?/g, '\n')).digest('base64')}'`,
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:", "connect-src 'self' blob:", // blob: lets the 3D adapter read textures embedded in a verified model
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

/** An asset the lesson declares by hash: an imported copy, or any `assets/` folder one level under local/. Hash-named files only. */
function findAsset(sha) {
  const folders = ['local/console/image-assets', 'apps/site/art'];
  try { for (const entry of readdirSync(join(ROOT, 'local'), { withFileTypes: true })) if (entry.isDirectory()) folders.push(`local/${entry.name}/assets`); } catch { /* no local folder yet */ }
  // exported demo bundles keep their assets one level deeper; cached deformation demos use a flat hash folder
  try { for (const entry of readdirSync(join(ROOT, 'local/audio/export'), { withFileTypes: true })) if (entry.isDirectory()) folders.push(`local/audio/export/${entry.name}/assets`); } catch { /* no exports yet */ }
  folders.push('local/deform-assets');
  for (const folder of folders) {
    const path = inside(`${folder}/${sha}`);
    if (path && existsSync(path)) return path;
  }
  return null;
}

// The packaged copy for one teacher (tools/desktop/pack.mjs) starts with VESSION_ONLY=native: pages then offer Native 2D and hide the 2.5D and 3D choices. A view switch, not access control.
const NATIVE_ONLY = process.env.VESSION_ONLY === 'native';
const send = (res, status, body, type = 'application/json; charset=utf-8') => {
  let data = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
  if (NATIVE_ONLY && type === MIME['.html'] && typeof data === 'string') data = data.replace('<head>', '<head><meta name="vession-only" content="native">');
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP });
  res.end(data);
};
const fail = (res, status, message) => send(res, status, { error: message });

function readBody(req) {
  return new Promise((done, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const authorised = (req) => {
  const given = Buffer.from(String(req.headers['x-console-token'] ?? ''));
  const want = Buffer.from(TOKEN);
  return given.length === want.length && timingSafeEqual(given, want);
};

/** A path under the repository, or null if it escapes (including through links). */
function inside(rel) {
  try {
    const actual = realpathSync(resolve(ROOT, rel));
    const back = relative(ROOT, actual);
    return back === '..' || back.startsWith(`..${sep}`) ? null : actual;
  } catch { return null; }
}

/** Scope artifacts to the source folder and exact input bytes. */
function compiledStem(ref) {
  const source = inside(ref.rel);
  return source ? `local/console/compiled/${ref.dir}/${ref.id}-${sha256File(source)}` : null;
}

function compiledOutput(ref, kind) {
  const stem = compiledStem(ref);
  if (!stem) return null;
  const ves = inside(`${stem}.ves`);
  const manifest = inside(`${stem}.manifest.json`);
  return ves && manifest ? (kind === 'manifest' ? manifest : ves) : null;
}

function listLessons() {
  const out = [];
  const samples = join(ROOT, SAMPLES_DIR);
  if (existsSync(samples)) {
    for (const id of readdirSync(samples).sort()) {
      const folder = join(samples, id);
      if (!SLUG_RE.test(id) || !statSync(folder).isDirectory() || !existsSync(join(folder, 'lesson.json'))) continue;
      out.push({ ref: `samples/${id}`, id, dir: 'samples', script: existsSync(join(folder, 'narration.txt')), audio: existsSync(join(folder, 'audio', 'lesson.ves')) });
    }
  }
  for (const [dir, rel] of Object.entries(SOURCE_DIRS)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) continue;
    for (const file of readdirSync(abs).sort()) {
      const id = file.endsWith('.json') ? file.slice(0, -5) : '';
      if (SLUG_RE.test(id) && statSync(join(abs, file)).isFile()) out.push({ ref: `${dir}/${id}`, id, dir });
    }
  }
  return out;
}

/** Merge a script (plain text or JSON) into the saved plan, or a fresh one. Throws with a plain message. */
function planFromScript(ref, bytes, lesson, locale, text) {
  const parsed = parseNarrationScript(text, lesson.scenes.map(s => ({ id: s.id, durationTicks: s.durationTicks })));
  if (parsed.error) throw new Error(parsed.error);
  const path = inside(`${audioPaths(ref).work}/plan.json`);
  let plan = makePlan(bytes, lesson, locale, 'friendly-classroom');
  if (path) { try { plan = validatePlan(JSON.parse(readFileSync(path, 'utf8')), bytes, lesson); } catch { /* no saved script yet */ } }
  const used = new Set(plan.scenes.flatMap(s => s.cues.map(c => c.id)));
  let n = 1;
  for (const incoming of parsed.scenes) {
    const scene = plan.scenes.find(s => s.sceneId === incoming.sceneId);
    if (!scene) throw new Error(`Scene ${incoming.sceneId} is not in the narration plan.`);
    scene.cues = incoming.cues.map(c => { while (used.has(`cue-${n}`)) n++; used.add(`cue-${n}`); return { id: `cue-${n}`, text: c.text, fromTick: c.fromTick, toTick: c.toTick }; });
  }
  validatePlan(plan, bytes, lesson);
  return { plan, notes: parsed.notes };
}

const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/** Shipped sample audio is playable when its binding names the current lesson bytes. */
function sampleAudioReady(ref) {
  const ap = audioPaths(ref);
  if (!ap.sampleBinding) return false;
  const binding = inside(ap.sampleBinding);
  const lesson = inside(ref.rel);
  if (!binding || !lesson || !inside(`${ap.bundle}/lesson.ves`)) return false;
  try { return JSON.parse(readFileSync(binding, 'utf8')).source === sha256File(lesson); } catch { return false; }
}

/** Source hash, revision and id of the lesson a feedback item or review is tied to. */
function lessonContext(ref) {
  const path = inside(ref.rel);
  if (!path) return null;
  const bytes = readFileSync(path);
  let revision = null;
  try { const r = JSON.parse(bytes.toString('utf8'))?.metadata?.revision; revision = Number.isInteger(r) ? r : null; } catch { /* unreadable source: hash still identifies it */ }
  return { lessonId: ref.id, sourceSha256: createHash('sha256').update(bytes).digest('hex'), revision, runtimeVersion: aboutMeta().runtime ?? 'unknown' };
}

/** Compiled and gzip bytes of the current source's compile output, if it has been compiled. */
function payloadFor(ref) {
  const ves = compiledOutput(ref, 'ves');
  return ves && existsSync(ves) ? payloadReport(ves) : null;
}

/** Whether a provider is configured. Reads the git-ignored config; never returns a command line or secret. */
function aiStatus() {
  const loaded = loadProviderConfig(ROOT);
  if (loaded.error) return { configured: false, error: loaded.error, note: 'Fix local/caretaker.json, or use the prompt buttons above and import the reply; nothing else is needed.' };
  if (!loaded.config) return { configured: false, note: 'No AI is configured. Use the prompt buttons above, paste it into any AI chat, then import the reply. Reports and notes work without an AI.' };
  const caps = loaded.config.capabilities ?? { imageAnalysis: false };
  return { configured: true, provider: `command:${loaded.config.command.split(/[\\/]/).pop()}`, timeoutSeconds: loaded.config.timeoutSeconds, imageAnalysis: caps.imageAnalysis === true, tokenUsage: 'not reported by a command-type tool', liveCall: 'NOT RUN: nothing is sent until you press an AI button and confirm.' };
}

// --- Quality scores (VQS / PQS / CUS): deterministic, local, no model call -------------------------------
const reportCache = new Map();
function qualityInputs(body) {
  const ref = body.ref ? parseRef(body.ref) : null;
  let sourceText = '';
  if (ref) {
    const path = inside(ref.rel);
    if (path && existsSync(path)) sourceText = typeof body.text === 'string' && body.text.length <= 2_000_000 ? body.text : readFileSync(path, 'utf8');
  }
  let source = null;
  try { const v = sourceText ? JSON.parse(sourceText) : null; source = v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { source = null; }
  const b = body.brief && typeof body.brief === 'object' ? body.brief : {};
  const brief = {};
  for (const k of ['grade', 'objectives', 'chapter', 'minutes', 'feedback', 'title', 'locale', 'plan']) brief[k] = typeof b[k] === 'string' || typeof b[k] === 'number' ? String(b[k]).slice(0, 60_000) : '';
  const typed = ['grade', 'objectives', 'chapter', 'feedback', 'title', 'plan'].some((k) => brief[k].trim() !== '');
  return { ref, sourceText, source, brief, promptText: typed ? buildAuthoringPrompt(ROOT, brief).text : '' };
}
function qualityReport(body) {
  const started = globalThis.performance.now();
  const rubric = loadRubric(ROOT);
  const registry = loadRegistry(ROOT, aboutMeta().runtime ?? 'unknown');
  const { ref, sourceText, source, brief, promptText } = qualityInputs(body);
  const lessonId = ref?.id ?? null;
  const ratings = lessonId ? listRatings(ROOT, lessonId) : [];
  const profile = lessonId ? loadProfile(ROOT, lessonId) : { revision: 0, families: {} };
  const key = createHash('sha256').update(JSON.stringify([rubric.rubricVersion, registry.hash, sourceText, promptText, profile, ratings.map((r) => r.id)])).digest('hex');
  let comp = null;
  let report = reportCache.get(key);
  let cached = true;
  if (!report) {
    cached = false;
    if (source) {
      try {
        const r = compileLesson(sourceText);
        const errors = r.diagnostics.filter((d) => d.severity === 'error').map((d) => ({ path: d.path ?? '', message: d.message }));
        comp = { ok: errors.length === 0 && Boolean(r.bytes), errors, canonicalBytes: r.bytes?.length ?? 0, gzipBytes: r.bytes ? gzipSync(r.bytes).length : null };
      } catch (error) { comp = { ok: false, errors: [{ path: '', message: String(error?.message ?? error).slice(0, 300) }], canonicalBytes: 0 }; }
    } else if (sourceText) comp = { ok: false, errors: [{ path: '', message: 'The file is not valid JSON.' }], canonicalBytes: 0 };
    report = buildReport({ source, sourceText, compile: comp, brief, promptText, registry, rubric, ratings, profile, now: new Date().toISOString() });
    if (reportCache.size >= 24) reportCache.delete(reportCache.keys().next().value);
    reportCache.set(key, report);
  }
  let history = [];
  let compared = null;
  if (lessonId) {
    if (body.recheck === true) appendHistory(ROOT, snapshotOf(report));
    history = listHistory(ROOT, lessonId);
    const prev = [...history].reverse().find((h) => h.sourceHash !== report.sourceHash || h.promptHash !== report.promptHash || JSON.stringify(h.scores) !== JSON.stringify(snapshotOf(report).scores));
    if (prev) compared = Object.fromEntries(['VQS', 'PQS', 'CUS'].map((k) => [k, compareReports({ rubricVersion: prev.rubricVersion, targetProfile: { hash: prev.profileHash }, scores: prev.scores }, report, k)]));
  }
  return { report, cached, history, compared, timingMs: Math.round((globalThis.performance.now() - started) * 10) / 10 };
}

function listRuns() {
  const base = join(ROOT, 'reports');
  if (!existsSync(base)) return [];
  return readdirSync(base).filter((n) => RUN_RE.test(n) && statSync(join(base, n)).isDirectory()).sort().reverse().slice(0, 25).map((name) => {
    let decision = null;
    try { decision = JSON.parse(readFileSync(join(base, name, 'report.json'), 'utf8')).decision ?? null; } catch { /* a run with no report.json */ }
    return { name, decision };
  });
}

/** Save under local/lessons, keeping the previous version, as Studio does. */
function saveLesson(id, text) {
  const dir = join(ROOT, SOURCE_DIRS.local);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${id}.json`);
  if (existsSync(path) && readFileSync(path, 'utf8') !== text) {
    const history = join(dir, '.history', id);
    mkdirSync(history, { recursive: true });
    writeFileSync(join(history, `${new Date().toISOString().replace(/:/g, '')}.json`), readFileSync(path));
  }
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, text);
  renameSync(temporary, path);
}

/** Reference image -> lesson source (A07). Local only; nothing is sent anywhere. */
async function imageConvert(body) {
  if (typeof body.data !== 'string') throw new Error('Choose a PNG or JPEG image.');
  const out = await convertImage(Buffer.from(body.data, 'base64'), {
    mode: String(body.mode ?? 'hybrid'), alt: body.alt, texts: body.texts,
    threshold: body.threshold ?? null, source: body.source || null, licence: body.licence || null,
    processing: typeof body.processing === 'string' ? Buffer.from(body.processing, 'base64') : null,
  });
  let lesson = out.lesson;
  if (body.into) {
    const ref = parseRef(String(body.into));
    const path = ref && inside(ref.rel);
    if (!path) throw new Error('The lesson to import into was not found.');
    lesson = importIntoLesson(JSON.parse(readFileSync(path, 'utf8')), lesson);
  }
  const text = JSON.stringify(lesson, null, 2);
  const compiled = compileLesson(text);
  if (!compiled.bytes) throw new Error(`The converted lesson did not compile: ${compiled.diagnostics.find((d) => d.severity === 'error')?.message}`);
  const dir = join(ROOT, 'local/console/image-assets');
  mkdirSync(dir, { recursive: true });
  for (const [hash, bytes] of out.files) writeFileSync(join(dir, hash), bytes);
  const reply = { result: out.result, ves: Buffer.from(compiled.bytes).toString('base64') };
  if (!body.save) return reply;
  const id = lesson.metadata.lessonId;
  if (!SLUG_RE.test(id)) throw new Error('Invalid lesson id.');
  saveLesson(id, text);
  return { ...reply, ref: `local/${id}` };
}

/** A picture for a Create video, already redrawn by the browser. Stored by content hash; local only. */
function imageUpload(body) {
  const bytes = Buffer.from(String(body.data ?? ''), 'base64');
  const png = bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!png && !jpeg) throw new Error('Choose a PNG or JPEG picture.');
  if (bytes.length > 6_000_000) throw new Error('The picture is larger than 6 MB.');
  const sha = createHash('sha256').update(bytes).digest('hex');
  const dir = join(ROOT, 'local/console/image-assets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, sha), bytes);
  return { sha, size: bytes.length, mime: png ? 'image/png' : 'image/jpeg' };
}

// --- jobs: one command at a time, each an existing CLI with a fixed argument list ------------------

const jobs = new Map();
let running = null;

/**
 * Sequence-wise film (tools/film/film-run.mjs). The browser has already compiled one lesson per story part; this builds ONE fixed job from them:
 * for every part the SAME argument list a single export would use (so look, size and renderer are identical across parts), written to a spec the
 * runner reads. State lives in local/film/<id>/state.json so a stopped run resumes and one part can be made again alone.
 */
function filmSpec(body) {
  const id = String(body.filmId ?? '');
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(id)) return { error: 'Unknown film id.' };
  const parts = Array.isArray(body.parts) ? body.parts : [];
  if (!parts.length || parts.length > 200) return { error: 'A film needs 1 to 200 parts.' };
  const sequences = [];
  for (const [i, p] of parts.entries()) {
    const sid = /^[a-z0-9][a-z0-9_-]{0,40}$/i.test(String(p?.id ?? '')) ? String(p.id) : null, seconds = Number(p?.seconds);
    if (!sid || !(seconds > 0 && seconds <= 3600)) return { error: `Part ${i + 1} is not valid.` };
    const made = argvFor('export-video', { ...body, action: 'export-video', ref: p.ref, scenes: '', parts: undefined, purpose: 'preview' });
    if (made.error) return { error: `Part ${i + 1}: ${made.error}` };
    const o = made.args.indexOf('--out'), st = made.args.indexOf('--subtitles'), args = made.args.filter((_, k) => ![o, o + 1, st, st + 1].includes(k));
    const ves = args[1], manifestPath = ves.slice(0, -4) + '.manifest.json';
    let assets = {}; try { for (const x of JSON.parse(readFileSync(manifestPath, 'utf8')).assets ?? []) if (x?.id && x?.sha256) assets[String(x.id)] = String(x.sha256); } catch { /* no manifest: nothing to compare */ }
    const carry = p.carry && typeof p.carry === 'object' ? { enter: sanitizeCarry(p.carry.enter), exit: sanitizeCarry(p.carry.exit) } : undefined;
    sequences.push({ id: sid, label: String(p.label ?? sid).slice(0, 80), seconds, inputSha256: sha256File(ves), args, assets, look: String(body.look ?? ''), ...(carry ? { carry } : {}) });
  }
  const res = ['1080p', '720p'].includes(body.resolution) ? body.resolution : '720p', file = `film-${id}-${res}.mp4`.slice(0, 120);
  const redo = (Array.isArray(body.redo) ? body.redo : []).map(String).filter((x) => sequences.some((q) => q.id === x));
  const spec = { schema: 'vession.film-spec', version: 1, filmId: id, title: String(body.title ?? id).slice(0, 120), out: `local/video/${file}`, backend: body.backend === 'blender' ? 'blender' : 'native', sequences, redo };
  mkdirSync(join(ROOT, 'local/film', id), { recursive: true });
  writeFileSync(join(ROOT, 'local/film', id, 'spec.json'), JSON.stringify(spec));
  return { args: [join(ROOT, 'tools/film/film-run.mjs'), `local/film/${id}/spec.json`], label: `Make film ${spec.title}`, file };
}
const sanitizeCarry = (c) => Object.fromEntries(Object.entries(c && typeof c === 'object' ? c : {}).slice(0, 40).map(([k, v]) => [String(k).slice(0, 40), String(v).slice(0, 80)]));

function argvFor(action, body) {
  if (action === 'doctor') return { args: [CARETAKER_CLI, 'doctor'], label: 'Check setup' };
  if (action === 'create') {
    const id = String(body.lessonId ?? '');
    if (!SLUG_RE.test(id)) return { error: 'Unknown lesson id.' };
    const chapter = `local/chapters/${id}`;
    const base = [CARETAKER_CLI, 'create', '--chapter', chapter, '--lesson', id];
    if (body.mode === 'provider') {
      if (body.confirmSend !== true) return { error: 'Tick the box to confirm the brief may be sent to your AI tool.' };
      return { args: [...base, '--provider'], label: 'Create with my AI' };
    }
    if (body.mode === 'reply') {
      if (!existsSync(join(ROOT, chapter, 'reply.json'))) return { error: 'Paste the AI reply first.' };
      return { args: [...base, '--response', `${chapter}/reply.json`], label: 'Check pasted AI reply' };
    }
    return { args: base, label: 'Make hand-off prompt' };
  }
  if (action === 'improve') {
    // Proposal only: `caretaker improve` writes under reports/<runId>/ and never edits a lesson.
    const id = String(body.feedbackId ?? '');
    if (!/^feedback-\d{3,6}$/.test(id)) return { error: 'Choose a saved feedback item first.' };
    if (!listFeedback(ROOT).some((r) => r.id === id)) return { error: 'Unknown feedback item.' };
    if (body.mode === 'provider') {
      if (body.confirmSend !== true) return { error: 'Tick the box to confirm the feedback may be sent to your AI tool.' };
      return { args: [CARETAKER_CLI, 'improve', '--feedback', id, '--provider'], label: 'Improve lesson with my AI (proposal only)' };
    }
    return { args: [CARETAKER_CLI, 'improve', '--feedback', id], label: 'Improve lesson (proposal only, no AI)' };
  }
  if (action === 'export-film') return filmSpec(body);
  if (action === 'export-video' && body.studio) { // a Teacher Studio lesson: its newest finished file, with the sound and pictures beside it; a private preview, nothing is sent
    let from; try { from = studio.videoSource(String(body.studio.job ?? ''), String(body.studio.lesson ?? '')); } catch (error) { return { error: error.message }; }
    const size = body.resolution === '1080p' ? '1080p' : '720p', name = String(body.studio.lesson).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60), file = `${name}-${size}-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}.mp4`;
    return { args: [join(ROOT, 'tools/video/export.mjs'), from.path, '--resolution', size, '--aspect', from.aspect, '--fps', '30', '--quality', 'standard', '--subtitles', 'srt', '--stdin-cancel', '--out', `local/video/${file}`], label: `Export MP4 of ${name}`, file };
  }
  const ref = parseRef(body.ref);
  if (!ref || !existsSync(join(ROOT, ref.rel))) return { error: 'Choose a lesson first.' };
  const ap = audioPaths(ref);
  const audioDir = ap.work;
  if (['audio-estimate', 'audio-generate', 'audio-import', 'audio-export'].includes(action)) {
    const voice = String(body.voice ?? '');
    const planPath = inside(`${audioDir}/plan.json`);
    if (!planPath) return { error: 'Edit and save the narration script first.' };
    const plan = JSON.parse(readFileSync(planPath, 'utf8'));
    try { const bytes = readFileSync(join(ROOT, ref.rel)); validatePlan(plan, bytes, JSON.parse(bytes.toString('utf8'))); }
    catch (error) { return { error: error.message }; }
    if (!plan.scenes.some(scene => scene.cues.length)) return { error: 'Add at least one narration cue and save your script first.' };
    if (action === 'audio-export') {
      const statePath = inside(`${audioDir}/out/state.json`);
      if (!statePath) return { error: 'Generate narration or process recordings first.' };
      const state = JSON.parse(readFileSync(statePath, 'utf8'));
      if (state.sourceSha256 !== plan.sourceSha256 || state.planSha256 !== createHash('sha256').update(readFileSync(planPath)).digest('hex')) return { error: 'The script changed. Generate narration or process recordings again before exporting.' };
      return { args: [VESSION_CLI, 'audio', 'export', `${audioDir}/out/candidate.json`, '--out', ap.exportOut, '--folder', ap.exportFolder], label: 'Export audio bundle' };
    }
    const base = [VESSION_CLI, 'audio', action === 'audio-estimate' ? 'estimate' : action === 'audio-import' ? 'import' : 'generate', ref.rel, '--plan', `${audioDir}/plan.json`];
    if (action === 'audio-import') return { args: [...base, '--files', `${audioDir}/imports.json`, '--out', `${audioDir}/out`], label: 'Import recordings' };
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(voice)) return { error: 'Select a teacher voice.' };
    if (action === 'audio-estimate') return { args: [...base, '--voice', voice], label: 'Estimate narration cost' };
    if (body.force !== true) {
      // Paid audio is never regenerated by accident: the same script and lesson already have audio.
      const statePath = inside(`${audioDir}/out/state.json`);
      let same = false;
      try { const st = statePath && JSON.parse(readFileSync(statePath, 'utf8')); same = !!st && st.sourceSha256 === plan.sourceSha256 && st.planSha256 === createHash('sha256').update(readFileSync(planPath)).digest('hex'); } catch { /* unreadable state */ }
      if (same || sampleAudioReady(ref)) return { error: 'This script already has audio, so nothing was spent. Tick "Regenerate" only if you want to pay again.' };
    }
    const budget = Number(body.budget);
    if (body.confirmPaid !== true || !Number.isFinite(budget) || budget <= 0 || budget > 2000) return { error: 'Confirm paid generation and set a budget between INR 0 and 2000.' };
    return { args: [...base, '--voice', voice, '--allow-paid', '--budget-inr', String(budget), '--out', `${audioDir}/out`], label: 'Generate narration' };
  }
  if (action === 'export-video') {
    // Local MP4 from the exported audio bundle if it is current, else from the compiled lesson. Nothing is uploaded.
    const oneOf = (value, list) => (list.includes(value) ? value : list[0]);
    const resolution = oneOf(body.resolution, ['1080p', '720p', '1440p', '4k']);
    const extra = ['--aspect', oneOf(body.aspect, ['16:9', '9:16', '1:1']), '--fps', oneOf(String(body.fps), ['30', '24', '60']),
      ...(body.preset === 'preview' ? ['--preset', 'preview'] : ['--quality', 'high']), '--subtitles', 'srt', '--stdin-cancel', ...(body.cinematic === true ? ['--cinematic'] : [])];
    const scenes = String(body.scenes ?? '').trim();
    if (scenes) {
      if (!/^\d{1,3}(-\d{1,3})?$/.test(scenes)) return { error: 'Scenes must look like 2 or 2-4.' };
      extra.push('--scenes', scenes);
    }
    const bundle = sampleAudioReady(ref) || existsSync(join(ROOT, audioDir, 'bundle-binding.json')) ? inside(`${ap.bundle}/lesson.ves`) : null;
    let current = !!bundle && sampleAudioReady(ref);
    if (bundle && !current) {
      try { current = JSON.parse(readFileSync(join(ROOT, audioDir, 'bundle-binding.json'), 'utf8')).source === sha256File(join(ROOT, ref.rel)); } catch { /* stale or unreadable: use the compiled lesson */ }
    }
    if (body.backend === 'blender') { // Pack 03: opt-in professional render, never a silent fallback; silent output, no native overlays (stated in the job output)
      if (!['720p', '1080p'].includes(resolution)) return { error: 'Professional export supports 720p or 1080p only.' };
      const ves = compiledOutput(ref, 'ves');
      if (!ves) return { error: 'Compile this version of the lesson first.' };
      const stampB = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15), fileB = `${ref.id}-pro-${resolution}-${stampB}.mp4`;
      return { args: [join(ROOT, 'tools/assets/blender-export.mjs'), ves, '--out', `local/video/${fileB}`, '--resolution', resolution === '1080p' ? '1080p' : '720p', '--aspect', oneOf(body.aspect, ['16:9', '9:16', '1:1']), '--fps', '30', '--look', oneOf(body.look, ['studio', 'indoor']), '--stdin-cancel'], label: `Professional (Blender) export of ${ref.id}`, file: fileB };
    }
    const path = current ? bundle : compiledOutput(ref, 'ves');
    if (!path) return { error: 'Compile this version of the lesson first.' };
    if (body.purpose === 'distribution') {
      const by = String(body.by ?? '').trim();
      const records = String(body.records ?? '').replace(/\s/g, '');
      if (!/^[a-z0-9._-]{1,40}$/i.test(by)) return { error: 'Enter your name (letters, digits, dot, dash) to export for distribution.' };
      if (records && !/^[a-z0-9._-]+@\d+(,[a-z0-9._-]+@\d+){0,63}$/i.test(records)) return { error: 'Records must look like id@1,other@2.' };
      if (!records && body.noIntelligence !== true) return { error: 'List the knowledge records used, or tick that none were used.' };
      extra.push('--purpose', 'distribution', '--by', by, ...(records ? ['--records', records] : ['--no-intelligence']));
    }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    const file = `${ref.id}-${resolution}-${stamp}.mp4`;
    // Create videos keep their pictures in the console's hash store, not beside the compiled file.
    if (ref.id.startsWith('video-')) {
      const store = join(ROOT, 'local/console/image-assets');
      mkdirSync(store, { recursive: true });
      for (const name of readdirSync(join(ROOT, 'apps/site/art'))) if (!existsSync(join(store, name))) copyFileSync(join(ROOT, 'apps/site/art', name), join(store, name));
      extra.push('--assets', store);
    } else if (ref.id.startsWith('cj-')) {
      // Create journey 3D object productions: their only assets are approved pins that /api/external-pin resolved into this folder.
      extra.push('--assets', join(ROOT, 'local/3d-ecosystem/assets'));
    }
    return { args: [join(ROOT, 'tools/video/export.mjs'), path, '--resolution', resolution, ...extra, '--out', `local/video/${file}`], label: `Export MP4 of ${ref.id}`, file };
  }
  if (action === 'inspect-frame') { // Pack 03: render ONE frame of this revision with the professional backend, so a person can judge before a full export
    const ves = compiledOutput(ref, 'ves'), sec = Number(body.seconds);
    if (!ves) return { error: 'Compile this version of the lesson first.' };
    if (!(sec >= 0 && sec <= 3600)) return { error: 'Choose a time inside the video.' };
    const fileF = `${ref.id}-frame-${Math.round(sec * 10)}-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}.png`;
    return { args: [join(ROOT, 'tools/assets/blender-export.mjs'), ves, '--out', `local/video/${fileF}`, '--resolution', '720p', '--aspect', ['16:9', '9:16', '1:1'].includes(body.aspect) ? body.aspect : '16:9', '--fps', '30', '--look', body.look === 'indoor' ? 'indoor' : 'studio', '--still', String(sec), '--stdin-cancel'], label: `Professional frame of ${ref.id} at ${sec}s`, file: fileF };
  }
  if (action === 'validate') return { args: [VESSION_CLI, 'validate', ref.rel], label: `Validate ${ref.id}` };
  if (action === 'audio-plan') {
    mkdirSync(join(ROOT, 'local/console'), { recursive: true });
    const source = JSON.parse(readFileSync(join(ROOT, ref.rel), 'utf8'));
    const locale = narrationLocale(source.metadata?.locale);
    if (!locale) return { error: 'The lesson needs a metadata locale before planning narration.' };
    return { args: [VESSION_CLI, 'audio', 'plan', ref.rel, '--locale', locale, '--out', `local/console/${ref.id}.audio-plan.json`], label: `Prepare narration plan for ${ref.id}` };
  }
  if (action === 'inspect') {
    const path = compiledOutput(ref, 'ves');
    return path ? { args: [VESSION_CLI, 'inspect', path], label: `Inspect ${ref.id}` }
      : { error: 'Compile this version of the lesson first.' };
  }
  if (action === 'compile') {
    const stem = compiledStem(ref);
    if (!stem) return { error: 'Choose a lesson first.' };
    mkdirSync(join(ROOT, dirname(stem)), { recursive: true });
    return { args: [VESSION_CLI, 'compile', ref.rel, '--out', `${stem}.ves`, '--manifest', `${stem}.manifest.json`], label: `Compile ${ref.id}` };
  }
  if (action === 'analyze') return { args: [CARETAKER_CLI, 'analyze', '--lesson', ref.id, '--source', ref.rel], label: `Analyze ${ref.id}` };
  if (action === 'review') return { args: [CARETAKER_CLI, 'review', '--lesson', ref.id, '--source', ref.rel], label: `Review ${ref.id}` };
  return { error: 'Unknown action.' };
}

function startJob(action, body) {
  if (running) return { error: 'Another command is still running. Wait for it to finish.', status: 409 };
  const made = argvFor(action, body);
  if (made.error) return { error: made.error, status: 400 };
  const job = { id: randomUUID(), action, label: made.label, status: 'running', exitCode: null, output: '', runId: null, lessonId: body.lessonId ?? null, file: null };
  jobs.set(job.id, job);
  while (jobs.size > 20) jobs.delete(jobs.keys().next().value);
  running = job;
  const finish = (code, note) => {
    if (job.status !== 'running') return;
    if (note) job.output += `\n${note}\n`;
    job.status = 'done';
    job.exitCode = code;
    job.runId = reportRunId(job.output);
    clearTimeout(timer);
    running = null;
  };
  // process.execPath + a fixed script path + a validated id: no shell, so nothing is interpreted.
  const child = spawn(process.execPath, made.args, { cwd: ROOT, windowsHide: true, env: process.env });
  const add = (chunk) => { if (job.output.length < MAX_OUTPUT) job.output += chunk.toString('utf8'); };
  if (action === 'export-video' || action === 'inspect-frame' || action === 'export-film') job.cancel = () => child.stdin.write('cancel\n');
  child.stdin.on('error', () => { /* the command already ended */ });
  child.stdout.on('data', add);
  child.stderr.on('data', add);
  const limit = action === 'export-film' ? 24 * 60 * 60 * 1000 : action === 'export-video' ? 4 * 60 * 60 * 1000 : JOB_TIMEOUT_MS; // a film's state is on disk: a timeout only pauses it // one browser capture per frame is slow
  const timer = setTimeout(() => { child.kill(); finish(124, `Stopped: the command ran for more than ${limit / 60_000} minutes.`); }, limit);
  child.on('error', (error) => finish(2, `Could not start: ${error.message}`));
  child.on('close', (code) => {
    try { if (code === 0 && action === 'audio-export') {
      const ref = parseRef(body.ref);
      const ap = audioPaths(ref);
      const dir = join(ROOT, ap.work);
      if (ap.sampleBinding) writeFileSync(join(ROOT, ap.sampleBinding), `${JSON.stringify({ source: sha256File(join(ROOT, ref.rel)) }, null, 2)}\n`);
      writeFileSync(join(dir, 'bundle-binding.json'), JSON.stringify({ source: createHash('sha256').update(readFileSync(join(ROOT, ref.rel))).digest('hex'), plan: createHash('sha256').update(readFileSync(join(dir, 'plan.json'))).digest('hex'), state: createHash('sha256').update(readFileSync(join(dir, 'out/state.json'))).digest('hex') }));
    } } catch { finish(1, 'Export binding could not be saved. Export the bundle again before playback.'); return; }
    // A finished export is offered for download only when its file really is there.
    if (code === 0 && made.file) { const out = inside(`local/video/${made.file}`); if (out && statSync(out).size > 0) job.file = made.file; }
    finish(code ?? 1);
  });
  return { job };
}

const publicJob = ({ id, action, label, status, exitCode, output, runId, lessonId, file }) => ({ id, action, label, status, exitCode, output, runId, lessonId, file });

// --- Guided creation flow (authoring only; nothing is sent anywhere) ---------------------------------
function guidedFlow(body) {
  const read = (rel) => { try { return JSON.parse(readFileSync(join(ROOT, rel), 'utf8')); } catch { return null; } };
  const registry = supported(read('knowledge/capabilities.json'), read('knowledge/interaction-capabilities.json'));
  const build = (brief) => buildAuthoringPrompt(ROOT, brief);
  if (body.action === 'plan-prompt') return planPrompt(body.brief, registry);
  if (body.action === 'plan-check') return checkPlan(body.brief, body.plan, registry, body.passive === true);
  if (body.action === 'accept') return acceptPlan(body.brief, body.plan, registry, body.passive === true);
  if (body.action === 'generation-prompt') return generationPrompt(body, registry, build);
  if (body.action !== 'source') return { error: 'Unknown step.' };
  const ok = acceptedBrief(body, registry);
  if (ok.error) return ok;
  const refused = (errors) => ({ ok: false, errors, repair: repairPrompt(generationPrompt(body, registry, build).text, body.source ?? '', errors) });
  const lesson = readLessonText(body.source, convertProposal);
  if (lesson.error) return refused([lesson.error]);
  const errors = intentErrors(ok.brief, JSON.parse(lesson.text));
  // C01: instructional content keeps one text purpose at a time and no bottom notes; the repair prompt names each beat.
  if (ok.brief.purpose === 'instructional') errors.push(...presentationIssues(JSON.parse(lesson.text)).map((i) => i.message));
  try {
    const r = compileLesson(lesson.text);
    errors.push(...r.diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.path ?? ''} ${d.message}`.trim()));
    if (!r.bytes && errors.length === 0) errors.push('The lesson did not compile.');
  } catch (error) { errors.push(String(error?.message ?? error).slice(0, 300)); }
  if (errors.length) return refused(errors.slice(0, 40));
  saveLesson(lesson.id, lesson.text);
  // Local authoring metadata only: which accepted plan this source was imported against.
  const dir = join(ROOT, 'local/console/plans');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${lesson.id}.json`), `${JSON.stringify({ planDigest: body.digest, brief: ok.brief, plan: ok.plan }, null, 2)}\n`);
  return { ok: true, ref: `local/${lesson.id}` };
}

// --- HTTP -------------------------------------------------------------------------------------------

/** Release facts for the About page, read from existing files only; anything missing is omitted. */
function aboutMeta() {
  const version = (name) => { try { return JSON.parse(readFileSync(join(ROOT, 'packages', name, 'package.json'), 'utf8')).version ?? null; } catch { return null; } };
  let wire = null; let capability = null;
  try {
    const p = JSON.parse(readFileSync(join(ROOT, 'knowledge/interaction-capabilities.json'), 'utf8')).protocol;
    if (Number.isInteger(p?.major) && Number.isInteger(p?.minor)) wire = `${p.major}.${p.minor}`;
    capability = typeof p?.capability === 'string' ? p.capability : null;
  } catch { /* registry unreadable */ }
  const lessons = listLessons();
  let capabilities = null; let capabilityNames = [];
  try {
    const c = JSON.parse(readFileSync(join(ROOT, 'knowledge/capabilities.json'), 'utf8')).capabilities;
    if (Array.isArray(c)) { capabilityNames = c; capabilities = c.length; }
  } catch { /* registry unreadable */ }
  // Interaction modes carry their own IMPLEMENTED / DEFERRED / UNSUPPORTED status and a separate `tested` flag.
  const modes = { implemented: 0, deferred: 0, unsupported: 0, tested: 0, total: 0 };
  let notAvailable = null;
  try {
    const reg = JSON.parse(readFileSync(join(ROOT, 'knowledge/interaction-capabilities.json'), 'utf8'));
    for (const m of Array.isArray(reg.modes) ? reg.modes : []) {
      modes.total++;
      if (m.status === 'IMPLEMENTED') modes.implemented++;
      else if (m.status === 'DEFERRED') modes.deferred++;
      else if (m.status === 'UNSUPPORTED') modes.unsupported++;
      if (m.tested === true) modes.tested++;
    }
    if (Array.isArray(reg.notAvailable)) notAvailable = reg.notAvailable.length;
  } catch { /* registry unreadable */ }
  // The optional GPU adapter is only offered when it is actually built here (ADR 0065); the browser decides WebGL.
  const gpuBuilt = existsSync(join(ROOT, 'packages/gpu3d/dist/index.js'));
  let three = null;
  try { three = JSON.parse(readFileSync(join(ROOT, 'packages/gpu3d/package.json'), 'utf8')).dependencies?.three ?? null; } catch { /* not installed */ }
  return {
    runtime: version('runtime'), player: version('player'), wire, capability, capabilities, capabilityNames,
    lessons: lessons.length, demo: lessons.some((l) => l.ref === DEMO_LESSON) || lessons.some((l) => l.dir === 'samples'),
    node: process.version, modes, notAvailable, gpuBuilt, three,
    spatial3d: capabilityNames.includes('spatial3d'),
  };
}

function allowedStatic(pathname) {
  if (SITE_FILE.test(pathname)) return pathname.slice(1);
  if (/^\/apps\/site\/samples\/mode-(?:2d|3d)\.jpg$/.test(pathname)) return pathname.slice(1); // real frames shown on the Stage 2 kind cards
  if (/^\/apps\/site\/samples\/teacher-(?:concept|problem|demonstration|story|practice|revision|chapter)\.png$/.test(pathname)) return pathname.slice(1); // real captured frames on the Teacher brief page
  if (pathname === '/node_modules/katex/dist/katex.mjs') return pathname.slice(1);
  // Loaded only by lessons that declare physics (ADR 0120) or compressed models (ADR 0113).
  if (['/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs', '/node_modules/meshoptimizer/meshopt_decoder.module.js'].includes(pathname)) return pathname.slice(1);
  if (/^\/node_modules\/three\/(?:build\/three\.(?:module|core)|examples\/jsm\/(?:environments\/RoomEnvironment|loaders\/(?:GLTFLoader|HDRLoader)|utils\/(?:BufferGeometryUtils|SkeletonUtils)|math\/SimplexNoise|postprocessing\/(?:EffectComposer|RenderPass|ShaderPass|MaskPass|Pass|GTAOPass|OutputPass)|shaders\/(?:CopyShader|GTAOShader|OutputShader|PoissonDenoiseShader)))\.js$/.test(pathname)) return pathname.slice(1); // optional GPU adapter (ADR 0065)
  if (['/apps/console/console.js', '/apps/console/quality-ui.js', '/apps/console/brief-plan.js', '/apps/console/areas.js', '/apps/console/flow.js', '/apps/console/curriculum.js', '/apps/console/console.css', '/apps/console/about.js', '/apps/console/about.css', '/apps/console/dev/areas.js', '/apps/console/dev/brief-plan.js', '/apps/console/dev/console.css', '/apps/console/dev/console.js', '/apps/console/dev/quality-ui.js'].includes(pathname)) return pathname.slice(1);
  if (/^\/apps\/console\/assets\/(?:0[1-8]-[a-z]+|09-engine-pipeline|10-performance-snapshot|11-roadmap)\.svg$/.test(pathname)) return pathname.slice(1);
  if (/^\/apps\/console\/prompt-kit\/(index\.json|0[1-3]-[A-Z-]+\.md|subjects\/[0-5][0-9]-[a-z-]+\.md)$/.test(pathname)) return pathname.slice(1);
  if (pathname === '/docs/external-authoring/authoring-reference.md') return pathname.slice(1);
  if (/^\/docs\/(about-engine|performance|roadmap)\.md$/.test(pathname)) return pathname.slice(1);
  if (/^\/docs\/assets\/vession\/(engine-pipeline|performance-snapshot|roadmap)\.svg$/.test(pathname)) return pathname.slice(1);
  if (/^\/apps\/console\/assets\/shots\/[a-z-]+\.(png|jpg)$/.test(pathname)) return pathname.slice(1);
  const match = /^\/packages\/(protocol|codec|runtime|player|gpu3d)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.exec(pathname);
  return match ? pathname.slice(1) : null;
}

/** Demonstrations listed on the home page. Only those whose bundle exists on this computer are returned. [group, bundle, video, title] */
const SHOWCASE = [
  ['Pro 0.1', 'pro-workshop', 'pro-workshop', 'Integrated workshop (4 minutes)'],
  ['Pro 0.1', 'two-rooms', 'two-rooms', 'Two rooms: carry a box through a door'],
  ['Pro 0.1', 'two-rooms-low', null, 'Two rooms, low quality'],
  ['Pro 0.1', 'pro-a-live', 'pro-a-live', 'Live valve, car and crank'],
  ['Pro 0.1', 'pa03-actions', 'pa03-actions', 'Character actions'],
  ['Pro 0.1', 'pa03-locomotion', 'pa03-locomotion', 'Character locomotion'],
  ['Pro 0.1', 'pa03-handover', 'pa03-handover', 'Person to robot handover'],
  ['Pro 0.1', 'pro-c-materials', 'pro-c-materials', 'Cloth and effects'],
  ['Pro 0.1', 'pro01-dev-valve', 'pro01-dev-valve', 'Corrected valve lesson (synthetic review)'],
  ['Advanced', 'i15-1-theorem-2d', 'd1-math-2d', 'Animated 2D mathematics: chords of a circle'],
  ['Advanced', 'ad03-ad04', 'd2-machinery-vehicle', 'Machinery and vehicle physics'],
  ['Advanced', 'ad07-cube', 'd3-cube-solve', 'A person solves a prepared cube scramble'],
  ['Advanced', 'ad07-handling', 'd4-handling', 'Human and robot object manipulation'],
  ['Advanced', 'cloth-and-effects', 'd5-cloth-effects', 'Cloth, water, smoke and fire'],
  ['Advanced', 'x-workshop', 'd6-workshop', 'Combined workshop'],
  ['Advanced', 'ad16-grounded', 'd7-grounded', 'Grounded prompt-to-playback'],
];
const showcaseVideo = (name) => inside(`local/advanced-showcase/${name}`) ?? (name.endsWith('.mp4') ? inside(`local/video/pro01/${name}`) : null);
const listShowcase = () => SHOWCASE.filter(([, bundle]) => inside(`local/audio/export/${bundle}/lesson.ves`))
  .map(([group, bundle, video, title]) => ({ group, bundle, title, seconds: showcaseSeconds(bundle), video: video && showcaseVideo(`${video}.mp4`) ? `/showcase/${video}.mp4` : null }));
/** Lesson length in seconds for a showcase card, read once per file version from the compiled header; null if it cannot be decoded. */
const secondsCache = new Map();
function showcaseSeconds(bundle) {
  const file = inside(`local/audio/export/${bundle}/lesson.ves`);
  try {
    const key = `${file}:${statSync(file).mtimeMs}`;
    if (!secondsCache.has(key)) secondsCache.set(key, decodeLessonStrict(readFileSync(file)).metadata.durationTicks / 10);
    return secondsCache.get(key);
  } catch { return null; }
}

/** The Creator review page and its videos, built by tools/creator/review.mjs (git-ignored). */
const reviewFile = (name) => inside(`local/creator/review/${name}`);
/** The locally generated review page and its videos (git-ignored). Fixed folder, bare file names only, byte ranges so a video can seek. */
function serveShowcase(req, res, pathname, base = '/showcase', find = showcaseVideo, builder = 'lessons/catalog/build-advanced-showcase.mjs') {
  if (pathname === base) { res.writeHead(302, { Location: `${base}/` }); return res.end(); }
  const name = pathname.slice(base.length + 1) || 'index.html';
  const actual = /^[a-z0-9-]{1,64}\.(?:html|mp4|png|jpg|js|json)$/.test(name) ? find(name) : null;
  if (!actual || !statSync(actual).isFile()) return fail(res, 404, `Not built yet: run node ${builder}`);
  const size = statSync(actual).size;
  const type = name.endsWith('.mp4') ? 'video/mp4' : MIME[extname(actual)];
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d{1,12})-(\d{0,12})$/.exec(String(req.headers.range ?? ''));
  const start = range ? Number(range[1]) : 0, end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
  return createReadStream(actual, { start, end }).pipe(res);
}

const server = createServer(async (req, res) => {
  if (!new Set([`127.0.0.1:${port}`, `localhost:${port}`]).has(String(req.headers.host ?? ''))) return fail(res, 403, 'forbidden host');
  let url;
  try { url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`); } catch { return fail(res, 400, 'bad request'); }
  const pathname = url.pathname;
  const q = (name) => url.searchParams.get(name) ?? '';

  try {
    if (req.method === 'GET' && pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (req.method === 'GET' && ['/console', '/console/', '/apps/console/index.html'].includes(pathname)) {
      res.writeHead(302, { Location: '/' }); return res.end();
    }
    if (req.method === 'GET' && pathname === '/' && (url.searchParams.has('demo') || url.searchParams.has('bundle'))) {
      res.writeHead(302, { Location: `/dev${url.search}` }); return res.end();
    }
    if (await handleDirected(req, res, url, { token: TOKEN, authorised, fail, readBody })) return;
    if (req.method === 'GET' && (pathname === '/' || SITE_ROUTE.test(pathname))) {
      return send(res, 200, siteHtml.replace('__API_TOKEN__', TOKEN), MIME['.html']);
    }
    if (req.method === 'GET' && pathname === '/dev') { // full-tools layout; a view switch, not access control
      return send(res, 200, devHtml.replace('__CONSOLE_TOKEN__', TOKEN), MIME['.html']);
    }
    if (req.method === 'GET' && (pathname === '/showcase' || pathname.startsWith('/showcase/'))) return serveShowcase(req, res, pathname);
    if (req.method === 'GET' && (pathname === '/review' || pathname.startsWith('/review/'))) return serveShowcase(req, res, pathname, '/review', reviewFile, 'tools/creator/review.mjs');
    if (await handleIntel(req, res, url, { root: ROOT, token: TOKEN, tokenHeader: 'x-console-token', send, fail, readBody, authorised })) return;
    if (req.method === 'GET' && pathname === '/curriculum') {
      return send(res, 200, readFileSync(join(ROOT, 'apps/console/curriculum.html'), 'utf8').replace('__CONSOLE_TOKEN__', TOKEN), MIME['.html']);
    }
    if (req.method === 'GET' && pathname === '/about') {
      return send(res, 200, aboutHtml.replace('__CONSOLE_TOKEN__', TOKEN), MIME['.html']);
    }
    if (req.method === 'GET' && !pathname.startsWith('/api/')) {
      const relativePath = allowedStatic(pathname);
      const actual = relativePath ? inside(relativePath) : null;
      if (!actual || !statSync(actual).isFile()) return fail(res, 404, 'not found');
      res.writeHead(200, { 'Content-Type': MIME[extname(actual)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP });
      return createReadStream(actual).pipe(res);
    }
    if (!pathname.startsWith('/api/')) return fail(res, 405, 'method not allowed');
    if (!authorised(req)) return fail(res, 403, 'missing or wrong console token');

    if (req.method === 'GET') {
      if (pathname === '/api/lessons') return send(res, 200, { lessons: listLessons() });
      if (pathname === '/api/showcase') return send(res, 200, { items: listShowcase() });
      if (pathname === '/api/spatial-example') {
        const file = inside('docs/external-authoring/vsi1-reference.md');
        const example = file && spatialExample(readFileSync(file, 'utf8'));
        return example ? send(res, 200, { text: example }) : fail(res, 503, 'The spatial example is unavailable.');
      }
      if (pathname === '/api/external-assets') { // Pack 01: authoring-only choices; loaded lazily so the Console boots without the asset repo
        try { const { listExternalAssets } = await import('../../tools/assets/external-library.mjs'); return send(res, 200, { assets: await listExternalAssets() }); } catch (e) { return send(res, 200, { assets: [], unavailable: String(e.message).split(ROOT).join('.').slice(0, 200) }); }
      }
      if (pathname === '/api/blender-status') { // Pack 03: is the optional professional (Blender) renderer configured? Read-only; no process is started.
        try { const { findBlender } = await import('../../tools/assets/blender-render.mjs'); const p = findBlender(); return send(res, 200, { available: !!p, version: p ? (/Blender (\d+\.\d+)/.exec(p)?.[1] ?? 'installed') : null }); } catch { return send(res, 200, { available: false, version: null }); }
      }
      if (pathname === '/api/flow-config') return send(res, 200, flowConfig());
      if (pathname === '/api/curriculum') return send(res, 200, curriculumOverview(ROOT));
      if (pathname === '/api/curriculum/file') {
        const f = curriculumFile(ROOT, String(q('manifestId') ?? ''), String(q('itemId') ?? ''), String(q('name') ?? ''));
        return f ? send(res, 200, f.bytes, f.type) : fail(res, 404, 'not saved yet');
      }
      if (pathname.startsWith('/api/studio/')) {
        try {
          const name = pathname.slice(12), read = Object.hasOwn(STUDIO_GET, name) ? STUDIO_GET[name] : null;
          if (read) return send(res, 200, read(q));
          if (name === 'prompts') return send(res, 200, studio.prompts(q('id')), 'application/zip');
          if (name === 'file') { const f = q('import') ? studio.importedFile(q('import'), q('name'), q('revision') || null) : studio.file(q('job'), q('lesson'), q('name'), q('revision') || null); return f ? send(res, 200, f, q('name') === 'manifest.json' ? 'application/json' : 'application/octet-stream') : fail(res, 404, 'not made yet'); }
          if (name === 'lesson-zip') { const f = studio.importZip(q('import'), q('revision') || null); return f ? send(res, 200, f, 'application/zip') : fail(res, 404, 'not made yet'); }
          if (name === 'zip') { const f = studio.exportZip(q('id')); return f ? send(res, 200, f, 'application/zip') : fail(res, 404, 'no ZIP was made'); }
        } catch (e) { return fail(res, 400, String(e.message).split(ROOT).join('.')); }
        return fail(res, 404, 'not found');
      }
      if (pathname === '/api/about') return send(res, 200, aboutMeta());
      if (pathname === '/api/audio-status') {
        const ref = parseRef(q('ref'));
        if (!ref) return fail(res, 400, 'bad ref');
        const ap = audioPaths(ref);
        const audioDir = join(ROOT, ap.work);
        const planPath = join(audioDir, 'plan.json');
        const statePath = join(audioDir, 'out/state.json');
        const bundlePath = join(audioDir, 'bundle-binding.json');
        let cueCount = 0;
        if (existsSync(planPath)) {
          try { const p = JSON.parse(readFileSync(planPath, 'utf8')); cueCount = (p.scenes ?? []).reduce((n, s) => n + (s.cues?.length ?? 0), 0); } catch { /* malformed plan */ }
        }
        let sourceCues = 0;
        try { const src = inside(ref.rel); if (src) sourceCues = (JSON.parse(readFileSync(src, 'utf8')).narration ?? []).length; } catch { /* unreadable lesson */ }
        const sarvamKey = !!process.env['SARVAM_API_KEY'] || existsSync(join(ROOT, 'local/sarvam.key'));
        return send(res, 200, {
          planExists: existsSync(planPath),
          cueCount,
          sourceCues,
          generatedExists: existsSync(statePath),
          bundleExists: existsSync(bundlePath) || sampleAudioReady(ref),
          sample: ap.sample,
          sampleAudio: sampleAudioReady(ref),
          scriptFile: !!ap.script && existsSync(join(ROOT, ap.script)),
          sarvamKey,
          paths: { plan: `${ap.work}/plan.json`, out: `${ap.work}/out/`, bundle: `${ap.bundle}/`, script: ap.script },
        });
      }
      if (pathname === '/api/audio-plan') {
        const ref = parseRef(q('ref'));
        const source = ref && inside(ref.rel);
        if (!source) return fail(res, 404, 'Choose a lesson first.');
        const bytes = readFileSync(source);
        const lesson = JSON.parse(bytes.toString('utf8'));
        const locale = narrationLocale(lesson.metadata?.locale);
        if (!locale) return fail(res, 400, 'The lesson needs a metadata.locale before planning narration.');
        try {
          const ap = audioPaths(ref);
          const path = inside(`${ap.work}/plan.json`);
          let plan = makePlan(bytes, lesson, locale, 'friendly-classroom');
          let loadedFrom = null;
          if (path) { try { plan = validatePlan(JSON.parse(readFileSync(path, 'utf8')), bytes, lesson); } catch { /* source changed: rebuild */ } }
          if (ap.script && inside(ap.script) && !plan.scenes.some(sc => sc.cues.length > 0)) {
            // A sample whose script is still empty (first open): take its narration.txt and keep the plan in the work folder.
            try {
              plan = planFromScript(ref, bytes, lesson, locale, readFileSync(join(ROOT, ap.script), 'utf8')).plan;
              mkdirSync(join(ROOT, ap.work), { recursive: true });
              writeFileSync(join(ROOT, ap.work, 'plan.json'), JSON.stringify(plan, null, 2));
              loadedFrom = ap.script;
            } catch { /* a script that does not fit is left for the author to fix */ }
          }
          return send(res, 200, { plan, loadedFrom, durations: Object.fromEntries(lesson.scenes.map(s => [s.id, s.durationTicks])), voices: TEACHER_VOICES[locale] ?? [] });
        } catch (error) {
          return fail(res, 400, error instanceof Error ? error.message : 'Failed to create narration plan.');
        }
      }
      if (pathname === '/api/audio-bundle') {
        const ref = parseRef(q('ref'));
        const file = q('file');
        if (!ref || !/^(lesson\.ves|manifest\.json|assets\/[a-f0-9]{64})$/.test(file)) return fail(res, 400, 'Invalid bundle file.');
        const ap = audioPaths(ref);
        if (!sampleAudioReady(ref)) {
          const dir = inside(ap.work);
          const bindingPath = dir && inside(`${ap.work}/bundle-binding.json`);
          if (!bindingPath) return fail(res, 409, 'Export the audio bundle first.');
          const binding = JSON.parse(readFileSync(bindingPath, 'utf8'));
          if (binding.source !== sha256File(join(ROOT, ref.rel)) || binding.plan !== sha256File(join(dir, 'plan.json')) || binding.state !== sha256File(join(dir, 'out/state.json'))) return fail(res, 409, 'The lesson or narration changed. Regenerate and export the bundle again.');
        }
        const path = inside(`${ap.bundle}/${file}`);
        return path ? send(res, 200, readFileSync(path), 'application/octet-stream') : fail(res, 404, 'Export the audio bundle first.');
      }
      if (pathname === '/api/lesson') {
        const ref = parseRef(q('ref'));
        const path = ref && inside(ref.rel);
        return path ? send(res, 200, { text: readFileSync(path, 'utf8') }) : fail(res, 404, 'unknown lesson');
      }
      if (pathname === '/api/bundle') {
        const path = /^[A-Za-z0-9._-]{1,64}$/.test(q('name')) && !q('name').startsWith('.') ? inside(`local/audio/export/${q('name')}/lesson.ves`) : null;
        return path ? send(res, 200, readFileSync(path), 'application/octet-stream') : fail(res, 404, 'unknown bundle: build the demonstrations first');
      }
      // The local surface profile of the photographed look: plain files in one folder, nothing else.
      if (req.method === 'GET' && /^\/api\/surface\/[A-Za-z0-9_-]{1,60}\.(?:json|hdr|jpg|png)$/.test(pathname)) {
        const path = inside(`local/cf01/surfaces/${pathname.slice('/api/surface/'.length)}`);
        return path && existsSync(path) ? send(res, 200, readFileSync(path), 'application/octet-stream') : fail(res, 404, 'No surface file here. Build the CF01 assets first.');
      }
      if (pathname === '/api/image-asset') {
        const path = /^[0-9a-f]{64}$/.test(q('sha')) ? findAsset(q('sha')) : null;
        return path ? send(res, 200, readFileSync(path), 'application/octet-stream') : fail(res, 404, 'unknown image asset');
      }
      if (pathname === '/api/film-status') { // read-only: per-part state of a film (survives a restart; the job output does not)
        const id = q('id');
        if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(id)) return fail(res, 400, 'bad film id');
        const read = (n) => { try { return JSON.parse(readFileSync(join(ROOT, 'local/film', id, n), 'utf8')); } catch { return null; } };
        const spec = read('spec.json'), state = read('state.json');
        if (!spec) return send(res, 200, { none: true });
        const parts = spec.sequences.map((x) => { const r = state?.sequences?.[x.id]; return { id: x.id, label: x.label, seconds: x.seconds, state: r?.state ?? 'pending', attempts: r?.attempts ?? 0, error: r?.error ?? null, renderSeconds: r?.renderSeconds ?? null }; });
        return send(res, 200, { filmId: id, title: spec.title, parts, warnings: state?.warnings ?? [], assembled: state?.assembled ? { file: state.assembled.file.slice('local/video/'.length), seconds: state.assembled.seconds, audio: state.assembled.audio } : null });
      }
      if (pathname === '/api/job') {
        const job = jobs.get(q('id'));
        return job ? send(res, 200, publicJob(job)) : fail(res, 404, 'unknown job');
      }
      if (pathname === '/api/runs') return send(res, 200, { runs: listRuns() });
      if (pathname === '/api/report') {
        const run = q('run');
        const path = RUN_RE.test(run) ? inside(`reports/${run}/report.md`) : null;
        return path ? send(res, 200, { text: readFileSync(path, 'utf8') }) : fail(res, 404, 'unknown run');
      }
      if (pathname === '/api/vqa') {
        const run = q('run');
        const path = RUN_RE.test(run) ? inside(`reports/${run}/vqa-report.json`) : null;
        const md = RUN_RE.test(run) ? inside(`reports/${run}/vqa-report.md`) : null;
        return path && md ? send(res, 200, { report: JSON.parse(readFileSync(path, 'utf8')), markdown: readFileSync(md, 'utf8') }) : fail(res, 404, 'unknown analysis');
      }
      if (pathname === '/api/shots') {
        const run = q('run');
        const dir = RUN_RE.test(run) ? inside(`reports/${run}/evidence/screens`) : null;
        return send(res, 200, { files: dir ? readdirSync(dir).filter((f) => SHOT_RE.test(f)).sort() : [] });
      }
      if (pathname === '/api/shot') {
        const [run, file] = [q('run'), q('file')];
        const path = RUN_RE.test(run) && SHOT_RE.test(file) ? inside(`reports/${run}/evidence/screens/${file}`) : null;
        return path ? send(res, 200, readFileSync(path), 'image/png') : fail(res, 404, 'unknown screenshot');
      }
      if (pathname === '/api/compiled-path') { // the exact local file of the current compiled lesson (Quick Explanation shows it)
        const ref = parseRef(q('ref'));
        const path = ref ? compiledOutput(ref, 'ves') : null;
        return path ? send(res, 200, { path: relative(ROOT, path).split(sep).join('/') }) : fail(res, 404, 'not compiled yet');
      }
      if (pathname === '/api/output') {
        const ref = parseRef(q('ref'));
        const path = ref ? compiledOutput(ref, q('kind')) : null;
        return path ? send(res, 200, readFileSync(path), 'application/octet-stream') : fail(res, 404, 'not compiled yet');
      }
      if (pathname === '/api/assets2d') {
        // Pictures a person approved in the 2D review (tools/assets2d-approve.mjs): only entries whose exact bytes are still in the hash store.
        const path = inside('local/assets2d/approved.json'); let db = { assets: {} };
        try { if (path && existsSync(path)) db = JSON.parse(readFileSync(path, 'utf8')); } catch { db = { assets: {} }; }
        const out = {};
        for (const [id, a] of Object.entries(db.assets ?? {})) if (/^[a-z][a-z0-9-]{1,40}$/.test(id) && /^[0-9a-f]{64}$/.test(a?.sha ?? '') && existsSync(join(ROOT, 'local/console/image-assets', a.sha))) out[id] = { sha: a.sha, bytes: a.bytes, mime: a.mime, w: a.w, h: a.h, label: a.label, credit: a.credit, kind: a.kind, subtype: a.subtype, style: a.style, pose: a.pose, anchors: a.anchors, approved: true };
        return send(res, 200, { assets: out });
      }
      if (pathname === '/api/video') {
        // A bare file name in the export folder only; never a path from the browser.
        const path = /^[A-Za-z0-9_-]{1,120}\.(?:mp4|png)$/.test(q('name')) ? inside(`local/video/${q('name')}`) : null;
        if (!path) return fail(res, 404, 'That video is no longer here. Export it again.');
        res.writeHead(200, { 'Content-Type': path.endsWith('.png') ? 'image/png' : 'video/mp4', 'Content-Length': statSync(path).size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return createReadStream(path).pipe(res);
      }
      if (pathname === '/api/authoring-bundle') {
        // Fixed allowlist in the builder; the browser can only name a topic and catalog ids, never a path.
        const entries = q('entries').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 3);
        const bundle = buildBundle(ROOT, { subject: q('subject').slice(0, 120), topic: q('topic').slice(0, 300), entries });
        if (q('format') === 'manifest') return send(res, 200, bundleManifest(bundle));
        res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment; filename="vession-authoring-bundle.md"', 'X-Bundle-Manifest': bundle.manifestId });
        return res.end(renderBundle(bundle, 'full'));
      }
      if (pathname === '/api/feedback') {
        const ref = parseRef(q('ref'));
        const ctx = ref && lessonContext(ref);
        return ctx ? send(res, 200, { feedback: listFeedback(ROOT, ctx.lessonId), sourceSha256: ctx.sourceSha256, revision: ctx.revision }) : fail(res, 404, 'Choose a lesson first.');
      }
      if (pathname === '/api/reviews') {
        const ref = parseRef(q('ref'));
        const ctx = ref && lessonContext(ref);
        if (!ctx) return fail(res, 404, 'Choose a lesson first.');
        return send(res, 200, { reviews: listReviews(ROOT, ctx.lessonId), payload: payloadFor(ref), sourceSha256: ctx.sourceSha256 });
      }
      if (pathname === '/api/ai-status') return send(res, 200, aiStatus());
      if (pathname === '/api/draft') {
        const run = q('run');
        const dir = RUN_RE.test(run) ? inside(`reports/${run}/draft`) : null;
        const names = dir ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
        return send(res, 200, { files: names });
      }
      return fail(res, 404, 'not found');
    }

    if (req.method !== 'POST') return fail(res, 405, 'method not allowed');
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return fail(res, 415, 'JSON required');
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return fail(res, 400, 'invalid JSON body'); }
    if (body === null || typeof body !== 'object') return fail(res, 400, 'JSON object required');

    if (pathname === '/api/cancel') {
      if (!running?.cancel) return fail(res, 409, 'No video export is running.');
      running.cancel();
      return send(res, 200, { ok: true });
    }
    if (pathname === '/api/video-forget') {
      // The author deleted a video draft: remove the private copies of its script. Exported MP4 files are theirs and stay.
      const id = String(body.id ?? '');
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return fail(res, 400, 'bad id');
      const stem = `video-${id}`;
      const source = inside(`${SOURCE_DIRS.local}/${stem}.json`);
      if (source) unlinkSync(source);
      const folder = inside('local/console/compiled/local');
      const own = new RegExp(`^${stem}-[0-9a-f]{64}\\.(?:ves|manifest\\.json)$`);
      for (const name of folder ? readdirSync(folder) : []) if (own.test(name)) unlinkSync(join(folder, name));
      return send(res, 200, { ok: true });
    }
    if (pathname === '/api/run') {
      const started = startJob(String(body.action ?? ''), body);
      return started.error ? fail(res, started.status, started.error) : send(res, 200, publicJob(started.job));
    }
    if (pathname === '/api/spatial-prompt') {
      const file = inside('docs/external-authoring/vsi1-reference.md');
      const registry = inside('knowledge/capabilities.json');
      if (!file || !registry) return fail(res, 503, 'Spatial authoring contract or registry is unavailable.');
      const parsed = JSON.parse(readFileSync(registry, 'utf8'));
      const caps = Array.isArray(parsed.capabilities) ? parsed.capabilities : [];
      const variant = VARIANTS.includes(body.variant) ? body.variant : 'GENERATE';
      const maxMinutes = LIMITS.maxMainTicks / 600;
      // One pass stays the default; the other two stages are opt-in and never send anything anywhere.
      const result = variant === 'REVIEW'
        ? buildReviewRequest(body, caps, parsed.wire)
        : variant === 'REVISE'
          ? buildRevisionPrompt(body, readFileSync(file, 'utf8'), caps, maxMinutes, body.currentSource, body.changes)
          : buildSpatialPrompt(body, readFileSync(file, 'utf8'), caps, maxMinutes);
      return result.error ? fail(res, 400, result.error) : send(res, 200, { ...result, bytes: Buffer.byteLength(result.text), hash: createHash('sha256').update(result.text).digest('hex') });
    }
    if (pathname === '/api/semantic-import') {
      const checked = validateSpatialImport(body.text, compileSemantic);
      if (checked.error) return fail(res, 400, checked.error);
      const result = checked.result;
      const summary = { ok: result.ok, diagnostics: result.diagnostics, notes: result.notes, counts: result.counts, sourceBytes: result.sourceBytes, stats: result.stats, gzipBytes: result.bytes ? gzipSync(result.bytes).byteLength : null, unsupported: result.unsupported };
      if (!result.ok || !body.save) return send(res, 200, summary);
      const id = result.source?.metadata?.lessonId;
      if (typeof id !== 'string' || !SLUG_RE.test(id)) return fail(res, 400, 'Invalid generated lesson id.');
      const text = JSON.stringify(result.source, null, 2);
      saveLesson(id, text);
      return send(res, 200, { ...summary, id, ref: `local/${id}`, text });
    }
    if (pathname === '/api/external-pin') { // Pack 01 picker: approved + compatible assets only; bytes go to a hash-named folder the player already serves
      try {
        const lib = await import('../../tools/assets/external-library.mjs'), prod = await import('../../tools/assets/external-production.mjs');
        const r = await prod.pinApprovedAsset(body?.production, body?.choice, { assetsDir: join(ROOT, 'local/3d-ecosystem/assets'), listing: await lib.listExternalAssets() });
        return r.ok ? send(res, 200, r) : fail(res, 422, r.diagnostics.map((d) => d.message).join(' '));
      } catch (error) { return fail(res, 400, String(error.message).split(ROOT).join('.').slice(0, 300)); }
    }
    if (pathname === '/api/external-variant') { // Pack 02B: bounded custom size of a trusted recipe; result is a quarantined candidate, never usable until approved in Workshop
      try {
        const r = await (await import('../../tools/assets/external-variant.mjs')).requestVariant(body);
        return r.ok ? send(res, 200, r) : fail(res, 422, r.message);
      } catch (error) { return fail(res, 400, String(error.message).split(ROOT).join('.').slice(0, 300)); }
    }
    if (pathname === '/api/image-upload') {
      try { return send(res, 200, imageUpload(body)); }
      catch (error) { return fail(res, 400, error.message); }
    }
    if (pathname === '/api/image-convert') {
      try { return send(res, 200, await imageConvert(body)); }
      catch (error) { return fail(res, 400, error.message); }
    }
    if (pathname === '/api/flow') {
      const out = guidedFlow(body);
      return out.error ? fail(res, 400, out.error) : send(res, 200, out);
    }
    if (pathname.startsWith('/api/studio/')) {
      const run = Object.hasOwn(STUDIO_POST, pathname.slice(12)) ? STUDIO_POST[pathname.slice(12)] : null;
      if (!run) return fail(res, 404, 'not found');
      try { return send(res, 200, await run(body)); } catch (e) { return fail(res, 400, String(e.message).split(ROOT).join('.')); }
    }
    if (pathname.startsWith('/api/curriculum/')) { // local files only; nothing is approved, published or sent anywhere
      try {
        if (pathname === '/api/curriculum/draft') return send(res, 200, curriculumDraft(ROOT, String(body.manifestId ?? ''), String(body.itemId ?? '')));
        if (pathname === '/api/curriculum/mark') return send(res, 200, curriculumMark(ROOT, { manifestId: String(body.manifestId ?? ''), itemId: String(body.itemId ?? ''), review: String(body.review ?? '') }));
        if (pathname === '/api/curriculum/save') {
          const ref = parseRef(body.ref), ves = ref && compiledOutput(ref, 'ves'), mf = ref && compiledOutput(ref, 'manifest');
          if (!ves || !mf) return fail(res, 400, 'Compile the lesson first.');
          return send(res, 200, curriculumSave(ROOT, { manifestId: String(body.manifestId ?? ''), itemId: String(body.itemId ?? ''), ves: readFileSync(ves), manifest: readFileSync(mf), intel: body.intel && typeof body.intel === 'object' ? body.intel : {}, requestId: body.requestId, durationTicks: body.durationTicks, optionalExamples: body.optionalExamples }));
        }
      } catch (e) { return fail(res, 400, String(e.message).split(ROOT).join('.')); }
      return fail(res, 404, 'not found');
    }
    if (pathname === '/api/authoring-prompt') {
      // Nothing is sent anywhere: the prompt is built from local files and returned for the user to copy.
      return send(res, 200, buildAuthoringPrompt(ROOT, body));
    }
    if (pathname === '/api/quality-report') {
      return send(res, 200, qualityReport(body));
    }
    if (pathname === '/api/quality-rating') {
      const ref = parseRef(body.ref);
      const ctx = ref && lessonContext(ref);
      if (!ctx) return fail(res, 400, 'Choose a lesson first.');
      const { sourceText, promptText } = qualityInputs(body);
      const made = validateRating(body, { rubric: loadRubric(ROOT), lessonId: ctx.lessonId, sourceHash: sourceText ? createHash('sha256').update(sourceText).digest('hex') : null, promptHash: promptText ? createHash('sha256').update(promptText).digest('hex') : null });
      return made.error ? fail(res, 400, made.error) : send(res, 200, { saved: saveRating(ROOT, made.record, new Date().toISOString()) });
    }
    if (pathname === '/api/quality-profile') {
      const ref = parseRef(body.ref);
      if (!ref) return fail(res, 400, 'Choose a lesson first.');
      const made = saveProfileDecision(ROOT, ref.id, body, new Date().toISOString());
      return made.error ? fail(res, 400, made.error) : send(res, 200, made);
    }
    if (pathname === '/api/feedback') {
      const ref = parseRef(body.ref);
      const ctx = ref && lessonContext(ref);
      if (!ctx) return fail(res, 400, 'Choose a lesson first.');
      const made = validateFeedback(body, ctx);
      return made.error ? fail(res, 400, made.error) : send(res, 200, { saved: saveFeedback(ROOT, made.record) });
    }
    if (pathname === '/api/feedback-resolve') {
      const made = resolveFeedback(ROOT, String(body.id ?? ''), body);
      return made.error ? fail(res, 400, made.error) : send(res, 200, made);
    }
    if (pathname === '/api/review') {
      const ref = parseRef(body.ref);
      const ctx = ref && lessonContext(ref);
      if (!ctx) return fail(res, 400, 'Choose a lesson first.');
      const made = validateReview(body, { ...ctx, payload: payloadFor(ref) });
      return made.error ? fail(res, 400, made.error) : send(res, 200, { saved: saveReview(ROOT, made.review) });
    }
    if (pathname === '/api/improvement-notes') {
      // Deterministic Markdown from saved feedback, reviews and the registry. It writes nothing and applies nothing.
      const ref = body.all === true ? null : parseRef(body.ref);
      if (body.all !== true && !ref) return fail(res, 400, 'Choose a lesson, or ask for all lessons.');
      return send(res, 200, { name: NOTES_NAME, ...buildNotes(ROOT, { lessonId: ref ? ref.id : null }) });
    }
    if (pathname === '/api/audio-plan') {
      if (running) return fail(res, 409, 'Wait for the current command to finish.');
      const ref = parseRef(body.ref);
      const source = ref && inside(ref.rel);
      if (!source) return fail(res, 400, 'Choose a lesson first.');
      const bytes = readFileSync(source);
      try { validatePlan(body.plan, bytes, JSON.parse(bytes.toString('utf8'))); }
      catch (error) { return fail(res, 400, error.message); }
      const dir = join(ROOT, audioPaths(ref).work);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'plan.json'), JSON.stringify(body.plan, null, 2));
      return send(res, 200, { saved: true });
    }
    if (pathname === '/api/audio-script-import') {
      // Reads a pasted or uploaded script file into cues. Returns the merged plan; the browser saves it.
      if (running) return fail(res, 409, 'Wait for the current command to finish.');
      const ref = parseRef(body.ref);
      const source = ref && inside(ref.rel);
      if (!source) return fail(res, 400, 'Choose a lesson first.');
      const bytes = readFileSync(source);
      const lesson = JSON.parse(bytes.toString('utf8'));
      const locale = narrationLocale(lesson.metadata?.locale);
      if (!locale) return fail(res, 400, 'The lesson needs a metadata.locale before planning narration.');
      try { return send(res, 200, planFromScript(ref, bytes, lesson, locale, body.text)); }
      catch (error) { return fail(res, 400, error instanceof Error ? error.message : 'The script could not be used.'); }
    }
    if (pathname === '/api/audio-recording') {
      if (running) return fail(res, 409, 'Wait for the current command to finish.');
      const ref = parseRef(body.ref);
      const dir = ref && inside(audioPaths(ref).work);
      if (!dir || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(body.cue ?? '') || !['wav', 'mp3', 'ogg', 'm4a'].includes(body.extension)) return fail(res, 400, 'Save a narration plan and select a valid audio file.');
      const plan = JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8'));
      if (!plan.scenes.some(s => s.cues.some(c => c.id === body.cue))) return fail(res, 400, 'Unknown cue.');
      if (typeof body.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.data)) return fail(res, 400, 'Invalid recording data.');
      const bytes = Buffer.from(body.data, 'base64');
      if (!bytes.length || bytes.length > 7_000_000) return fail(res, 400, 'Recording must be under 7 MB.');
      const path = join(dir, `${body.cue}.${body.extension}`);
      writeFileSync(path, bytes);
      const mapPath = join(dir, 'imports.json');
      const map = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : {};
      map[body.cue] = path;
      writeFileSync(mapPath, JSON.stringify(map));
      return send(res, 200, { saved: true });
    }
    if (pathname === '/api/lesson') {
      const read = readLessonText(body.text, convertProposal);
      if (read.error) return fail(res, 400, read.error);
      saveLesson(read.id, read.text);
      return send(res, 200, { ref: `local/${read.id}`, id: read.id, unwrapped: read.unwrapped, converted: read.converted, notes: read.notes, text: read.text });
    }
    if (pathname === '/api/brief') {
      const built = buildIntake(body.brief);
      if (built.error) return fail(res, 400, built.error);
      const dir = join(ROOT, 'local/chapters', built.lessonId);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'intake.yaml'), built.yaml);
      const put = (name, value) => {
        const path = join(dir, name);
        const text = typeof value === 'string' ? value.trim() : '';
        if (text === '') { rmSync(path, { force: true }); return; }
        if (text.length > 90_000) throw new Error(`${name} is too long`);
        writeFileSync(path, `${text}\n`);
      };
      put('notes.md', body.notes); // reference text the Caretaker reads as data
      put('reply.json', body.reply); // a pasted AI reply, checked by `create --response`
      return send(res, 200, { lessonId: built.lessonId, chapter: `local/chapters/${built.lessonId}` });
    }
    if (pathname === '/api/adopt') {
      // Copy a Caretaker draft into local/lessons. A person clicking this is the human step;
      // it is not `caretaker apply` and it never touches lessons/examples.
      const [run, file] = [String(body.run ?? ''), String(body.file ?? '')];
      const source = RUN_RE.test(run) && /^[A-Za-z0-9._-]{1,120}\.json$/.test(file) ? inside(`reports/${run}/draft/${file}`) : null;
      if (!source) return fail(res, 404, 'unknown draft');
      const read = readLessonText(readFileSync(source, 'utf8'), convertProposal);
      if (read.error) return fail(res, 400, read.error);
      saveLesson(read.id, read.text);
      return send(res, 200, { ref: `local/${read.id}`, id: read.id });
    }
    return fail(res, 404, 'not found');
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'internal error';
    return fail(res, 500, msg);
  }
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Vession Console: http://127.0.0.1:${port}/\nLocal only. Press Ctrl+C to stop.\n`);
});
