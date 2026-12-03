// Writes the A04 catalog entries (original schematic geometry, black on white). Edit here and re-run:
//   node lessons/catalog/build-semantic-entries.mjs && node tools/quality/catalog-manifest.mjs
// Piston-crank and fan are also built with parameters by semantic.mjs from the same builders.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ellipsePath, smoothPath } from './geometry.mjs';

const r = Math.round;
const ink = (width = 3, extra = {}) => ({ color: 'black', fill: 'white', width, ...extra });
const stroke = (width = 3) => ({ color: 'black', width });
const part = (id, region, kind, geom, layer, style = ink()) => ({ id, region, kind, geom, layer, style });
const rect = (id, region, x, y, w, h, layer, radius = 0) => part(id, region, 'rect', [r(x), r(y), r(w), r(h), radius], layer);
const circle = (id, region, x, y, rad, layer) => part(id, region, 'circle', [r(x), r(y), r(rad)], layer);
const line = (id, region, x1, y1, x2, y2, layer, width = 3) => part(id, region, 'line', [r(x1), r(y1), r(x2), r(y2)], layer, stroke(width));
const poly = (id, region, points, layer, style = ink()) =>
  part(id, region, 'path', [[...points.map(([x, y], i) => [i ? 1 : 0, r(x), r(y)]), [4]]], layer, style);

/** Slider-crank drawn at one crank angle (degrees clockwise from top dead centre). Piston pin: r cos a + sqrt(l^2 - r^2 sin^2 a). */
export function pistonCrank({ crankRadius = 50, rodLength = 140, crankAngleDeg = 60 } = {}) {
  const cx = 300, cy = 330, a = (crankAngleDeg * Math.PI) / 180;
  const pin = [cx + crankRadius * Math.sin(a), cy - crankRadius * Math.cos(a)];
  const wrist = cy - (crankRadius * Math.cos(a) + Math.sqrt(rodLength ** 2 - (crankRadius * Math.sin(a)) ** 2));
  const top = cy - crankRadius - rodLength - 45;
  const bottom = cy - rodLength + crankRadius + 30;
  const parts = [
    line('cylinder-left', 'cylinder', cx - 47, top, cx - 47, bottom, 1, 4),
    line('cylinder-right', 'cylinder', cx + 47, top, cx + 47, bottom, 1, 4),
    line('cylinder-head', 'cylinder', cx - 47, top, cx + 47, top, 1, 4),
    circle('crank-circle', 'crankshaft', cx, cy, crankRadius, 1),
    line('crank-arm', 'crankshaft', cx, cy, pin[0], pin[1], 3, 8),
    line('connecting-rod', 'rod', pin[0], pin[1], cx, wrist, 4, 7),
    rect('piston', 'piston', cx - 42, wrist - 24, 84, 48, 2, 4),
    circle('wrist-pin', 'piston', cx, wrist, 7, 5),
    circle('crank-pin', 'crankshaft', pin[0], pin[1], 8, 5),
    circle('crank-shaft', 'crankshaft', cx, cy, 11, 5),
  ];
  return { parts, ports: { crankCentre: [cx, cy], crankPin: [r(pin[0]), r(pin[1])], wristPin: [cx, r(wrist)] } };
}

/** Centrifugal fan seen along its axle: volute casing, backward-curved blades for clockwise rotation, hub. */
export function centrifugalFan({ blades = 8 } = {}) {
  const cx = 300, cy = 220;
  const polar = (deg, rad) => [cx + rad * Math.cos((deg * Math.PI) / 180), cy + rad * Math.sin((deg * Math.PI) / 180)];
  const volute = Array.from({ length: 25 }, (_, i) => polar(-90 + i * 15, 125 + (55 * i) / 24));
  const outlet = [[...volute[24]], [450, volute[24][1]], [450, 95], [cx, 95]];
  const casing = [...volute, ...outlet].map(([x, y], i) => [i ? 1 : 0, r(x), r(y)]);
  casing.push([4]);
  const parts = [part('casing', 'casing', 'path', [casing], 1)];
  for (let i = 0; i < blades; i++) {
    const a = (360 * i) / blades;
    const points = [polar(a, 35), polar(a - 8, 65), polar(a - 24, 100)].map(([x, y]) => [r(x), r(y)]);
    parts.push(part(`blade-${i + 1}`, 'blades', 'path', [smoothPath(points)], 2, stroke(6)));
  }
  parts.push(circle('hub', 'hub', cx, cy, 35, 3), circle('shaft', 'hub', cx, cy, 10, 4));
  return { parts, ports: { axle: [cx, cy], outlet: [450, r((95 + volute[24][1]) / 2)] } };
}

