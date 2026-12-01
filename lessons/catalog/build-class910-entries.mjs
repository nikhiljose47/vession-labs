// Authoring-time generator for the Class 9/10 catalog entries (car-side, beaker, series-circuit).
// Emits plain native geometry in one local frame; nothing here is read by the protocol, codec or player.
//   node lessons/catalog/build-class910-entries.mjs
import { mkdir, writeFile } from 'node:fs/promises';

const M = (x, y) => [0, x, y];
const L = (x, y) => [1, x, y];
const Q = (cx, cy, x, y) => [2, cx, cy, x, y];
const Z = [4];
const R = (n) => Math.round(n);

/** Lines through one centre: centrally symmetric, so the bounding-box pivot is the axle. */
function spokes(cx, cy, r, count) {
  const cmds = [];
  for (let i = 0; i < count; i += 1) {
    const a = (Math.PI * i) / count;
    cmds.push(M(R(cx - r * Math.cos(a)), R(cy - r * Math.sin(a))), L(R(cx + r * Math.cos(a)), R(cy + r * Math.sin(a))));
  }
  return cmds;
}

const SIMPLIFIED = 'Original schematic geometry, not reviewed by a subject expert.';

// ---------------------------------------------------------------- car-side
function wheelParts(side, cx, cy) {
  const id = (s) => `wheel-${side}-${s}`;
  return [
    { id: id('tyre'), region: `wheel-${side}`, kind: 'circle', geom: [cx, cy, 30], layer: 5, style: { fill: 'white', width: 6 } },
    { id: id('rim'), region: `wheel-${side}`, kind: 'circle', geom: [cx, cy, 17], layer: 6, style: { width: 2 } },
    { id: id('spokes'), region: `wheel-${side}`, kind: 'path', geom: [spokes(cx, cy, 15, 3)], layer: 6, style: { width: 3 } },
    { id: id('hub'), region: `wheel-${side}`, kind: 'circle', geom: [cx, cy, 5], layer: 7, style: { fill: 'black', width: 1 } },
  ];
}
const car = {
  key: 'car-side', domain: 'mechanics',
  purpose: 'Side view of a car with two independently rotating wheels for speed, acceleration and rolling-without-slip lessons.',
  units: 'logical units, y down; ground line y=150; wheel radius 30 units; local bounds 0..400 x 40..150',
  views: ['side'],
  regions: { body: ['body', 'window-front', 'window-rear', 'headlight'], 'wheel-front': ['wheel-front-tyre', 'wheel-front-rim', 'wheel-front-spokes', 'wheel-front-hub'],
    'wheel-rear': ['wheel-rear-tyre', 'wheel-rear-rim', 'wheel-rear-spokes', 'wheel-rear-hub'] },
  idMap: 'Semantic parts: body, window-front, window-rear, headlight, wheel-{front|rear}-{tyre|rim|spokes|hub}. Every part is its own object.',
  ports: { frontWheelCenter: [310, 120], rearWheelCenter: [90, 120], groundContactFront: [310, 150], groundContactRear: [90, 150], headlight: [386, 100], roofTop: [225, 46] },
  labelAnchors: { frontWheelLabel: [310, 190], rearWheelLabel: [90, 190], bodyLabel: [200, 30] },
  behaviorSlots: { translate: 'ANIMATE property 1 on every part with the same offset and duration',
    roll: 'ANIMATE property 2 on wheel-*-spokes (and -rim): angle tenths = distance / radius * 572.958 (radians to tenths of a degree)',
    pointer: 'ANCHOR a pointer arrow end to wheel-front-hub (kind 1): it tracks the translated hub' },
  pivot: 'Wheel circles turn about their own centre. Spokes are three lines through the axle, so the path is centrally symmetric and its bounding-box centre is the axle. Translate body and wheels with the same offset; rolling angle = distance / 30 radians (no slip). Distance 300 units turns a wheel 10 radians = 5730 tenths of a degree.',
  layers: 'body 1, windows 2, headlight 2, tyre 5, rim and spokes 6, hub 7 (wheels cover the wheel arches).',
  colour: 'None required: black on white. Optional fills may be added per instance.',
  simplifications: ['Schematic side silhouette, not a specific model.', 'Wheels are circles plus a symmetric spoke path; tyre tread is not drawn.', 'No suspension or steering.', SIMPLIFIED],
  reference: 'Original geometry. Rolling without slipping: angle = distance / radius. No third-party artwork.',
  reviewStatus: 'not reviewed',
  parts: [
    { id: 'body', region: 'body', kind: 'path', layer: 1, style: { fill: 'white', width: 4 },
      geom: [[M(15, 120), L(15, 98), Q(15, 88, 35, 86), L(130, 82), L(165, 54), Q(172, 46, 185, 46), L(262, 46), Q(275, 46, 282, 54), L(305, 82), L(365, 90), Q(385, 94, 385, 110), L(385, 120), Z]] },
    { id: 'window-front', region: 'body', kind: 'path', layer: 2, style: { fill: 'white', width: 2 }, geom: [[M(178, 56), L(206, 56), L(206, 80), L(150, 80), Z]] },
    { id: 'window-rear', region: 'body', kind: 'path', layer: 2, style: { fill: 'white', width: 2 }, geom: [[M(216, 56), L(260, 56), L(276, 80), L(216, 80), Z]] },
    { id: 'headlight', region: 'body', kind: 'ellipse', layer: 2, style: { fill: 'white', width: 2 }, geom: [374, 100, 9, 6] },
    ...wheelParts('rear', 90, 120), ...wheelParts('front', 310, 120),
  ],
};

