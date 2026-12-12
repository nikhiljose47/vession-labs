// F04F: improvement dashboard server side. It only reads tracked knowledge, lists project ids from local files, validates typed
// profiles and writes project pins beside the existing intelligence store. Records, review, approval and revocation stay in IntelService.
// Nothing here calls a model, runs AI text, or touches the baker, compiler, renderer or production job APIs.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REGISTRY, validateProfile } from './profile-resolve.mjs';

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
export const SCOPES = ['project', 'reusable', 'upgrade'];
export const DEFECT_CLASSES = ['physical', 'factual', 'preference'];
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const text = (v, max) => String(v ?? '').trim().slice(0, max);
/** Record bodies are flat (primitives and string lists). Typed values are stored as p_<name>; a brief as brief* keys. */
export const typedOf = (body) => Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => k.startsWith('p_')).map(([k, v]) => [k.slice(2), v]));
export const briefOf = (body) => (body?.briefTitle ? { title: body.briefTitle, current: body.briefCurrent, desired: body.briefDesired, constraints: body.briefConstraints ?? [], acceptance: body.briefAcceptance ?? [] } : null);

export function profileConfig(root) { return json(join(root, 'knowledge/improvement-profiles.json')); }

/** Production ids, titles and scenes from local project files (read only; never written here). */
export function listProjects(root) {
  const dir = join(root, 'local/cf035/project');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => {
    try {
      const p = json(join(dir, f)).present;
      const id = String(p?.productionId ?? '');
      if (!ID.test(id)) return [];
      return [{ id, title: String(p.title ?? id), mode: String(p.mode ?? ''), revision: Number(p.revision) || 0,
        scenes: (p.scenes ?? []).filter((s) => ID.test(String(s.id))).map((s) => ({ id: String(s.id), world: String(s.world ?? ''), shots: (s.shots ?? []).map((x) => String(x.id)).slice(0, 40) })).slice(0, 40) }];
    } catch { return []; }
  });
}

/** Typed values must belong to this group and pass the production contract; planned parameters are refused. */
export function checkProfile(_cfg, groupId, values) {
  const own = Object.fromEntries(Object.entries(values && typeof values === 'object' ? values : {}).filter(([k]) => !REGISTRY[k] || REGISTRY[k].group === groupId));
  const foreign = Object.keys(values && typeof values === 'object' ? values : {}).filter((k) => REGISTRY[k] && REGISTRY[k].group !== groupId).map((k) => `${k}: belongs to ${REGISTRY[k].group}, not ${groupId}`);
  const { errors, clean } = validateProfile(own);
  return { errors: [...foreign, ...errors], clean };
}

