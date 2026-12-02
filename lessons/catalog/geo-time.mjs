// Authoring-time helper (ADR 0048): a small, explicit dataset -> native `schemaVersion: 1` lesson source.
// Timelines (dated events with ranges and uncertainty) and schematic/equirectangular region maps.
// Emits only existing primitives; no renderer, clock, URL, asset or runtime AI. Nothing here ships.
// Every refusal is a GeoTimeError carrying a list of `path: message` diagnostics.

export const LIMITS = Object.freeze({
  events: 10, regions: 24, polygonPoints: 64, totalPoints: 400, legend: 8, sources: 8,
  labelChars: 28, regionLabelChars: 20, textChars: 240, citationChars: 200, yearMax: 9999,
  uncertaintyYearsMax: 1000, objectives: 6,
});
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const URLISH = /(https?:|ftp:|file:|data:|javascript:|www\.)/i;
const PALETTE = ['blue', 'green', 'orange', 'purple', 'teal', 'red'];
const FILLS = ['#C9DDF5', '#CDE9D6', '#F6DDBF', '#E2D2F0', '#C7E8EA', '#F3CFCF'];

export class GeoTimeError extends Error {
  constructor(diagnostics) {
    super(`dataset refused:\n${diagnostics.join('\n')}`);
    this.name = 'GeoTimeError';
    this.diagnostics = diagnostics;
  }
}

/* ------------------------------------------------------------------ validation helpers */
class Diag {
  constructor() { this.list = []; }
  add(path, msg) { this.list.push(`${path}: ${msg}`); }
  done() { if (this.list.length) throw new GeoTimeError(this.list); }
}
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function keys(d, path, obj, required, optional = []) {
  if (!isObj(obj)) { d.add(path, 'must be an object'); return false; }
  for (const k of required) if (!(k in obj)) d.add(`${path}/${k}`, 'is required');
  for (const k of Object.keys(obj)) if (!required.includes(k) && !optional.includes(k)) d.add(`${path}/${k}`, 'unknown field');
  return true;
}
function str(d, path, v, max, min = 1) {
  if (typeof v !== 'string') { d.add(path, 'must be a string'); return false; }
  if (v.trim().length < min) { d.add(path, `must have at least ${min} visible character(s)`); return false; }
  if (v.length > max) { d.add(path, `is ${v.length} characters; the limit is ${max}`); return false; }
  if (URLISH.test(v)) { d.add(path, 'must not contain a URL or remote scheme (a lesson never carries one)'); return false; }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(v)) { d.add(path, 'must not contain control characters'); return false; }
  return true;
}
const slug = (d, path, v) => { if (typeof v !== 'string' || !SLUG.test(v)) { d.add(path, 'must be a slug [A-Za-z0-9][A-Za-z0-9_-]*, at most 64 characters'); return false; } return true; };

function realDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, da] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, da));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === da;
}

