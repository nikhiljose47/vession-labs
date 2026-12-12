// CF03.5 reusable quality profiles: a scene type improved once, pinned by version, adopted by other productions only on opt-in.
// Private authoring knowledge (git-ignored local/cf035/profiles); it is not model training and ships nowhere. Approval is a human act:
// this module records a draft and a review state; `approveProfile` is called only from a person's explicit click in the Create page.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRAMINGS, MOVES, applyEdit, clone, digestOf } from './cf035-core.mjs';

export const PROFILE_KINDS = ['environment', 'look', 'character', 'shot', 'audio', 'layout'];
/** Typed parameters a profile may carry, each with the scene/shot field that consumes it. Nothing else is accepted. */
export const PROFILE_PARAMS = {
  look: { scope: 'scene', field: 'scene.look', check: (v) => typeof v === 'string' && v.length <= 40 },
  ambience: { scope: 'scene', field: 'scene.ambience', check: (v) => typeof v === 'string' && v.length <= 80 },
  time: { scope: 'scene', field: 'scene.time', check: (v) => typeof v === 'string' && v.length <= 40 },
  weather: { scope: 'scene', field: 'scene.weather', check: (v) => typeof v === 'string' && v.length <= 40 },
  exposure: { scope: 'shot', field: 'shot.exposure', check: (v) => typeof v === 'number' && v >= -2 && v <= 2 },
  // environment fields read by the compiler/exporter (see cf035-compile): ground and depth treatment
  vegetationDensity: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0 && v <= 1 },
  vegetationIrregularity: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0 && v <= 1 },
  shadowSoftness: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0 && v <= 1 },
  pathReadability: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0 && v <= 1 },
  // F04F: camera and lighting. framing/move are applied to every shot of the pinned scene through the existing shot edits and read by the compiler
  // (cameraFor); keyLightIntensity is written into the courtyard picture profile (surfaces.json key light) that the exporter renders with.
  framing: { scope: 'shot', field: 'shot.framing', check: (v) => FRAMINGS.includes(v) },
  move: { scope: 'shot', field: 'shot.move', check: (v) => MOVES.includes(v) },
  keyLightIntensity: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0.5 && v <= 4 },
  characterClearance: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0.3 && v <= 3 },
  cameraSideClearance: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0.3 && v <= 4 },
  foregroundScaleCap: { scope: 'world', check: (v) => typeof v === 'number' && v >= 0.2 && v <= 1.5 },
  // F04F routing of the CF04 scene controls (read by cf04-lower through the existing scene edits; street door, parcel flaps, curved arrival, bed level)
  door: { scope: 'scene', field: 'scene.door', check: (v) => v === 'opens' || v === 'closed' },
  doorAngle: { scope: 'scene', field: 'scene.doorAngle', check: (v) => typeof v === 'number' && v >= 10 && v <= 110 },
  parcelOpens: { scope: 'scene', field: 'scene.parcelOpens', check: (v) => v === 'yes' || v === 'no' },
  walkCurve: { scope: 'scene', field: 'scene.walkCurve', check: (v) => typeof v === 'number' && v >= 0 && v <= 1.5 },
  ambienceDb: { scope: 'scene', field: 'scene.ambienceDb', check: (v) => typeof v === 'number' && v >= -12 && v <= 6 },
};
const dir = (base) => join(base, 'local', 'cf035', 'profiles');
const file = (base, id) => join(dir(base), `${id}.json`);

export const listProfiles = (base) => (existsSync(dir(base)) ? readdirSync(dir(base)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir(base), f), 'utf8'))) : []);
export const getProfile = (base, id) => (existsSync(file(base, id)) ? JSON.parse(readFileSync(file(base, id), 'utf8')) : null);
const save = (base, p) => { mkdirSync(dir(base), { recursive: true }); writeFileSync(file(base, p.id), JSON.stringify(p, null, 1)); return p; };

export function checkParams(params) {
  const bad = [];
  for (const [k, v] of Object.entries(params ?? {})) if (!PROFILE_PARAMS[k]) bad.push(`"${k}" is not a profile parameter`); else if (!PROFILE_PARAMS[k].check(v)) bad.push(`"${k}" has an invalid value`);
  return bad;
}

