// Tests for the geography/history helper (ADR 0048). Authoring-time only.
//   node --test lessons/catalog/geo-time.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGeoTimeLesson, buildTimelineLesson, buildMapLesson, GeoTimeError, LIMITS } from './geo-time.mjs';
import { timeline, map } from './build-geo-time-demo.mjs';

const clone = (o) => JSON.parse(JSON.stringify(o));
const refuse = (fn, match) => {
  try { fn(); } catch (e) {
    assert.ok(e instanceof GeoTimeError, String(e));
    assert.match(e.diagnostics.join('\n'), match);
    return e;
  }
  assert.fail('expected a refusal');
};

test('valid timeline and map build schemaVersion 1 sources', () => {
  const t = buildGeoTimeLesson(timeline); const m = buildGeoTimeLesson(map);
  for (const r of [t, m]) { assert.equal(r.source.schemaVersion, 1); assert.equal(r.source.main.length, 2); assert.equal(r.source.assets.length, 0); }
  assert.match(t.source.metadata.title, /^\[FICTIONAL TEST DATA\]/);
  assert.ok(t.source.metadata.sourceRefs.some((s) => /NOT REVIEWED/.test(s)));
  assert.equal(m.report.toScale, false);
  assert.deepEqual(m.report.disputedRegions, ['south-isle']);
});

test('output contains no URL and only known ops', () => {
  const json = JSON.stringify([buildGeoTimeLesson(timeline).source, buildGeoTimeLesson(map).source]);
  assert.doesNotMatch(json, /https?:|www\./i);
  const ops = new Set(); for (const s of [buildGeoTimeLesson(timeline).source, buildGeoTimeLesson(map).source]) for (const sc of s.scenes) for (const e of sc.events) ops.add(e.op);
  assert.deepEqual([...ops].sort(), ['ADD', 'REVEAL', 'SET_TEXT']);
});

test('deterministic: same dataset gives identical bytes; input is not mutated', () => {
  const a = clone(timeline); const before = JSON.stringify(a);
  assert.equal(JSON.stringify(buildGeoTimeLesson(a)), JSON.stringify(buildGeoTimeLesson(clone(timeline))));
  assert.equal(JSON.stringify(a), before);
  assert.equal(JSON.stringify(buildGeoTimeLesson(map)), JSON.stringify(buildGeoTimeLesson(clone(map))));
});

test('events are in tick order and BCE spans are exact', () => {
  const ds = clone(timeline);
  ds.axis = { start: { year: 3, era: 'BCE' }, end: { year: 3, era: 'CE' } };
  ds.events = [{ id: 'e', label: 'Span', start: { year: 1, era: 'BCE' }, end: { year: 1, era: 'CE' }, source: 'invented' }];
  const { source } = buildTimelineLesson(ds);
  for (const sc of source.scenes) assert.deepEqual(sc.events.map((e) => e.tick), sc.events.map((e) => e.tick).slice().sort((a, b) => a - b));
  const bar = source.scenes[0].events.find((e) => e.id === 'e-mark');
  // axis 3 BCE..3 CE is 5 years (astronomical -2..3); the 1 BCE..1 CE bar is 1 year, one fifth of 880 = 176.
  assert.equal(bar.kind, 'rect'); assert.equal(bar.geom[2], 176);
  assert.match(source.scenes[0].events.find((e) => e.id === 'e-label').geom[2], /1 BCE–1 CE/);
});

test('uncertainty draws dashed whiskers and a "c." date; exact events do not', () => {
  const ev = buildTimelineLesson(timeline).source.scenes[0].events;
  assert.ok(ev.some((e) => e.id === 'founding-unc-start' && e.style.dash.length === 2));
  assert.ok(ev.some((e) => e.id === 'drought-unc-end'));
  assert.ok(!ev.some((e) => e.id === 'long-reign-unc-start'));
  assert.match(ev.find((e) => e.id === 'founding-label').geom[2], /c\. 1050 CE ±20/);
  assert.match(ev.find((e) => e.id === 'long-reign-label').geom[2], /1120–1175 CE$/);
});