function electricMotor() {
  return {
    parts: [
      rect('stator-north', 'stator', 100, 140, 80, 160, 1, 6), rect('stator-south', 'stator', 420, 140, 80, 160, 1, 6),
      part('north-text', 'stator', 'diagramText', [140, 225, 'N', 1], 3, {}), part('south-text', 'stator', 'diagramText', [460, 225, 'S', 1], 3, {}),
      rect('rotor-coil', 'rotor', 215, 170, 170, 100, 2), line('shaft', 'rotor', 300, 270, 300, 355, 3, 7),
      rect('commutator-left', 'commutator', 272, 312, 24, 30, 4), rect('commutator-right', 'commutator', 304, 312, 24, 30, 4),
      rect('brush-left', 'brushes', 248, 316, 24, 22, 5), rect('brush-right', 'brushes', 328, 316, 24, 22, 5),
      line('lead-left', 'brushes', 248, 327, 200, 327, 5), line('lead-right', 'brushes', 352, 327, 400, 327, 5),
    ],
    ports: { rotorCentre: [300, 220], northFace: [180, 220], southFace: [420, 220], commutator: [300, 327] },
  };
}

function lungs() {
  const outline = (list) => smoothPath(list, true);
  return {
    parts: [
      part('right-lung', 'right-lung', 'path', [outline([[245, 110], [280, 170], [278, 300], [250, 345], [160, 355], [140, 270], [170, 165]])], 1),
      part('left-lung', 'left-lung', 'path', [outline([[355, 110], [430, 165], [460, 270], [440, 355], [365, 345], [350, 300], [320, 265], [322, 170]])], 1),
      line('right-horizontal-fissure', 'right-lung', 157, 210, 279, 220, 2), line('right-oblique-fissure', 'right-lung', 143, 250, 255, 342, 2),
      line('left-oblique-fissure', 'left-lung', 440, 190, 362, 340, 2),
      line('trachea', 'airways', 300, 55, 300, 150, 3, 10),
      line('right-bronchus', 'airways', 300, 150, 238, 205, 3, 7), line('left-bronchus', 'airways', 300, 150, 368, 210, 3, 6),
    ],
    ports: { tracheaTop: [300, 55], carina: [300, 150], rightLungCentre: [210, 260], leftLungCentre: [390, 260] },
  };
}

function microscope() {
  return {
    parts: [
      rect('base', 'frame', 180, 355, 240, 30, 1, 8),
      part('arm', 'frame', 'path', [[[0, 365, 355], [3, 440, 280, 425, 140, 335, 125]]], 1, stroke(18)),
      rect('stage', 'stage', 215, 270, 170, 14, 3), rect('slide', 'stage', 260, 262, 80, 8, 4),
      poly('eyepiece', 'optics', [[255, 55], [300, 40], [311, 70], [266, 85]], 4),
      poly('body-tube', 'optics', [[268, 82], [312, 68], [337, 170], [293, 184]], 3),
      poly('objective-lens', 'optics', [[298, 184], [332, 173], [326, 235], [306, 238]], 4),
      ...[part('lamp', 'light', 'path', [ellipsePath(300, 325, 30, 14)], 2)],
    ],
    ports: { eyepieceTop: [278, 47], objectiveTip: [316, 237], specimen: [300, 266], lamp: [300, 325] },
  };
}

export const SEMANTIC_ENTRIES = [
  ['piston-crank', 'mechanical-engineering', 'Piston, connecting rod and crankshaft (slider-crank, reciprocating engine) at one crank angle.', pistonCrank()],
  ['centrifugal-fan', 'mechanical-engineering', 'Centrifugal fan or blower: volute casing, backward-curved impeller blades, hub and outlet.', centrifugalFan()],
  ['electric-motor', 'electricity', 'Basic DC electric motor schematic: stator poles, rotor coil, shaft, split-ring commutator and brushes.', electricMotor()],
  ['lung-schematic', 'biology', 'Illustrative front view of the lungs with trachea, bronchi and lobe fissures (the right lung is on the viewer left).', lungs()],
  ['microscope-schematic', 'laboratory', 'Compound microscope schematic: eyepiece, body tube, objective lens, stage, slide, lamp, arm and base.', microscope()],
];

export function toEntry([key, domain, purpose, { parts, ports }]) {
  const regions = {};
  for (const p of parts) (regions[p.region] ??= []).push(p.id);
  return {
    key, domain, purpose, units: 'logical units, y down; arbitrary schematic scale', views: ['front'], regions,
    idMap: parts.map((p) => `${p.id} (${p.kind})`).join(', '), ports, labelAnchors: {},
    simplifications: ['Illustrative schematic; not to scale and not anatomically or engineering precise.', 'Original schematic geometry, not reviewed by a subject expert.'],
    reference: 'Original geometry authored in this repository. No third-party artwork.',
    reviewStatus: 'not reviewed', parts,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const spec of SEMANTIC_ENTRIES) {
    const dir = new URL(`./${spec[0]}/`, import.meta.url);
    mkdirSync(dir, { recursive: true });
    writeFileSync(new URL('entry.json', dir), `${JSON.stringify(toEntry(spec), null, 1)}\n`);
    console.log(`wrote ${spec[0]}/entry.json`);
  }
}
