import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { PassThrough } from 'node:stream';

const capture = vi.hoisted(() => ({ handler: null }));
vi.mock('node:http', () => ({ createServer: handler => { capture.handler = handler; return { listen() {} }; } }));
const id = `spatial-http-${randomUUID()}`;
const path = `local/lessons/${id}.json`;
let token;
async function request(method, url, body, suppliedToken = token) {
  const req = new PassThrough();
  Object.assign(req, { method, url, headers: { host: '127.0.0.1:4175', 'x-console-token': suppliedToken ?? '', 'content-type': 'application/json' } });
  let status, text;
  const res = { writeHead(code) { status = code; return this; }, end(data) { text = String(data ?? ''); } };
  const pending = capture.handler(req, res);
  if (body === undefined) req.end(); else req.end(JSON.stringify(body));
  await pending;
  return { status, text, json: () => JSON.parse(text) };
}
beforeAll(async () => {
  if (existsSync(path)) throw new Error('Test path already exists');
  await import('../server.mjs');
  const page = await request('GET', '/console');
  token = /name="console-token" content="([^"]+)"/.exec(page.text)[1];
});
afterAll(() => { if (existsSync(path)) rmSync(path); vi.restoreAllMocks(); });

describe('spatial import endpoint', () => {
  it('serves the fixed reference example to an authorized Console', async () => {
    const example = await request('GET', '/api/spatial-example');
    expect(example.status).toBe(200);
    expect(example.json().text).toMatch(/^VSI\/1\nL \{"title":"Gear speed ratio"/);
  });
  it('requires its token and does not save a failed compilation', async () => {
    expect((await request('POST', '/api/semantic-import', { text: 'bad', save: true }, 'wrong')).status).toBe(403);
    const failed = await request('POST', '/api/semantic-import', { text: 'bad', save: true });
    expect(failed.json().ok).toBe(false);
    expect(existsSync(path)).toBe(false);
  });
  it('saves canonical source only after server-side validation', async () => {
    const text = [
      'VSI/1',
      `L {"title":"${id}","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}`,
      'S {"id":"scene","dur":10}',
      'O {"id":"box","kind":"BOX","p":{"size":[1,1,1]}}', 'E', 'END',
    ].join('\n');
    const checked = await request('POST', '/api/semantic-import', { text, save: false });
    expect(checked.json().ok).toBe(true);
    expect(existsSync(path)).toBe(false);
    const saved = await request('POST', '/api/semantic-import', { text, save: true });
    expect(saved.json().ref).toBe(`local/${id}`);
    expect(existsSync(path)).toBe(true);
  });
});