test('timeline refuses bad dates, ranges and axis overflow', () => {
  const t = (f) => { const d = clone(timeline); f(d); return () => buildTimelineLesson(d); };
  refuse(t((d) => { d.events[0].start = { year: 0, era: 'CE' }; }), /no year 0/);
  refuse(t((d) => { d.events[0].start = { year: 1050, era: 'AD' }; }), /"CE" or "BCE"/);
  refuse(t((d) => { d.events[1].end = { year: 1100, era: 'CE' }; }), /before start/);
  refuse(t((d) => { d.events[0].startUncertaintyYears = 100; }), /does not fit the axis/);
  refuse(t((d) => { d.events[0].startUncertaintyYears = -1; }), /integer 0\.\.1000/);
  refuse(t((d) => { d.axis.end = { year: 900, era: 'CE' }; }), /end must be after start/);
  refuse(t((d) => { d.events[0].label = 'x'.repeat(LIMITS.labelChars + 1); }), /limit is 28/);
  refuse(t((d) => { d.events[0].label = 'see https://example.org'; }), /URL/);
  refuse(t((d) => { d.events[0].colour = 'red'; }), /unknown field/);
  refuse(t((d) => { d.events[0].source = 'nope'; }), /declared source id/);
});

test('timeline refuses oversized input', () => {
  const d = clone(timeline);
  d.events = Array.from({ length: LIMITS.events + 1 }, (_, i) => ({ id: `e${i}`, label: 'e', start: { year: 1100, era: 'CE' }, source: 'invented' }));
  refuse(() => buildTimelineLesson(d), /1\.\.10 events/);
});

test('missing or wrong source / licence metadata is refused', () => {
  const t = (f) => { const d = clone(timeline); f(d); return () => buildTimelineLesson(d); };
  refuse(t((d) => { delete d.sources[0].license; }), /license: is required/);
  refuse(t((d) => { d.sources[0].license = ''; }), /license/);
  refuse(t((d) => { delete d.sources; }), /sources: is required|sources/);
  refuse(t((d) => { d.sources[0].citation = 'short'; }), /at least 10/);
  refuse(t((d) => { d.sources[0].kind = 'published'; d.sources[0].retrieved = '2026-02-30'; }), /fictional datasets may only|real calendar date/);
  refuse(t((d) => { d.fictional = false; }), /non-fictional dataset may not cite a "fictional"/);
  refuse(t((d) => { delete d.fictional; }), /fictional: is required/);
  // a real published source needs a real consulted date
  const real = clone(timeline); real.fictional = false;
  real.sources = [{ id: 'invented', kind: 'published', citation: 'A cited textbook, 2020 edition, p. 12', license: 'CC-BY-4.0' }];
  refuse(() => buildTimelineLesson(real), /consulted/);
  real.sources[0].retrieved = '2026-12-01';
  const ok = buildTimelineLesson(real);
  assert.doesNotMatch(ok.source.metadata.title, /FICTIONAL/);
});

test('map: bounds, polygon shape and size limits', () => {
  const m = (f) => { const d = clone(map); f(d); return () => buildMapLesson(d); };
  refuse(m((d) => { d.regions[0].polygon[0] = [1500, 0]; }), /outside the projection bounds/);
  refuse(m((d) => { d.regions[0].polygon[0] = [Number.NaN, 0]; }), /finite/);
  refuse(m((d) => { d.regions[0].polygon = [[0, 0], [1, 1]]; }), /3\.\.64 points/);
  refuse(m((d) => { d.regions[0].polygon = [[0, 0], [100, 100], [100, 0], [0, 100]]; }), /self-intersecting/);
  refuse(m((d) => { d.regions[0].polygon = [[0, 0], [50, 50], [100, 100]]; }), /zero area/);
  refuse(m((d) => { d.regions[0].category = 'east'; }), /not in the legend/);
  refuse(m((d) => { d.projection.toScale = true; }), /never claims/);
  refuse(m((d) => { d.projection = { name: 'mercator', toScale: false }; }), /schematic/);
  refuse(m((d) => { d.regions = Array.from({ length: LIMITS.regions + 1 }, (_, i) => ({ ...d.regions[0], id: `r${i}` })); }), /1\.\.24 regions/);
});

