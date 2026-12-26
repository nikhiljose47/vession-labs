/* global document, fetch, setTimeout, window */
// The ONE generation interface for guided creation. The UI talks only to a provider through three calls:
//   describe()                       what this provider is and whether it can be used right now
//   request(draft)  -> {kind:'prompt', text, warnings}   build what the author takes to an AI
//   accept(reply)   -> {ok, ref, lesson?, errors?}        validate, compile and return a playable lesson
// Phase 1 ships ManualPromptProvider (copy a prompt to any external AI, paste the reply back).
// Phase 2 will add a provider that sends the SAME draft to Vession's internal intelligence service; InternalIntelligenceProvider
// below is that seat, deliberately unavailable. No provider call, model key or endpoint exists in the public flow.
import { friendlyDiagnostics, repairRequest, toAuthoringBrief } from './brief.mjs';

/** Where the workspace API lives. Same origin today; a deployment that splits site and workspace sets <meta name="vession-api-base">. */
const meta = (name) => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '';
const API_BASE = meta('vession-api-base').replace(/\/$/, '');
const TOKEN = meta('vession-api-token');

export async function api(path, body) {
  const headers = { 'x-console-token': TOKEN };
  // the workspace identity the site already uses (the server's roster decides the real roles); none is invented here
  try { const who = window.localStorage.getItem('ws-identity'); if (who) headers['x-dev-actor'] = `${who}:owner,contributor,reviewer,publisher,evaluator`; } catch { /* optional */ }
  const init = body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const response = await fetch(`${API_BASE}${path}`, init);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try { message = (await response.json()).error ?? message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  return path.startsWith('/api/output') || path.startsWith('/api/bundle') || path.startsWith('/api/image-asset') || path.startsWith('/api/surface/') || path.startsWith('/api/video') || path.startsWith('/api/curriculum/file') || path.startsWith('/api/studio/file') || path.startsWith('/api/studio/zip') || path.startsWith('/api/studio/prompts') ? response.arrayBuffer() : response.json();
}

async function job(action, ref) {
  let j = await api('/api/run', { action, ref });
  while (j.status === 'running') {
    await new Promise((r) => setTimeout(r, 600));
    j = await api(`/api/job?id=${encodeURIComponent(j.id)}`);
  }
  return j;
}

export class ManualPromptProvider {
  id = 'manual';
  describe() {
    return { id: this.id, label: 'Use any AI assistant', available: true,
      summary: 'Vession writes a complete request. You paste it into an AI assistant you already use, then paste the reply back. Nothing is sent anywhere by Vession.' };
  }
  async request(draft) {
    const r = await api('/api/authoring-prompt', toAuthoringBrief(draft));
    return { kind: 'prompt', text: r.text, warnings: r.warnings ?? [], bytes: r.bytes, hash: r.hash };
  }
  async accept(reply) {
    const text = String(reply ?? '').trim();
    if (!text) return { ok: false, errors: ['Paste the AI’s reply first.'], repair: null };
    return compileLessonText(text);
  }
}

/** Save, validate and compile one lesson source through the existing local jobs. */
export async function compileLessonText(text) {
  let saved;
  try { saved = await api('/api/lesson', { text }); } catch (error) { return { ok: false, errors: [error.message], repair: repairRequest([error.message]) }; }
  for (const action of ['validate', 'compile']) {
    let run;
    try { run = await job(action, saved.ref); } catch (error) { return { ok: false, ref: saved.ref, errors: [error.message], repair: null }; }
    if (run.exitCode !== 0) { const errors = friendlyDiagnostics(run.output); return { ok: false, ref: saved.ref, errors, raw: run.output, repair: repairRequest(errors) }; }
  }
  const bytes = new Uint8Array(await api(`/api/output?ref=${encodeURIComponent(saved.ref)}&kind=ves`));
  return { ok: true, ref: saved.ref, id: saved.id, notes: saved.notes ?? [], bytes };
}

/** Phase 2 seat. Same three calls; it will send the identical draft to Vession's internal intelligence service. Not connected. */
export class InternalIntelligenceProvider {
  id = 'internal';
  describe() {
    return { id: this.id, label: 'Vession intelligence', available: false,
      summary: 'Vession will build the lesson for you from the same answers. Not available yet.', reason: 'Coming in a later release. Use any AI assistant for now.' };
  }
  async request() { throw new Error('Vession intelligence is not available yet.'); }
  async accept() { throw new Error('Vession intelligence is not available yet.'); }
}

export const PROVIDERS = Object.freeze([new ManualPromptProvider(), new InternalIntelligenceProvider()]);
export const providerById = (id) => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