/** Common header: id, title, subject, chapter, classLevel, objectives, fictional, sources. */
function checkCommon(d, ds) {
  slug(d, '/id', ds.id);
  str(d, '/title', ds.title, 80);
  str(d, '/subject', ds.subject, 60);
  str(d, '/chapter', ds.chapter, 80);
  if (!Number.isInteger(ds.classLevel) || ds.classLevel < 1 || ds.classLevel > 20) d.add('/classLevel', 'must be an integer 1..20');
  if (ds.locale !== undefined) str(d, '/locale', ds.locale, 20);
  if (!Array.isArray(ds.objectives) || ds.objectives.length < 1 || ds.objectives.length > LIMITS.objectives) d.add('/objectives', `must list 1..${LIMITS.objectives} strings`);
  else ds.objectives.forEach((o, i) => str(d, `/objectives/${i}`, o, LIMITS.textChars));
  if (typeof ds.fictional !== 'boolean') d.add('/fictional', 'must be true or false (declare whether this is invented test data)');
  const ids = new Set();
  if (!Array.isArray(ds.sources) || ds.sources.length < 1 || ds.sources.length > LIMITS.sources) { d.add('/sources', `must list 1..${LIMITS.sources} sources (provenance is mandatory)`); return ids; }
  ds.sources.forEach((s, i) => {
    const p = `/sources/${i}`;
    if (!keys(d, p, s, ['id', 'kind', 'citation', 'license'], ['retrieved'])) return;
    if (slug(d, `${p}/id`, s.id)) { if (ids.has(s.id)) d.add(`${p}/id`, `duplicate source id "${s.id}"`); ids.add(s.id); }
    if (!['published', 'owner-provided', 'fictional'].includes(s.kind)) d.add(`${p}/kind`, 'must be "published", "owner-provided" or "fictional"');
    str(d, `${p}/citation`, s.citation, LIMITS.citationChars, 10);
    str(d, `${p}/license`, s.license, 80, 3);
    if (s.kind === 'published') {
      if (typeof s.retrieved !== 'string' || !realDate(s.retrieved)) d.add(`${p}/retrieved`, 'a published source needs the real calendar date it was consulted, YYYY-MM-DD');
    } else if (s.retrieved !== undefined && !(typeof s.retrieved === 'string' && realDate(s.retrieved))) d.add(`${p}/retrieved`, 'must be a real YYYY-MM-DD date');
    if (ds.fictional === true && s.kind !== 'fictional') d.add(`${p}/kind`, 'fictional datasets may only cite sources of kind "fictional"');
    if (ds.fictional === false && s.kind === 'fictional') d.add(`${p}/kind`, 'a non-fictional dataset may not cite a "fictional" source');
  });
  return ids;
}

/* ------------------------------------------------------------------ timeline */
function toAstro({ year, era }) { return era === 'BCE' ? 1 - year : year; }
const fmtYear = (a) => (a >= 1 ? `${a} CE` : `${1 - a} BCE`);
function checkDate(d, p, v) {
  if (!keys(d, p, v, ['year', 'era'])) return null;
  let ok = true;
  if (!Number.isInteger(v.year) || v.year < 1 || v.year > LIMITS.yearMax) { d.add(`${p}/year`, `must be an integer 1..${LIMITS.yearMax} (there is no year 0; 1 BCE is followed by 1 CE)`); ok = false; }
  if (v.era !== 'CE' && v.era !== 'BCE') { d.add(`${p}/era`, 'must be "CE" or "BCE"'); ok = false; }
  return ok ? toAstro(v) : null;
}
/** Short date text, e.g. "c. 1200-1250 CE +-30". Same era prefix is shared. */
function dateText(s, e, us, ue) {
  const approx = us > 0 || ue > 0;
  const range = s === e ? fmtYear(s) : (s >= 1) === (e >= 1) ? `${(s >= 1 ? s : 1 - s)}–${fmtYear(e)}` : `${fmtYear(s)}–${fmtYear(e)}`;
  const unc = approx ? ` ±${Math.max(us, ue)}` : '';
  return `${approx ? 'c. ' : ''}${range}${unc}`;
}
function niceTicks(lo, hi, maxTicks) {
  const span = hi - lo;
  for (const step of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000]) {
    const first = Math.ceil(lo / step) * step; const out = [];
    for (let v = first; v <= hi; v += step) out.push(v);
    if (out.length <= maxTicks && out.length >= 2) return out;
    if (span / step < 2) break;
  }
  return [lo, hi];
}