/** The knowledge record for one improvement request. kind 'correction' with the existing body fields; a profile or a brief, never code. */
export function buildImprovement(root, input, actorName) {
  const cfg = profileConfig(root), group = cfg.groups.find((g) => g.id === input.group);
  const errors = [];
  if (!group) errors.push('choose a category');
  if (!SCOPES.includes(input.scope)) errors.push('choose a scope');
  const category = ID.test(String(input.category ?? '')) ? input.category : group?.categories[0];
  const request = text(input.request, 900), expected = text(input.expected, 900) || request;
  if (!request) errors.push('describe the improvement');
  const projectId = text(input.projectId, 64);
  if (input.scope !== 'reusable' && !ID.test(projectId)) errors.push('this scope needs a project');
  const defectClass = DEFECT_CLASSES.includes(input.defectClass) ? input.defectClass : 'preference';
  const { errors: pe, clean } = checkProfile(cfg, input.group, input.typed);
  errors.push(...pe);
  const typed = Object.keys(clean).length ? clean : null;
  const scenes = Array.isArray(input.scenes) ? input.scenes.map((s) => text(s, 40)).filter(Boolean).slice(0, 40) : [];
  if (input.scope === 'upgrade' && !scenes.length) errors.push('an upgrade needs the affected scenes');
  if (errors.length) return { errors };
  const brief = typed ? {} : {
    briefTitle: `${group.name}: ${request.slice(0, 80)}`, briefCurrent: text(input.symptom, 900) || 'not stated', briefDesired: expected,
    briefConstraints: ['No wire, opcode or golden change without an ADR', 'No executable lesson content', 'Reuse existing recipes and the one clock', 'Report anything not run as NOT RUN'],
    briefAcceptance: [`Expected result is visible: ${expected}`.slice(0, 200), 'Same view and time as the before frame', 'No new visible defect in the same shot'],
  };
  const slug = `${input.group}-${input.scope}`;
  const recordId = `imp-${slug}-${Date.now().toString(36)}`.slice(0, 64);
  const record = {
    recordId, revision: 1, schemaVersion: 1, kind: 'correction', name: `${group.name} (${input.scope}): ${request}`.slice(0, 200), aliases: [],
    tags: ['improvement', 'cap-' + category, 'grp-' + input.group, 'scope-' + input.scope, ...(projectId ? ['proj-' + projectId] : [])],
    provenanceRefs: ['intelligence-improvement-dashboard'], reviewState: 'draft', authorId: 'x', reviewerIds: [], createdAt: new Date().toISOString(),
    domain: 'capability', language: 'en', factStatus: 'unknown', capabilities: ['core2d'], relations: [], parts: [], params: [],
    body: Object.fromEntries(Object.entries({
      reason: expected, failure: text(input.symptom, 900) || request, before: text(input.symptom, 900), after: expected, errorClass: 'unsupported',
      correctionKind: defectClass === 'preference' ? 'preference' : 'defect', defectClass, severity: ['low', 'medium', 'high'].includes(input.severity) ? input.severity : 'medium',
      scope: input.scope, group: input.group, projectId, affectedScenes: scenes, targetVersion: text(input.targetVersion, 64),
      timestamp: text(input.timecode, 40), ...Object.fromEntries(Object.entries(typed ?? {}).map(([k, v]) => ['p_' + k, v])), ...brief, beforeMedia: text(input.beforeMedia, 80), afterMedia: text(input.afterMedia, 80),
      measurements: text(input.measurements, 900), requestedBy: actorName,
    }).filter(([, v]) => v !== '' && v !== null && !(Array.isArray(v) && !v.length))),
  };
  return { record, errors: [] };
}

/* ----- project pins: which approved reusable revision a project has opted into. Never changes a project file. ----- */
const pinPath = (dir) => join(dir, 'improvement-pins.json');
export function readPins(dir) { return existsSync(pinPath(dir)) ? json(pinPath(dir)) : { pins: {}, history: [] }; }
export function setPin(dir, project, group, key, by, reason) {
  if (!ID.test(project) || !ID.test(group)) throw new Error('bad project or group');
  const data = readPins(dir), slot = `${project}/${group}`, previous = data.pins[slot]?.key ?? null;
  if (key) data.pins[slot] = { key, by, at: new Date().toISOString() }; else delete data.pins[slot];
  data.history.push({ project, group, from: previous, to: key || null, by, reason: text(reason, 200), at: new Date().toISOString() });
  data.history = data.history.slice(-500);
  mkdirSync(dir, { recursive: true });
  writeFileSync(pinPath(dir), JSON.stringify(data, null, 1));
  return data;
}


/** Real generated films found in this checkout, newest first (names and sizes only; nothing is served from here). */
export function listOutputs(root) {
  const found = [];
  const walk = (rel, depth) => {
    const dir = join(root, rel);
    if (!existsSync(dir) || depth > 3) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r, depth + 1);
      else if (/\.mp4$/i.test(e.name)) { const st = statSync(join(root, r)); found.push({ path: r, mb: Math.round(st.size / 1e5) / 10, at: st.mtime.toISOString().slice(0, 10) }); }
    }
  };
  for (const d of ['local/video', 'local/cf035', 'local/cf03', 'local/cf04']) walk(d, 0);
  return found.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
}
