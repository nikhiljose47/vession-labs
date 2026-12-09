import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeLessonStrict } from '@vession/codec';

const capture = vi.hoisted(() => ({ handler: null }));
vi.mock('node:http', () => ({ createServer: handler => {
  capture.handler = handler;
  return { listen() {} };
} }));

const id = 'console-audio-smoke-test';
const ref = `local/${id}`;
let token;
async function request(method, path, body) {
  const req = new PassThrough();
  Object.assign(req, { method, url: path, headers: { host: '127.0.0.1:4175', 'x-console-token': token, 'content-type': 'application/json' } });
  let status, value;
  let headers;
  const res = { writeHead(code, given) { status = code; headers = given; return this; }, end(data) { value = String(data ?? ''); } };
  const pending = capture.handler(req, res);
  if (body !== undefined) req.end(JSON.stringify(body)); else req.end();
  await pending;
  return { status, headers, text: value, json: () => JSON.parse(value) };
}

beforeAll(async () => {
  const source = JSON.parse(readFileSync('lessons/templates/concept-demonstration.json', 'utf8'));
  source.metadata.lessonId = id;
  mkdirSync('local/lessons', { recursive: true });
  writeFileSync(`local/lessons/${id}.json`, JSON.stringify(source));
  await import('../server.mjs');
  const page = await request('GET', '/dev');
  token = /name="console-token" content="([^"]+)"/.exec(page.text)[1];
});
afterAll(() => {
  rmSync(`local/lessons/${id}.json`, { force: true });
  rmSync(`local/console/audio-${id}`, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const sampleId = 'zz-console-sample-test';
const sampleRef = `samples/${sampleId}`;
const sampleDir = `samples/${sampleId}`;
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('Console page security policy', () => {
  it('redirects retired workspace URLs to the homepage', async () => {
    for (const path of ['/console', '/console/', '/apps/console/index.html']) {
      const page = await request('GET', path);
      expect(page.status).toBe(302);
      expect(page.headers.Location).toBe('/');
    }
    expect((await request('GET', '/')).text).toContain('/apps/site/app.js');
  });
  it('hashes the import map the way a browser does, whatever the file line endings are', async () => {
    const page = await request('GET', '/dev');
    const block = /<script type="importmap">([\s\S]*?)<\/script>/.exec(page.text)[1].replace(/\r\n?/g, '\n');
    const hash = createHash('sha256').update(block).digest('base64');
    expect(page.headers['Content-Security-Policy']).toContain(`'sha256-${hash}'`);
  });
  it('uses one automatic playback path for an exported audio bundle', async () => {
    const page = await request('GET', '/dev');
    expect(page.text).not.toContain('id="audio-play"');
    expect(page.text).toContain('Run selected lesson</em> loads it automatically');
    const client = readFileSync('apps/console/dev/console.js', 'utf8');
    expect(client).toContain('if (status.bundleExists)');
    expect(client).toContain('Audio exported to ${status.paths.bundle}');
  });
});

describe('Console samples', () => {
  beforeAll(() => {
    const source = JSON.parse(readFileSync('lessons/templates/concept-demonstration.json', 'utf8'));
    source.metadata.lessonId = sampleId;
    delete source.narration;
    for (const scene of source.scenes) scene.events = scene.events.filter((event) => event.op !== 'NARRATE');
    mkdirSync(sampleDir, { recursive: true });
    writeFileSync(`${sampleDir}/lesson.json`, JSON.stringify(source));
    writeFileSync(`${sampleDir}/narration.txt`, 'Scene 1\n0-1.5: A radius joins the centre to the circle.\n');
  });
  afterAll(() => {
    rmSync(sampleDir, { recursive: true, force: true });
    rmSync(`local/console/audio-${sampleId}`, { recursive: true, force: true });
  });

  it('keeps the bundled shear recording within its eleven-second narration window', () => {
    const lesson = decodeLessonStrict(readFileSync('samples/matrices-as-motion-meaning-and-real-world-ranking/audio/lesson.ves'));
    const cue = lesson.narration.find(item => lesson.strings[item.textStringId].startsWith('This produces a slant called a shear.'));
    expect(cue.durationTicks).toBeLessThanOrEqual(110);
    expect(lesson.assets.find(asset => asset.id === cue.audioAssetId).durationTicks).toBe(cue.durationTicks);
  });

  it('lists a sample folder first, with its script and audio flags', async () => {
    const { lessons } = (await request('GET', '/api/lessons')).json();
    const found = lessons.find((l) => l.ref === sampleRef);
    expect(found).toMatchObject({ id: sampleId, dir: 'samples', script: true, audio: false });
    expect(lessons.findIndex((l) => l.dir === 'samples')).toBe(0);
  });
  it('loads narration.txt with the lesson the first time, then keeps the saved script', async () => {
    const first = (await request('GET', `/api/audio-plan?ref=${sampleRef}`)).json();
    expect(first.loadedFrom).toBe(`${sampleDir}/narration.txt`);
    expect(first.plan.scenes[0].cues.map((c) => c.text)).toEqual(['A radius joins the centre to the circle.']);
    const second = (await request('GET', `/api/audio-plan?ref=${sampleRef}`)).json();
    expect(second.loadedFrom).toBeNull();
    expect(second.plan.scenes[0].cues).toHaveLength(1);
  });
  it('reloads the script when the saved plan is empty', async () => {
    const { plan } = (await request('GET', `/api/audio-plan?ref=${sampleRef}`)).json();
    for (const scene of plan.scenes) scene.cues = [];
    expect((await request('POST', '/api/audio-plan', { ref: sampleRef, plan })).status).toBe(200);
    const again = (await request('GET', `/api/audio-plan?ref=${sampleRef}`)).json();
    expect(again.loadedFrom).toBe(`${sampleDir}/narration.txt`);
    expect(again.plan.scenes[0].cues).toHaveLength(1);
  });
  it('only returns compiled output for the selected source and its current bytes', async () => {
    const sampleSource = `${sampleDir}/lesson.json`;
    const original = readFileSync(sampleSource);
    const localSource = `local/lessons/${sampleId}.json`;
    const stem = `local/console/compiled/samples/${sampleId}-${sha(sampleSource)}`;
    const output = (selected) => request('GET', `/api/output?ref=${selected}&kind=manifest`);
    try {
      const started = await request('POST', '/api/run', { action: 'compile', ref: sampleRef });
      expect(started.status).toBe(200);
      const { id: jobId } = started.json();
      await vi.waitFor(async () => {
        const job = (await request('GET', `/api/job?id=${jobId}`)).json();
        expect(job.status).toBe('done');
        expect(job.exitCode, job.output).toBe(0);
      }, { timeout: 5000 });
      expect((await output(sampleRef)).status).toBe(200);

      writeFileSync(localSource, original);
      expect((await output(`local/${sampleId}`)).status).toBe(404);

      writeFileSync(sampleSource, `${original.toString('utf8')}\n`);
      expect((await output(sampleRef)).status).toBe(404);
    } finally {
      writeFileSync(sampleSource, original);
      rmSync(localSource, { force: true });
      rmSync(`${stem}.ves`, { force: true });
      rmSync(`${stem}.manifest.json`, { force: true });
    }
  });

  it('plays audio that ships in the sample, and stops when the lesson changes', async () => {
    mkdirSync(`${sampleDir}/audio`, { recursive: true });
    writeFileSync(`${sampleDir}/audio/lesson.ves`, 'ves');
    writeFileSync(`${sampleDir}/audio/binding.json`, JSON.stringify({ source: sha(`${sampleDir}/lesson.json`) }));
    const status = (await request('GET', `/api/audio-status?ref=${sampleRef}`)).json();
    expect(status).toMatchObject({ sample: true, sampleAudio: true, bundleExists: true, scriptFile: true, paths: { bundle: `${sampleDir}/audio/` } });
    expect((await request('GET', `/api/audio-bundle?ref=${sampleRef}&file=lesson.ves`)).status).toBe(200);
    // Paid generation is refused while audio exists and "Regenerate" is not set; nothing is spent.
    const refused = await request('POST', '/api/run', { action: 'audio-generate', ref: sampleRef, voice: 'simran_en_edtech', budget: 50, confirmPaid: true });
    expect(refused.status).toBe(400);
    expect(refused.json().error).toContain('already has audio');
    writeFileSync(`${sampleDir}/lesson.json`, `${readFileSync(`${sampleDir}/lesson.json`, 'utf8')}\n`);
    expect((await request('GET', `/api/audio-status?ref=${sampleRef}`)).json().sampleAudio).toBe(false);
    expect((await request('GET', `/api/audio-bundle?ref=${sampleRef}&file=lesson.ves`)).status).toBe(409);
  });
});

describe('Console narration routes', () => {
  it('opens empty scenes, saves an added cue and refuses overlapping timing', async () => {
    const result = await request('GET', `/api/audio-plan?ref=${ref}`);
    expect(result.status).toBe(200);
    const { plan, durations, voices } = result.json();
    expect(voices.length).toBeGreaterThan(0);
    plan.scenes[0].cues = [{ id: 'voice-1', text: 'A radius joins the centre to the circle.', fromTick: 0, toTick: durations[plan.scenes[0].sceneId] }];
    expect((await request('POST', '/api/audio-plan', { ref, plan })).status).toBe(200);
    const invalid = JSON.parse(JSON.stringify(plan));
    invalid.scenes[0].cues.push({ ...invalid.scenes[0].cues[0], id: 'voice-2' });
    expect((await request('POST', '/api/audio-plan', { ref, plan: invalid })).status).toBe(400);
  });
  it('imports one script file into cues, replacing only the scenes it names', async () => {
    const { plan, durations } = (await request('GET', `/api/audio-plan?ref=${ref}`)).json();
    const first = plan.scenes[0].sceneId;
    const end = durations[first] / 10;
    const ok = await request('POST', '/api/audio-script-import', { ref, text: `Scene 1\n0-${end / 2}: A radius joins the centre to the circle.\n${end / 2}-${end}: A diameter is two r.` });
    expect(ok.status).toBe(200);
    const cues = ok.json().plan.scenes[0].cues;
    expect(cues.map(c => c.text)).toEqual(['A radius joins the centre to the circle.', 'A diameter is two r.']);
    expect(new Set(cues.map(c => c.id)).size).toBe(2);
    const bad = await request('POST', '/api/audio-script-import', { ref, text: `Scene 1\n0-${end + 5}: too long` });
    expect(bad.status).toBe(400);
    expect(bad.json().error).toContain('long');
  });
  it('refuses paid generation without explicit confirmation', async () => {
    const result = await request('POST', '/api/run', { action: 'audio-generate', ref, voice: 'simran_en_edtech', budget: 50 });
    expect(result.status).toBe(400);
    expect(result.json().error).toContain('Confirm paid');
  });
  it('refuses unexported audio and traversal requests', async () => {
    expect((await request('GET', `/api/audio-bundle?ref=${ref}&file=lesson.ves`)).status).toBe(409);
    expect((await request('GET', `/api/audio-bundle?ref=${ref}&file=../../sarvam.key`)).status).toBe(400);
  });
});