/** Create a profile (version 1) or a new DRAFT version of one. Old versions are kept unchanged and keep reproducing the original. */
export function draftProfile(base, { id, kind, tags = [], applies = {}, params, note = '', provenance = 'authored in Create' }) {
  if (!/^[a-z][a-z0-9-]{0,38}$/.test(id)) return { ok: false, reason: 'Profile id must be a lowercase id.' };
  if (!PROFILE_KINDS.includes(kind)) return { ok: false, reason: `kind must be one of ${PROFILE_KINDS.join(', ')}.` };
  const bad = checkParams(params);
  if (bad.length || !Object.keys(params ?? {}).length) return { ok: false, reason: bad.join('; ') || 'At least one parameter is required.' };
  const cur = getProfile(base, id) ?? { id, kind, versions: [] };
  const v = { version: cur.versions.length + 1, params: clone(params), tags, applies, note: String(note).slice(0, 300), provenance, review: 'draft', createdAt: new Date().toISOString(), evidence: [] };
  v.digest = digestOf({ params: v.params, applies: v.applies, kind });
  cur.versions.push(v);
  return { ok: true, profile: save(base, cur), version: v };
}
export function attachEvidence(base, id, version, evidence) {
  const p = getProfile(base, id); const v = p?.versions.find((x) => x.version === version);
  if (!v) return { ok: false, reason: 'Unknown profile version.' };
  v.evidence.push({ ...evidence, at: new Date().toISOString() });
  return { ok: true, profile: save(base, p) };
}
/** Human review gate. Only a person's click may call this; a draft is never retrieved for new productions. */
export function reviewProfile(base, id, version, state, by) {
  if (!['approved', 'rejected', 'draft'].includes(state)) return { ok: false, reason: 'state must be approved, rejected or draft.' };
  const p = getProfile(base, id); const v = p?.versions.find((x) => x.version === version);
  if (!v) return { ok: false, reason: 'Unknown profile version.' };
  if (state === 'approved' && !v.evidence.length) return { ok: false, reason: 'Attach before/after evidence before approving.' };
  v.review = state; v.reviewedBy = String(by).slice(0, 60); v.reviewedAt = new Date().toISOString();
  return { ok: true, profile: save(base, p) };
}
/** Workshop V1 projection: an IntelService record that a reviewer approved becomes an APPROVED profile version here, traceable to the
 *  source key, revision and digest. Idempotent: the same source revision and digest returns the existing version, never a duplicate.
 *  It mints no approval: the caller passes the store's approval facts; this module only refuses what the compiler cannot consume. */
export function projectApproved(base, { id, kind, applies = {}, params, source, approvedBy, approvedAt, note = '' }) {
  if (!source?.key || !source?.digest || !Number.isInteger(source?.revision)) return { ok: false, reason: 'A projection needs the source key, revision and digest.' };
  const cur = getProfile(base, id);
  const same = cur?.versions.find((v) => v.source?.key === source.key && v.source?.digest === source.digest);
  if (same) return { ok: true, profile: cur, version: same, existing: true };
  const r = draftProfile(base, { id, kind, applies, params, note, provenance: `workshop ${source.key}` });
  if (!r.ok) return r;
  const p = getProfile(base, id), v = p.versions.at(-1);
  Object.assign(v, { review: 'approved', reviewedBy: `workshop review: ${String(approvedBy).slice(0, 60)}`, reviewedAt: approvedAt, source: { key: source.key, revision: source.revision, digest: source.digest, tenant: source.tenant ?? 'vession' } });
  v.evidence.push({ kind: 'workshop-record', text: `approved in Workshop review, record ${source.key}`, files: [], at: new Date().toISOString() });
  return { ok: true, profile: save(base, p), version: v, existing: false };
}

/** Approved versions only, newest last; what a new production may retrieve. */
export const eligible = (base, kind) => listProfiles(base).filter((p) => !kind || p.kind === kind).map((p) => ({ ...p, versions: p.versions.filter((v) => v.review === 'approved') })).filter((p) => p.versions.length);

/** Pin a version in a production (never silently moved). Applies its scene/shot parameters; world parameters are read at compile time. */
export function pinProfile(base, d, { id, version, sceneIds }) {
  const p = getProfile(base, id); const v = p?.versions.find((x) => x.version === version);
  if (!v) return { ok: false, reason: 'Unknown profile version.' };
  if (v.review !== 'approved' && v.review !== 'draft') return { ok: false, reason: 'A rejected version cannot be used.' };
  let next = clone(d); const changes = [];
  for (const sid of sceneIds) {
    const s = next.scenes.find((x) => x.id === sid);
    if (!s) return { ok: false, reason: `Unknown scene ${sid}.` };
    if (v.applies.world && s.world !== v.applies.world) return { ok: false, reason: `Scene ${sid} is in world "${s.world}"; this profile applies to "${v.applies.world}".` };
    for (const [k, val] of Object.entries(v.params)) {
      const def = PROFILE_PARAMS[k];
      if (def.scope === 'scene') { const r = applyEdit(next, { field: def.field, target: sid, value: val }); if (!r.ok) return { ok: false, reason: `${sid}: ${r.reason}` }; next = r.next; changes.push({ scene: sid, field: k, after: val }); }
      else if (def.scope === 'shot') for (const h of s.shots) { const r = applyEdit(next, { field: def.field, target: h.id, value: val }); if (!r.ok) return { ok: false, reason: `${h.id}: ${r.reason}` }; next = r.next; changes.push({ shot: h.id, field: k, after: val }); }
      else { (next.scenes.find((x) => x.id === sid).worldParams ??= {})[k] = val; changes.push({ scene: sid, field: k, after: val }); }
    }
    next.scenes.find((x) => x.id === sid).profile = { id, version, digest: v.digest };
  }
  next.profiles = { ...next.profiles, [id]: { version, digest: v.digest, scenes: sceneIds } };
  return { ok: true, next, changes, review: v.review, note: v.review === 'draft' ? 'Draft version: usable in this production for comparison only; it is not retrievable by other productions until approved.' : '' };
}