export function validateTimeline(ds) {
  const d = new Diag();
  if (!keys(d, '', ds, ['kind', 'id', 'title', 'subject', 'chapter', 'classLevel', 'objectives', 'fictional', 'sources', 'axis', 'events'], ['locale'])) d.done();
  if (ds.kind !== 'timeline') d.add('/kind', 'must be "timeline"');
  const srcIds = checkCommon(d, ds);
  let lo = null, hi = null;
  if (keys(d, '/axis', ds.axis, ['start', 'end'])) {
    lo = checkDate(d, '/axis/start', ds.axis.start); hi = checkDate(d, '/axis/end', ds.axis.end);
    if (lo !== null && hi !== null && hi - lo < 1) d.add('/axis', 'end must be after start');
  }
  const evIds = new Set(); const norm = [];
  if (!Array.isArray(ds.events) || ds.events.length < 1 || ds.events.length > LIMITS.events) d.add('/events', `must list 1..${LIMITS.events} events`);
  else ds.events.forEach((ev, i) => {
    const p = `/events/${i}`;
    if (!keys(d, p, ev, ['id', 'label', 'start', 'source'], ['end', 'startUncertaintyYears', 'endUncertaintyYears', 'note'])) return;
    if (slug(d, `${p}/id`, ev.id)) { if (evIds.has(ev.id)) d.add(`${p}/id`, `duplicate event id "${ev.id}"`); evIds.add(ev.id); }
    str(d, `${p}/label`, ev.label, LIMITS.labelChars);
    if (ev.note !== undefined) str(d, `${p}/note`, ev.note, LIMITS.textChars);
    if (typeof ev.source !== 'string' || !srcIds.has(ev.source)) d.add(`${p}/source`, `must name a declared source id (got ${JSON.stringify(ev.source)})`);
    const s = checkDate(d, `${p}/start`, ev.start);
    const e = ev.end === undefined ? s : checkDate(d, `${p}/end`, ev.end);
    const unc = (k) => {
      const v = ev[k];
      if (v === undefined) return 0;
      if (!Number.isInteger(v) || v < 0 || v > LIMITS.uncertaintyYearsMax) { d.add(`${p}/${k}`, `must be an integer 0..${LIMITS.uncertaintyYearsMax} (years)`); return 0; }
      return v;
    };
    const us = unc('startUncertaintyYears'); let ue = unc('endUncertaintyYears');
    if (s === null || e === null) return;
    if (s === e && ev.end === undefined && ue === 0) ue = us; // a point date is uncertain on both sides ("±")
    if (e < s) d.add(`${p}/end`, 'must not be before start');
    if (lo !== null && hi !== null && (s - us < lo || e + ue > hi)) d.add(p, `the event with its uncertainty (${fmtYear(s - us)} to ${fmtYear(e + ue)}) does not fit the axis (${fmtYear(lo)} to ${fmtYear(hi)})`);
    const text = `${ev.label} · ${dateText(s, e, us, ue)}`;
    if (text.length * 15.6 > 880) d.add(`${p}/label`, `label plus date (${text.length} characters) would not fit one line; shorten the label`);
    norm.push({ ...ev, s, e, us, ue, text, dates: dateText(s, e, us, ue) });
  });
  d.done();
  return { lo, hi, events: norm };
}

const W = 1000, H = 750;
const LABEL = { fontSize: [1, 26] };
const ad = (tick, id, kind, geom, style, extra = {}) => ({ tick, op: 'ADD', id, kind, geom, ...(style ? { style } : {}), ...extra });
const rv = (tick, id, duration = 8, mode = 2) => ({ tick, op: 'REVEAL', id, duration, mode });
const setText = (tick, id, text) => ({ tick, op: 'SET_TEXT', id, text });
const sourceLine = (s) => `${s.id}: ${s.citation} [licence: ${s.license}${s.retrieved ? `; consulted ${s.retrieved}` : ''}; ${s.kind}]`;

function wrapLesson(ds, locale, scenes, extraRefs) {
  for (const sc of scenes) sc.events.sort((a, b) => a.tick - b.tick);
  return {
    schemaVersion: 1,
    metadata: {
      lessonId: ds.id, revision: 1, title: ds.fictional ? `[FICTIONAL TEST DATA] ${ds.title}` : ds.title,
      locale: locale ?? 'en-IN', classLevel: ds.classLevel, subject: ds.subject, chapter: ds.chapter, division: 'A',
      objectives: ds.objectives,
      sourceRefs: [...ds.sources.map(sourceLine), ...extraRefs], layout: 0,
    },
    main: scenes.map((s) => s.id), scenes, questions: [], assets: [], simulations: [], narration: [],
  };
}
const REVIEW_REF = 'Review status: NOT REVIEWED (subject expert, licensing and geopolitical review are human gates).';
const banner = (ds, s) => (ds.fictional ? `[FICTIONAL TEST DATA] ${s}` : s);

