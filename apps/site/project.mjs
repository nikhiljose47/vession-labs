// The video project and scene records shared by the Create steps, the storyboard, the visual recipes and export.
// Pure data: no DOM, no network, no storage. This is private authoring state, never a lesson or wire format.
// All text is untrusted and stays plain text.
import { findTemplate, resolveSelection } from './registry.mjs';
import { sanitizeShots } from './shots.mjs';

export const PROJECT_LIMITS = Object.freeze({ script: 20_000, blocks: 200, scenes: 60, layers: 10, sources: 20_000, text: 300, minSceneMs: 2000, maxSceneMs: 30_000, maxTotalMs: 300_000 });
export const LAYER_ROLES = Object.freeze(['background', 'midground', 'subject', 'foreground', 'overlay']);
export const DETAIL_FIELDS = Object.freeze(['audience', 'objective', 'offer', 'cta']);
export const MOTIONS = Object.freeze(['none', 'enter', 'drift', 'reveal', 'highlight', 'draw', 'camera-push', 'pan', 'still', 'bob']);

/* eslint-disable-next-line no-control-regex */
const clean = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, n);
const slug = (v, fallback) => (/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(String(v ?? '')) ? String(v) : fallback);
const clamp = (v, lo, hi, fallback) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : fallback);
const array = (v) => (Array.isArray(v) ? v : []);

/** Sentence and paragraph blocks. Joined back together they equal the script exactly. */
export function splitScript(script) {
  const parts = String(script ?? '').split(/(?<=[.!?।]\s|\n)/).filter((p) => p !== '');
  const blocks = [];
  for (const part of parts) {
    if (blocks.length && (!part.trim() || blocks.length === PROJECT_LIMITS.blocks)) blocks[blocks.length - 1].text += part;
    else blocks.push({ id: `b${blocks.length + 1}`, text: part });
  }
  return blocks;
}

/** Re-split an edited script, keeping the id (and first wording) of every block that did not move or change. */
export function reblock(script, previous = []) {
  const old = array(previous).map((b) => ({ id: slug(b?.id, null), text: clean(b?.text, PROJECT_LIMITS.script), original: clean(b?.original, PROJECT_LIMITS.script) })).filter((b) => b.id);
  const next = splitScript(script);
  const taken = new Set();
  const match = next.map((n, i) => {
    const hit = (old[i]?.text === n.text && !taken.has(old[i].id)) ? old[i] : old.find((o) => o.text === n.text && !taken.has(o.id));
    if (hit) taken.add(hit.id);
    return hit ?? null;
  });
  let serial = old.reduce((m, o) => Math.max(m, Number(o.id.slice(1)) || 0), 0);
  return next.map((n, i) => {
    const hit = match[i] ?? (old.length === next.length && old[i] && !taken.has(old[i].id) ? old[i] : null);
    if (hit) taken.add(hit.id);
    return { id: hit?.id ?? `b${serial += 1}`, text: n.text, original: hit?.original || n.text };
  });
}

/** The script the blocks spell out. Blocks that already match are kept as they are. */
function blocksFor(script, blocks) {
  const kept = array(blocks).slice(0, PROJECT_LIMITS.blocks);
  const valid = kept.length > 0 && kept.every((b) => slug(b?.id, null) && typeof b.text === 'string') && kept.map((b) => b.text).join('') === script;
  return valid ? kept.map((b) => ({ id: b.id, text: b.text, original: clean(b.original, PROJECT_LIMITS.script) || b.text })) : reblock(script, blocks);
}

/** Display title: the author's own, else the first line of the script. */
export const titleOf = (project) => project.title || project.script.trim().split('\n')[0].slice(0, 70) || 'Untitled video';

/** A reading-time estimate (about 150 words a minute), not a promise that narration will fit. */
export function estimateMs(text) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
  return clamp(words * 400 + 600, PROJECT_LIMITS.minSceneMs, PROJECT_LIMITS.maxSceneMs, PROJECT_LIMITS.minSceneMs);
}