// ---------------------------------------------------------------- beaker
const beaker = {
  key: 'beaker', domain: 'chemistry',
  purpose: 'Laboratory beaker with graduation marks and a liquid level for volume, mixing and reaction lessons.',
  units: 'logical units, y down; local bounds 0..160 x 0..200', views: ['front'],
  regions: { glass: ['glass', 'spout'], liquid: ['liquid', 'surface'], marks: ['mark-50', 'mark-100', 'mark-150'] },
  idMap: 'glass, spout, liquid (closed path), surface (line at the liquid level), mark-50/100/150.',
  ports: { liquidSurfaceCenter: [80, 80], baseCenter: [80, 190], rimCenter: [80, 8] },
  labelAnchors: { markLabel: [128, 112] },
  behaviorSlots: { fill: 'MORPH liquid to a path with the same command list (same top-y change); ANIMATE surface translation by the same dy' },
  pivot: 'Not a rotating object. For a falling liquid level translate surface by dy and MORPH liquid to the same-topology path.',
  layers: 'liquid 1, glass 2, marks 3, surface 3.', colour: 'None required.',
  simplifications: ['Marks are evenly spaced illustrative graduations, not calibrated volume.', 'Straight-sided, no pouring dynamics.', SIMPLIFIED],
  reference: 'Original geometry. No third-party artwork.', reviewStatus: 'not reviewed',
  parts: [
    { id: 'liquid', region: 'liquid', kind: 'path', layer: 1, style: { fill: '#C9DDF5', width: 1 }, geom: [[M(22, 80), L(138, 80), L(138, 188), L(22, 188), Z]] },
    { id: 'glass', region: 'glass', kind: 'path', layer: 2, style: { width: 4 }, geom: [[M(20, 8), L(20, 190), L(140, 190), L(140, 8)]] },
    { id: 'spout', region: 'glass', kind: 'path', layer: 2, style: { width: 4 }, geom: [[M(20, 8), L(10, 4)]] },
    { id: 'surface', region: 'liquid', kind: 'line', layer: 3, style: { width: 2 }, geom: [22, 80, 138, 80] },
    ...[[50, 150], [100, 112], [150, 74]].map(([v, y]) => ({ id: `mark-${v}`, region: 'marks', kind: 'line', layer: 3, style: { width: 2 }, geom: [140, y, 118, y] })),
  ],
};