function sourcesScene(ds, id, limits, tick0 = 0) {
  const ev = [
    ad(tick0, 'src-text', 'reflowText', [2, 0, ds.sources.map(sourceLine).join(' · ')]),
    ad(tick0, 'limits-text', 'reflowText', [3, 0, limits]),
    ad(tick0, 'cap', 'reflowText', [4, 0, ds.fictional ? 'This data is invented to test the tool. It is not history or geography.' : 'Check every date and boundary against the cited sources. This lesson has not been reviewed.']),
  ];
  return { id, title: banner(ds, 'Sources and limits'), durationTicks: 80, events: ev };
}

export function buildTimelineLesson(ds) {
  const { lo, hi, events } = validateTimeline(ds);
  const X0 = 60, X1 = 940;
  const xOf = (a) => Math.round(X0 + ((a - lo) / (hi - lo)) * (X1 - X0));
  const ticks = niceTicks(lo, hi, 6);
  const laneTop = 150; const pitch = Math.min(60, Math.floor(560 / events.length));
  const ev = [];
  ev.push(ad(0, 'cap', 'reflowText', [4, 0, `Timeline from ${fmtYear(lo)} to ${fmtYear(hi)}. Solid bars are the dated span; dashed whiskers and the “c.” mark show uncertainty.`]));
  ev.push(ad(0, 'axis', 'line', [X0, 110, X1, 110], { width: 3 })); ev.push(rv(0, 'axis', 10, 0));
  ticks.forEach((t, i) => {
    ev.push(ad(5, `tick-${i}`, 'line', [xOf(t), 102, xOf(t), 118], { width: 3 }));
    ev.push(ad(5, `tick-label-${i}`, 'diagramText', [xOf(t), 84, fmtYear(t), 1], { fontSize: [1, 24] }));
  });
  let t = 40; const dur = 40; const items = [];
  events.forEach((e, i) => {
    const y = laneTop + i * pitch; const id = e.id;
    const x1 = xOf(e.s), x2 = xOf(e.e);
    const lbl = Math.min(x1, Math.max(X0, X1 - Math.round(e.text.length * 15.6)));
    ev.push(ad(t, `${id}-label`, 'diagramText', [lbl, y, e.text, 0], LABEL)); ev.push(rv(t, `${id}-label`, 6));
    if (x2 === x1 && e.s === e.e) ev.push(ad(t, `${id}-mark`, 'circle', [x1, y + 18, 9], { fill: 'blue', color: 'black', width: 3 }));
    else ev.push(ad(t, `${id}-mark`, 'rect', [x1, y + 10, Math.max(8, x2 - x1), 16, 3], { fill: '#C9DDF5', color: 'black', width: 3 }));
    ev.push(rv(t, `${id}-mark`, 6));
    if (e.us > 0) { ev.push(ad(t, `${id}-unc-start`, 'line', [xOf(e.s - e.us), y + 18, x1, y + 18], { width: 3, dash: [6, 4] })); ev.push(rv(t, `${id}-unc-start`, 6, 0)); }
    if (e.ue > 0) { ev.push(ad(t, `${id}-unc-end`, 'line', [x2, y + 18, xOf(e.e + e.ue), y + 18], { width: 3, dash: [6, 4] })); ev.push(rv(t, `${id}-unc-end`, 6, 0)); }
    ev.push(setText(t, 'cap', `${e.label}: ${e.dates}.${e.note ? ` ${e.note}` : ''} Source: ${e.source}.`));
    items.push(id); t += dur;
  });
  const tl = { id: 'timeline', title: banner(ds, ds.title), durationTicks: t + 30, view: [W, H], events: ev };
  const lim = 'Years only; no months or days. Bars are placed linearly in time. Uncertainty is the author’s stated margin, not a measured error.';
  const lesson = wrapLesson(ds, ds.locale, [tl, sourcesScene(ds, 'sources', lim)], [REVIEW_REF]);
  return { source: lesson, report: { kind: 'timeline', events: events.length, scenes: 2, toScale: 'time axis linear; no spatial geometry' } };
}

