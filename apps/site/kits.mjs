// Private channel kits and saved templates kept in this browser, and the file format for sharing a template.
// An imported file is untrusted: bounded, allow-listed key by key, and never merged over an existing record.
import { sanitizeBrand, sanitizeShape } from './project.mjs';
import { ASSETS } from './recipes.mjs';
import { LOOKS, findTemplate } from './registry.mjs';
import { CONTRACT, compositionFromProject, resolveComposition } from './templates.mjs';

export const SHARE_FORMAT = 'vession.template';
export const SHARE_LIMITS = Object.freeze({ bytes: 64_000, depth: 7, string: 300, records: 40 });
export const newRecordId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function listStore(storage, key, clean) {
  const read = () => { try { return JSON.parse(storage.getItem(key) ?? '[]').map(clean).filter(Boolean); } catch { return []; } };
  const write = (list) => { try { storage.setItem(key, JSON.stringify(list)); return ''; } catch { return 'This browser did not allow saving.'; } };
  return {
    list: read,
    get: (id) => read().find((r) => r.id === id) ?? null,
    /** Saving an existing id keeps projects as they are: they hold their own copy. */
    save(record) {
      const list = read(); const at = list.findIndex((r) => r.id === record.id);
      if (at < 0 && list.length >= SHARE_LIMITS.records) return 'The list is full. Delete one to save another.';
      if (at < 0) list.unshift(record); else list[at] = record;
      return write(list);
    },
    remove: (id) => write(read().filter((r) => r.id !== id)),
  };
}