// ---------------------------------------------------------------- series-circuit
const circuit = {
  key: 'series-circuit', domain: 'electricity',
  purpose: 'Series loop of battery, switch, resistor and ammeter with explicit terminals for Ohm\'s-law lessons.',
  units: 'logical units, y down; local bounds 0..360 x 0..220', views: ['schematic'],
  regions: { battery: ['battery-long', 'battery-short', 'battery-plus'], wires: ['wire-top-left', 'wire-top-right', 'wire-right', 'wire-bottom', 'wire-left'],
    switch: ['switch-blade', 'switch-left', 'switch-right'], resistor: ['resistor'], ammeter: ['ammeter', 'ammeter-label'] },
  idMap: 'battery-long (positive plate) + battery-short (negative plate); wires are lines; switch-blade closes between switch-left and switch-right; resistor is a zig-zag path; ammeter is a circle with label A in series.',
  ports: { batteryPositive: [40, 90], batteryNegative: [40, 130], switchLeft: [130, 30], switchRight: [190, 30], resistorLeft: [320, 80], resistorRight: [320, 140], ammeterCenter: [180, 190] },
  labelAnchors: { resistorLabel: [345, 112], batteryLabel: [10, 112], switchLabel: [160, 12] },
  behaviorSlots: { switch: 'ANIMATE rotation of switch-blade about its own bounding-box centre is NOT the hinge; instead SET_GEOM between open and closed endpoints, or use two blades toggled with SET_VISIBLE',
    current: 'Marker objects with PATH_FOLLOW along a loop path; draw conventional current from the positive terminal round to the negative one and state that electrons move the other way' },
  pivot: 'No pivots. The switch is drawn closed; author an open-state blade as a second object and toggle with SET_VISIBLE.',
  layers: 'wires 1, components 2, labels via diagramText added by the lesson.', colour: 'None required.',
  simplifications: ['Idealised wires, no internal resistance.', 'Symbols are schematic, not to scale.', 'Ammeter shown in series as required; a voltmeter must be placed in parallel and is not part of this entry.', SIMPLIFIED],
  reference: 'Standard circuit symbols (cell, switch, resistor, ammeter). Original geometry.', reviewStatus: 'not reviewed',
  parts: [
    { id: 'wire-left', region: 'wires', kind: 'path', layer: 1, style: { width: 3 }, geom: [[M(40, 90), L(40, 30), L(130, 30)]] },
    { id: 'wire-top-left', region: 'wires', kind: 'line', layer: 1, style: { width: 3 }, geom: [190, 30, 320, 30] },
    { id: 'wire-top-right', region: 'wires', kind: 'line', layer: 1, style: { width: 3 }, geom: [320, 30, 320, 80] },
    { id: 'wire-right', region: 'wires', kind: 'path', layer: 1, style: { width: 3 }, geom: [[M(320, 140), L(320, 190), L(205, 190)]] },
    { id: 'wire-bottom', region: 'wires', kind: 'path', layer: 1, style: { width: 3 }, geom: [[M(155, 190), L(40, 190), L(40, 130)]] },
    { id: 'battery-long', region: 'battery', kind: 'line', layer: 2, style: { width: 4 }, geom: [20, 90, 60, 90] },
    { id: 'battery-short', region: 'battery', kind: 'line', layer: 2, style: { width: 8 }, geom: [28, 130, 52, 130] },
    { id: 'battery-plus', region: 'battery', kind: 'diagramText', layer: 2, style: { fontSize: [1, 20] }, geom: [66, 84, 'longer plate is +', 0] },
    { id: 'switch-left', region: 'switch', kind: 'circle', layer: 2, style: { fill: 'black', width: 1 }, geom: [130, 30, 4] },
    { id: 'switch-right', region: 'switch', kind: 'circle', layer: 2, style: { fill: 'black', width: 1 }, geom: [190, 30, 4] },
    { id: 'switch-blade', region: 'switch', kind: 'line', layer: 2, style: { width: 3 }, geom: [130, 30, 190, 30] },
    { id: 'resistor', region: 'resistor', kind: 'path', layer: 2, style: { width: 3 },
      geom: [[M(320, 80), L(308, 87), L(332, 99), L(308, 111), L(332, 123), L(308, 135), L(320, 140)]] },
    { id: 'ammeter', region: 'ammeter', kind: 'circle', layer: 2, style: { fill: 'white', width: 3 }, geom: [180, 190, 25] },
    { id: 'ammeter-label', region: 'ammeter', kind: 'diagramText', layer: 3, style: { fontSize: [1, 28], extended: { fontWeight: 700 } }, geom: [180, 200, 'A', 1] },
  ],
};

await mkdir(new URL('./car-side/', import.meta.url), { recursive: true });
await mkdir(new URL('./beaker/', import.meta.url), { recursive: true });
await mkdir(new URL('./series-circuit/', import.meta.url), { recursive: true });
for (const e of [car, beaker, circuit]) {
  await writeFile(new URL(`./${e.key}/entry.json`, import.meta.url), JSON.stringify(e, null, 1) + '\n');
}
console.log('wrote car-side, beaker, series-circuit');
