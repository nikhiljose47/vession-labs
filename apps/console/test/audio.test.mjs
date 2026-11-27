import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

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
  const res = { writeHead(code) { status = code; return this; }, end(data) { value = String(data ?? ''); } };
  const pending = capture.handler(req, res);
  if (body !== undefined) req.end(JSON.stringify(body)); else req.end();
  await pending;
  return { status, text: value, json: () => JSON.parse(value) };
}

beforeAll(async () => {
  const source = JSON.parse(readFileSync('lessons/fixtures/circle-starter.json', 'utf8'));
  source.metadata.lessonId = id;
  mkdirSync('local/lessons', { recursive: true });
  writeFileSync(`local/lessons/${id}.json`, JSON.stringify(source));
  await import('../server.mjs');
  const page = await request('GET', '/');
  token = /name="console-token" content="([^"]+)"/.exec(page.text)[1];
});
afterAll(() => {
  rmSync(`local/lessons/${id}.json`, { force: true });
  rmSync(`local/console/audio-${id}`, { recursive: true, force: true });
  vi.restoreAllMocks();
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