/* ------------------------------------------------------------------ map */
function segIntersect(a, b, c, d2) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const o1 = o(a, b, c), o2 = o(a, b, d2), o3 = o(c, d2, a), o4 = o(c, d2, b);
  return o1 !== o2 && o3 !== o4 && o1 * o2 <= 0 && o3 * o4 <= 0 && !(o1 === 0 && o2 === 0);
}
function simplePolygon(pts) {
  const n = pts.length; let area = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    if (segIntersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return `edges ${i} and ${j} cross (self-intersecting)`;
  }
  return Math.abs(area) < 1e-9 ? 'has zero area' : null;
}
/** Label anchor: widest interior span of the horizontal line through the area centroid. */
function labelPoint(pts) {
  const n = pts.length; let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; const k = p[0] * q[1] - q[0] * p[1]; a += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
  cx /= 3 * a; cy /= 3 * a;
  const xs = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    if ((p[1] <= cy) !== (q[1] <= cy)) xs.push(p[0] + ((cy - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
  }
  xs.sort((u, v) => u - v);
  let best = [cx, cx];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > best[1] - best[0] || best[0] === best[1]) best = [xs[i], xs[i + 1]];
  return { x: (best[0] + best[1]) / 2, y: cy, width: best[1] - best[0] };
}
const STATUS_FICTIONAL = ['fictional', 'disputed'];
const STATUS_REAL = ['schematic', 'as-sourced', 'disputed'];

export function validateMap(ds) {
  const d = new Diag();
  if (!keys(d, '', ds, ['kind', 'id', 'title', 'subject', 'chapter', 'classLevel', 'objectives', 'fictional', 'sources', 'projection', 'boundaryPolicy', 'legend', 'regions'], ['locale'])) d.done();
  if (ds.kind !== 'schematic-map') d.add('/kind', 'must be "schematic-map"');
  const srcIds = checkCommon(d, ds);
  const pr = ds.projection; let box = null;
  if (keys(d, '/projection', pr, ['name', 'toScale'], ['bounds'])) {
    if (!['schematic', 'equirectangular'].includes(pr.name)) d.add('/projection/name', 'must be "schematic" (coordinates 0..1000, not geographic) or "equirectangular" (lon/lat degrees)');
    if (pr.toScale !== false) d.add('/projection/toScale', 'must be false: v1 never claims distances or areas are to scale (an equirectangular plate distorts them away from the equator)');
    if (pr.name === 'schematic') { if (pr.bounds !== undefined) d.add('/projection/bounds', 'is only for "equirectangular"'); box = { minX: 0, maxX: 1000, minY: 0, maxY: 1000 }; }
    if (pr.name === 'equirectangular') {
      const b = pr.bounds;
      if (keys(d, '/projection/bounds', b, ['minLon', 'maxLon', 'minLat', 'maxLat'])) {
        const okN = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
        if (!okN(b.minLon, -180, 180) || !okN(b.maxLon, -180, 180) || !(b.maxLon > b.minLon)) d.add('/projection/bounds', 'longitudes must be in -180..180 with maxLon > minLon (no antimeridian wrap in v1)');
        else if (!okN(b.minLat, -90, 90) || !okN(b.maxLat, -90, 90) || !(b.maxLat > b.minLat)) d.add('/projection/bounds', 'latitudes must be in -90..90 with maxLat > minLat');
        else box = { minX: b.minLon, maxX: b.maxLon, minY: b.minLat, maxY: b.maxLat };
      }
    }
  }
  if (keys(d, '/boundaryPolicy', ds.boundaryPolicy, ['statement', 'source'])) {
    str(d, '/boundaryPolicy/statement', ds.boundaryPolicy.statement, LIMITS.textChars, 20);
    if (typeof ds.boundaryPolicy.source !== 'string' || !srcIds.has(ds.boundaryPolicy.source)) d.add('/boundaryPolicy/source', 'must name a declared source id (whose boundaries are being drawn)');
  }
  const cats = new Map();
  if (!Array.isArray(ds.legend) || ds.legend.length < 1 || ds.legend.length > LIMITS.legend) d.add('/legend', `must list 1..${LIMITS.legend} entries`);
  else ds.legend.forEach((l, i) => {
    if (!keys(d, `/legend/${i}`, l, ['category', 'label'])) return;
    if (slug(d, `/legend/${i}/category`, l.category)) { if (cats.has(l.category)) d.add(`/legend/${i}/category`, 'duplicate category'); cats.set(l.category, i); }
    str(d, `/legend/${i}/label`, l.label, LIMITS.regionLabelChars + 8);
  });
  const ids = new Set(); const regions = []; let total = 0; let anyDisputed = false;
  if (!Array.isArray(ds.regions) || ds.regions.length < 1 || ds.regions.length > LIMITS.regions) d.add('/regions', `must list 1..${LIMITS.regions} regions`);
  else ds.regions.forEach((r, i) => {
    const p = `/regions/${i}`;
    if (!keys(d, p, r, ['id', 'label', 'category', 'polygon', 'source', 'boundaryStatus'], ['disputeNote'])) return;
    if (slug(d, `${p}/id`, r.id)) { if (ids.has(r.id)) d.add(`${p}/id`, `duplicate region id "${r.id}"`); ids.add(r.id); }
    str(d, `${p}/label`, r.label, LIMITS.regionLabelChars);
    if (!cats.has(r.category)) d.add(`${p}/category`, `"${r.category}" is not in the legend`);
    if (typeof r.source !== 'string' || !srcIds.has(r.source)) d.add(`${p}/source`, 'must name a declared source id');
    const allowed = ds.fictional === true ? STATUS_FICTIONAL : STATUS_REAL;
    if (!allowed.includes(r.boundaryStatus)) d.add(`${p}/boundaryStatus`, `must be one of ${allowed.join(', ')} for a ${ds.fictional ? 'fictional' : 'real'} dataset (there is no default and no "universally accepted" status)`);
    if (r.boundaryStatus === 'disputed') {
      anyDisputed = true;
      if (r.disputeNote === undefined) d.add(`${p}/disputeNote`, 'a disputed boundary needs a note saying who disputes it and which source’s line is drawn');
    } else if (r.disputeNote !== undefined) d.add(`${p}/disputeNote`, 'only allowed when boundaryStatus is "disputed"');
    if (r.disputeNote !== undefined) str(d, `${p}/disputeNote`, r.disputeNote, LIMITS.textChars, 20);
    if (!Array.isArray(r.polygon) || r.polygon.length < 3 || r.polygon.length > LIMITS.polygonPoints) { d.add(`${p}/polygon`, `must have 3..${LIMITS.polygonPoints} points`); return; }
    total += r.polygon.length;
    let ok = true;
    r.polygon.forEach((pt, j) => {
      if (!Array.isArray(pt) || pt.length !== 2 || !pt.every((n) => typeof n === 'number' && Number.isFinite(n))) { d.add(`${p}/polygon/${j}`, 'must be [x, y] with finite numbers'); ok = false; return; }
      if (box && (pt[0] < box.minX || pt[0] > box.maxX || pt[1] < box.minY || pt[1] > box.maxY)) { d.add(`${p}/polygon/${j}`, `[${pt}] is outside the projection bounds x ${box.minX}..${box.maxX}, y ${box.minY}..${box.maxY}`); ok = false; }
    });
    if (!ok) return;
    const bad = simplePolygon(r.polygon);
    if (bad) { d.add(`${p}/polygon`, bad); return; }
    regions.push(r);
  });
  if (total > LIMITS.totalPoints) d.add('/regions', `${total} polygon points in total; the limit is ${LIMITS.totalPoints}`);
  d.done();
  return { box, regions, cats, anyDisputed };
}

export function buildMapLesson(ds) {
  const { box, regions, anyDisputed } = validateMap(ds);
  const AX = 40, AY = 100, AW = 650, AH = 580;
  const w = box.maxX - box.minX, h = box.maxY - box.minY;
  const s = Math.min(AW / w, AH / h);
  const ox = AX + (AW - w * s) / 2, oy = AY + (AH - h * s) / 2;
  // Equirectangular: latitude grows upwards; the board's y grows downwards.
  const flip = ds.projection.name === 'equirectangular';
  const tx = (x) => Math.round(ox + (x - box.minX) * s);
  const ty = (y) => Math.round(flip ? oy + (box.maxY - y) * s : oy + (y - box.minY) * s);
  const catIndex = new Map(ds.legend.map((l, i) => [l.category, i]));
  const ev = []; const warnings = [];
  ev.push(ad(0, 'cap', 'reflowText', [4, 0, 'Schematic map, not to scale.']));
  ev.push(ad(0, 'scale-note', 'diagramText', [AX, 730, ds.projection.name === 'schematic' ? 'Schematic map – not to scale' : 'Equirectangular plate – not to scale; area and distance distorted', 0], { fontSize: [1, 24] }));
  let t = 10; const dur = 30;
  regions.forEach((r) => {
    const ci = catIndex.get(r.category); const disputed = r.boundaryStatus === 'disputed';
    const pts = r.polygon.map(([x, y]) => [tx(x), ty(y)]);
    const alt = `${r.label}: ${ds.legend[ci].label}${disputed ? ', disputed boundary' : ''}`;
    ev.push(ad(t, r.id, 'polygon', [pts, true], { color: 'black', fill: FILLS[ci % FILLS.length], width: 3, ...(disputed ? { dash: [12, 6] } : {}), extended: { alt } }));
    ev.push(rv(t, r.id, 10));
    const lp = labelPoint(pts); const text = `${r.label}${disputed ? ' †' : ''}`;
    if (text.length * 15.6 > lp.width) warnings.push(`region "${r.id}": its label (about ${Math.round(text.length * 15.6)} units wide) may not fit inside its shape (${Math.round(lp.width)} units); enlarge the region or shorten the label`);
    ev.push(ad(t, `${r.id}-label`, 'diagramText', [Math.round(lp.x), Math.round(lp.y) + 8, text, 1], { fontSize: [1, 26] }));
    ev.push(rv(t, `${r.id}-label`, 10));
    ev.push(setText(t, 'cap', `${r.label}: ${ds.legend[ci].label}. Source: ${r.source}.${disputed ? ` Disputed boundary: ${r.disputeNote}` : ''}`));
    t += dur;
  });
  // legend
  ds.legend.forEach((l, i) => {
    const y = 130 + i * 52;
    ev.push(ad(0, `legend-sw-${i}`, 'rect', [720, y - 22, 30, 30, 3], { fill: FILLS[i % FILLS.length], color: 'black', width: 3 }));
    ev.push(ad(0, `legend-tx-${i}`, 'diagramText', [762, y, l.label, 0], { fontSize: [1, 24] }));
  });
  if (anyDisputed) {
    const y = 130 + ds.legend.length * 52;
    ev.push(ad(0, 'legend-disputed-line', 'line', [720, y - 8, 750, y - 8], { width: 3, dash: [12, 6] }));
    ev.push(ad(0, 'legend-disputed', 'diagramText', [762, y, '† disputed', 0], { fontSize: [1, 24] }));
  }
  const mapScene = { id: 'map', title: banner(ds, ds.title), durationTicks: t + 30, view: [W, H], events: ev };
  const lim = `Not to scale: shapes are ${ds.fictional ? 'invented' : 'simplified'} and drawn with the ${ds.projection.name} projection. Boundary policy: ${ds.boundaryPolicy.statement} (basis: ${ds.boundaryPolicy.source}).${anyDisputed ? ' † marks a disputed boundary; the map does not take a position on it.' : ''}`;
  const lesson = wrapLesson(ds, ds.locale, [mapScene, sourcesScene(ds, 'sources', lim)], [REVIEW_REF]);
  return { source: lesson, report: { kind: 'schematic-map', regions: regions.length, scenes: 2, projection: ds.projection.name, toScale: false, disputedRegions: regions.filter((r) => r.boundaryStatus === 'disputed').map((r) => r.id), warnings } };
}

export function buildGeoTimeLesson(ds) {
  if (isObj(ds) && ds.kind === 'timeline') return buildTimelineLesson(ds);
  if (isObj(ds) && ds.kind === 'schematic-map') return buildMapLesson(ds);
  throw new GeoTimeError(['/kind: must be "timeline" or "schematic-map"']);
}