/** Move (percent of the frame), size (percent) and visibility of one picture layer. */
function sanitizeAdjust(input) {
  const out = {};
  for (const role of LAYER_ROLES) {
    const a = input?.[role];
    if (a) out[role] = { dx: clamp(a.dx, -50, 50, 0), dy: clamp(a.dy, -50, 50, 0), scale: clamp(a.scale, 30, 200, 100), hidden: a.hidden === true };
  }
  return out;
}

const sanitizeData = (d) => (['line', 'bar', 'timeline', 'map'].includes(d?.kind)
  ? { kind: d.kind, title: clean(d.title, 90), unit: clean(d.unit, 30), source: clean(d.source, 160), text: clean(d.text, 2000), route: d.route === true }
  : null);

/** An uploaded picture, referred to by content hash only. */
const sanitizePhoto = (p) => (/^[0-9a-f]{64}$/.test(p?.sha ?? '') && ['image/png', 'image/jpeg'].includes(p.mime)
  ? { sha: p.sha, mime: p.mime, size: clamp(p.size, 1, 8_000_000, 1), w: clamp(p.w, 1, 4096, 1), h: clamp(p.h, 1, 4096, 1), credit: clean(p.credit, 160) }
  : null);

const OWNABLE = ['layout', 'motion', 'pictures', 'adjust', 'data', 'cast'];
const HEX = /^#[0-9a-f]{6}$/i;

/** One reusable setting per scene position. No words, facts or uploads can be stored in it. */
export function sanitizeShape(input) {
  return array(input).slice(0, PROJECT_LIMITS.scenes).map((e) => ({
    block: slug(e?.block, ''),
    layout: ['left', 'right', 'center'].includes(e?.layout) ? e.layout : 'auto',
    adjust: sanitizeAdjust(e?.adjust),
    cast: { pose: slug(e?.cast?.pose, 'stand'), expression: slug(e?.cast?.expression, 'neutral') },
    motion: MOTIONS.includes(e?.motion) && e.motion !== 'none' ? e.motion : '',
    picks: Object.fromEntries(LAYER_ROLES.map((r) => [r, slug(e?.picks?.[r], null)]).filter(([, id]) => id && id !== 'photo')),
    dataKind: ['line', 'bar', 'timeline', 'map'].includes(e?.dataKind) ? e.dataKind : '',
  }));
}

/** A channel kit. A project keeps its own copy, so editing the kit never changes an old video. */
export function sanitizeBrand(k) {
  if (!k || typeof k !== 'object' || !slug(k.id, null)) return null;
  const colour = (v) => (HEX.test(v ?? '') ? v.toUpperCase() : null);
  return {
    id: k.id, revision: clamp(k.revision, 1, 1e6, 1), name: clean(k.name, 60), cta: clean(k.cta, 28),
    accent: colour(k.accent), background: colour(k.background), ink: colour(k.ink),
    logo: sanitizePhoto(k.logo),
  };
}

export function sanitizeScene(input, index) {
  const s = input && typeof input === 'object' ? input : {};
  return {
    id: slug(s.id, `sc${index + 1}`),
    blockIds: array(s.blockIds).map((b) => slug(b, null)).filter(Boolean).slice(0, PROJECT_LIMITS.blocks),
    recipeId: slug(s.recipeId, 'beat'),
    // True while the headline or length still comes from the script, so a script edit can refresh it.
    autoText: s.autoText === true,
    autoTime: s.autoTime === true,
    layout: ['left', 'right', 'center'].includes(s.layout) ? s.layout : 'auto',
    durationMs: clamp(s.durationMs, PROJECT_LIMITS.minSceneMs, PROJECT_LIMITS.maxSceneMs, 5000),
    onScreenText: clean(s.onScreenText, PROJECT_LIMITS.text),
    visualNote: clean(s.visualNote, PROJECT_LIMITS.text),
    adjust: sanitizeAdjust(s.adjust),
    cast: { pose: slug(s.cast?.pose, 'stand'), expression: slug(s.cast?.expression, 'neutral') },
    data: sanitizeData(s.data),
    block: slug(s.block, ''),
    // Camera shots, only when the author or an accepted plan chose them.
    ...(sanitizeShots(s.shots).length ? { shots: sanitizeShots(s.shots) } : {}),
    // What the author changed by hand; a new template or layout leaves these alone.
    own: OWNABLE.filter((k) => array(s.own).includes(k)),
    // Boxes are in thousandths of the frame, so one scene can be laid out again for another aspect.
    layers: array(s.layers).slice(0, PROJECT_LIMITS.layers).map((l) => ({
      role: LAYER_ROLES.includes(l?.role) ? l.role : 'subject',
      assetId: slug(l?.assetId, null),
      x: clamp(l?.x, -1000, 2000, 0), y: clamp(l?.y, -1000, 2000, 0), w: clamp(l?.w, 1, 2000, 200), h: clamp(l?.h, 1, 2000, 200),
      motion: MOTIONS.includes(l?.motion) ? l.motion : 'none',
    })),
  };
}