const cleanTemplate = (c) => (c?.contract === CONTRACT && findTemplate(c.templateId) && typeof c.id === 'string'
  ? { contract: CONTRACT, kind: 'saved', id: c.id.slice(0, 64), version: Number(c.version) || 1, title: String(c.title ?? '').slice(0, 80), description: String(c.description ?? '').slice(0, 200), templateId: c.templateId, themeId: String(c.themeId), aspect: String(c.aspect), accent: /^#[0-9a-f]{6}$/i.test(c.accent ?? '') ? c.accent : null, shape: sanitizeShape(c.shape), digest: String(c.digest ?? '').slice(0, 64), kitId: String(c.kitId ?? '').slice(0, 64) }
  : null);

export const templateStore = (storage) => listStore(storage, 'vession.create.templates.v1', cleanTemplate);
export const kitStore = (storage) => listStore(storage, 'vession.create.brandkits.v1', sanitizeBrand);

/** Save the project's arrangement. Saving over a template of the same name makes its next version. */
export function saveTemplate(store, project, { title, description }) {
  const before = store.list().find((c) => c.title === title.trim().slice(0, 80));
  const record = { ...compositionFromProject(project, { id: before?.id ?? newRecordId('t'), title: title.trim(), description, version: before ? before.version + 1 : 1 }), kitId: project.brand?.id ?? '' };
  return { error: store.save(record), record };
}

const sha256 = async (text) => [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new globalThis.TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const bodyOf = (c, kit) => ({
  contract: CONTRACT, id: c.id, version: c.version, title: c.title, description: c.description, templateId: c.templateId, themeId: c.themeId, aspect: c.aspect, accent: c.accent,
  shape: sanitizeShape(c.shape), ...(kit ? { kit: { name: kit.name, accent: kit.accent, background: kit.background, ink: kit.ink, cta: kit.cta } } : {}),
});

/** The shared file is built from an allow list; nothing else of a project or kit can reach it. */
export async function exportTemplate(composition, { kit = null } = {}) {
  const body = bodyOf(composition, kit);
  const used = [...new Set(body.shape.flatMap((e) => Object.values(e.picks)))].filter((id) => ASSETS[id]);
  const dependencies = used.map((id) => ({ id, sha: ASSETS[id].sha ?? '', credit: ASSETS[id].credit ?? 'Original Vession vector art' }));
  const look = LOOKS.find((l) => l.id === body.themeId);
  const text = `${JSON.stringify({ format: SHARE_FORMAT, formatVersion: 1, template: body, requires: { goal: body.templateId, look: body.themeId, lookVersion: look?.version ?? 1, pictures: dependencies }, digest: await sha256(JSON.stringify(body)) }, null, 1)}\n`;
  const why = hostile(JSON.parse(text));
  if (why) throw new Error(`The template name or description ${why}. Change it and save again.`);
  const included = ['Look, shape and accent colour', `${body.shape.length} scene layout(s) and movements`, `${used.length} library picture reference(s) (IDs, not the files)`, ...(kit ? ['Kit name, colours and call to action (no logo)'] : [])];
  return { text, included, excluded: ['Your script, sources and facts', 'Uploaded pictures and logos', 'Chart rows and credits', ...(kit ? [] : ['Your channel kit'])] };
}

const KEYS = {
  file: ['format', 'formatVersion', 'template', 'requires', 'digest'], template: ['contract', 'id', 'version', 'title', 'description', 'templateId', 'themeId', 'aspect', 'accent', 'shape', 'kit'],
  entry: ['block', 'layout', 'adjust', 'cast', 'motion', 'picks', 'dataKind'], kit: ['name', 'accent', 'background', 'ink', 'cta'], requires: ['goal', 'look', 'lookVersion', 'pictures'], picture: ['id', 'sha', 'credit'],
  adjust: ['background', 'midground', 'subject', 'foreground', 'overlay'], picks: ['background', 'midground', 'subject', 'foreground', 'overlay'], layer: ['dx', 'dy', 'scale', 'hidden'], cast: ['pose', 'expression'],
};
const only = (value, kind) => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every((k) => KEYS[kind].includes(k));

function hostile(value, depth = 0) {
  if (depth > SHARE_LIMITS.depth) return 'is nested too deeply';
  if (typeof value === 'string') return value.length > SHARE_LIMITS.string ? 'has text that is too long' : /<|>|[a-z]+:\/\/|\\|\.\.\/|data:|javascript:/i.test(value) ? 'contains markup, a link or a file path' : '';
  if (typeof value === 'number') return Number.isFinite(value) ? '' : 'has an invalid number';
  if (!value || typeof value !== 'object') return '';
  if (Object.keys(value).length > 60) return 'has too many entries';
  for (const [k, v] of Object.entries(value)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return 'contains a forbidden key';
    const why = hostile(v, depth + 1);
    if (why) return why;
  }
  return '';
}

/** Check a shared file. Nothing is stored here: the caller shows the result and saves only if the user confirms. */
export async function importTemplate(text, existing = []) {
  const fail = (...diagnostics) => ({ ok: false, diagnostics });
  if (String(text).length > SHARE_LIMITS.bytes) return fail('The file is too large to be a Vession template.');
  let file;
  try { file = JSON.parse(String(text)); } catch { return fail('The file is not valid JSON.'); }
  const why = hostile(file);
  if (why) return fail(`The file ${why}.`);
  const t = file?.template; const need = file?.requires;
  if (!only(file, 'file') || file.format !== SHARE_FORMAT || !only(t, 'template') || !only(need, 'requires')) return fail('This is not a Vession template file, or it has unknown fields.');
  if (file.formatVersion !== 1 || t.contract !== CONTRACT) return fail('This template needs a different version of Vession.');
  const shapeOk = Array.isArray(t.shape) && t.shape.length <= 12 && t.shape.every((e) => only(e, 'entry') && only(e.adjust ?? {}, 'adjust') && Object.values(e.adjust ?? {}).every((a) => only(a, 'layer')) && only(e.picks ?? {}, 'picks') && only(e.cast ?? {}, 'cast'));
  if (!shapeOk || (t.kit && !only(t.kit, 'kit')) || !Array.isArray(need.pictures) || !need.pictures.every((p) => only(p, 'picture'))) return fail('The file has unknown or malformed fields.');
  if (typeof file.digest !== 'string' || file.digest !== await sha256(JSON.stringify(t.kit ? { ...bodyOf(t, null), kit: t.kit } : bodyOf(t, null)))) return fail('The file was changed after it was exported (checksum does not match).');
  const stale = need.pictures.filter((p) => ASSETS[p.id] && (ASSETS[p.id].sha ?? '') !== p.sha).map((p) => `The picture “${p.id}” here differs from the one the template was made with.`);
  const checked = resolveComposition({ ...t, shape: t.shape });
  if (!checked.ok || stale.length) return fail(...stale, ...checked.diagnostics);
  const same = existing.find((c) => c.digest === file.digest);
  const taken = existing.some((c) => c.id === t.id);
  const record = cleanTemplate({ ...t, id: same?.id ?? (taken || !/^[A-Za-z0-9_-]{1,64}$/.test(t.id) ? newRecordId('t') : t.id), digest: file.digest });
  const kit = t.kit ? sanitizeBrand({ ...t.kit, id: newRecordId('k'), revision: 1 }) : null;
  return { ok: true, record, kit, already: Boolean(same), required: checked.requiredInputs, credits: [...new Set(need.pictures.map((p) => p.credit))], diagnostics: [] };
}