test('equirectangular map checks lon/lat bounds and flips latitude', () => {
  const d = clone(map);
  d.projection = { name: 'equirectangular', toScale: false, bounds: { minLon: 0, maxLon: 10, minLat: 0, maxLat: 10 } };
  d.regions = [{ ...d.regions[0], boundaryStatus: 'fictional', polygon: [[1, 1], [9, 1], [5, 9]] }];
  const { source } = buildMapLesson(d);
  const ys = source.scenes[0].events.find((e) => e.id === 'north-isle').geom[0].map((p) => p[1]);
  assert.ok(ys[0] > ys[2], 'lower latitude must be lower on the board (larger y)');
  d.regions[0].polygon = [[1, 1], [9, 1], [5, 95]];
  refuse(() => buildMapLesson(d), /outside the projection bounds/);
  d.projection.bounds.maxLat = 95;
  refuse(() => buildMapLesson(d), /latitudes/);
});

test('disputed boundaries need a note, a policy and are marked in words and dashes', () => {
  const m = (f) => { const d = clone(map); f(d); return () => buildMapLesson(d); };
  refuse(m((d) => { delete d.regions[1].disputeNote; }), /disputeNote: a disputed boundary needs/);
  refuse(m((d) => { d.regions[0].disputeNote = 'Invented note that is long enough.'; }), /only allowed when/);
  refuse(m((d) => { delete d.regions[0].boundaryStatus; }), /boundaryStatus: is required/);
  refuse(m((d) => { d.regions[0].boundaryStatus = 'agreed'; }), /no default/);
  refuse(m((d) => { d.regions[0].boundaryStatus = 'as-sourced'; }), /fictional dataset/);
  refuse(m((d) => { delete d.boundaryPolicy; }), /boundaryPolicy: is required/);
  refuse(m((d) => { d.boundaryPolicy.statement = 'short'; }), /at least 20/);
  const ev = buildMapLesson(map).source.scenes[0].events;
  assert.deepEqual(ev.find((e) => e.id === 'south-isle').style.dash, [12, 6]);
  assert.equal(ev.find((e) => e.id === 'north-isle').style.dash, undefined);
  assert.match(ev.find((e) => e.id === 'south-isle-label').geom[2], /†$/);
  assert.ok(ev.some((e) => e.id === 'legend-disputed'));
  const lim = buildMapLesson(map).source.scenes[1].events.find((e) => e.id === 'limits-text').geom[2];
  assert.match(lim, /does not take a position/); assert.match(lim, /Not to scale/);
  // a real dataset must declare each boundary's status; "fictional" is not allowed for it
  const real = clone(map); real.fictional = false;
  real.sources = [{ id: 'invented', kind: 'published', citation: 'An atlas edition cited here, 2020', license: 'CC-BY-4.0', retrieved: '2026-12-01' }];
  refuse(() => buildMapLesson(real), /real dataset/);
  real.regions[0].boundaryStatus = 'as-sourced';
  assert.equal(buildMapLesson(real).report.disputedRegions.length, 1);
});

test('map always states it is not to scale on the board', () => {
  const ev = buildMapLesson(map).source.scenes[0].events;
  assert.match(ev.find((e) => e.id === 'scale-note').geom[2], /not to scale/);
});

test('buildGeoTimeLesson refuses an unknown kind', () => {
  refuse(() => buildGeoTimeLesson({ kind: 'globe' }), /timeline.*schematic-map/);
});