export function newProject(templateId, id) {
  const template = findTemplate(templateId);
  if (!template) return null;
  return sanitizeProject({ id, templateId });
}

/** Clamp stored or imported state. Unknown template returns null; an incompatible look falls back to the template default. */
export function sanitizeProject(input) {
  const p = input && typeof input === 'object' ? input : {};
  const template = findTemplate(p.templateId);
  if (!template) return null;
  let sel = resolveSelection({ templateId: template.id, themeId: p.themeId, aspect: p.aspect, overrides: p.overrides });
  if (!sel.ok) sel = resolveSelection({ templateId: template.id });
  const script = clean(p.script, PROJECT_LIMITS.script);
  const overrides = {};
  for (const [k, v] of Object.entries(p.overrides ?? {})) if (Object.hasOwn(sel.tokens, k) && sel.tokens[k] === v) overrides[k] = v;
  return {
    v: 1,
    id: slug(p.id, `p${Date.now().toString(36)}`),
    revision: clamp(p.revision, 1, 1e9, 1),
    title: clean(p.title, 120),
    templateId: template.id, templateVersion: template.version,
    themeId: sel.theme.id, themeVersion: sel.theme.version,
    aspect: sel.format.id,
    language: /^[a-z]{2}-[A-Z]{2}$/.test(p.language) ? p.language : 'en-IN',
    scriptKind: p.scriptKind === 'notes' ? 'notes' : 'full',
    originalScript: clean(p.originalScript, PROJECT_LIMITS.script),
    script,
    blocks: blocksFor(script, p.blocks),
    sources: clean(p.sources, PROJECT_LIMITS.sources),
    overrides,
    details: Object.fromEntries(DETAIL_FIELDS.map((k) => [k, clean(p.details?.[k], PROJECT_LIMITS.text)])),
    minutes: clamp(Number(p.minutes) * 60, 15, PROJECT_LIMITS.maxTotalMs / 1000, template.defaults.minutes * 60) / 60,
    photo: sanitizePhoto(p.photo),
    shape: sanitizeShape(p.shape),
    templateRef: slug(p.templateRef?.id, null) ? { id: p.templateRef.id, version: clamp(p.templateRef.version, 1, 1e6, 1), title: clean(p.templateRef.title, 80) } : null,
    brand: sanitizeBrand(p.brand),
    // P01: an accepted typed scene plan (checked and lowered by scenes.mjs when the lesson is built); absent on every older project
    ...(p.scenePlan && typeof p.scenePlan === 'object' && !Array.isArray(p.scenePlan) && JSON.stringify(p.scenePlan).length <= 200_000 ? { scenePlan: JSON.parse(JSON.stringify(p.scenePlan)) } : {}),
    scenes: array(p.scenes).slice(0, PROJECT_LIMITS.scenes).map(sanitizeScene),
    compiled: p.compiled && Number.isInteger(p.compiled.revision) && typeof p.compiled.ref === 'string' ? { ref: p.compiled.ref.slice(0, 120), revision: p.compiled.revision } : null,
  };
}

/** A compile or export belongs to one revision; anything older is outdated and never served as the latest. */
export const isStale = (project) => !project.compiled || project.compiled.revision !== project.revision;
