// Authoring-time generator for the convex-lens, concave-mirror and bicycle-side catalog entries.
// Plain native geometry in one local frame; not read by the protocol, codec or player.
//   node lessons/catalog/build-optics-p1-entries.mjs
import { mkdir, writeFile } from 'node:fs/promises';

const M = (x, y) => [0, x, y];
const L = (x, y) => [1, x, y];
const Q = (cx, cy, x, y) => [2, cx, cy, x, y];
const Z = [4];
const R = Math.round;
const NOTE = 'Original schematic geometry, not reviewed by a subject expert.';

function spokes(cx, cy, r, count) {
  const c = [];
  for (let i = 0; i < count; i += 1) {
    const a = (Math.PI * i) / count;
    c.push(M(R(cx - r * Math.cos(a)), R(cy - r * Math.sin(a))), L(R(cx + r * Math.cos(a)), R(cy + r * Math.sin(a))));
  }
  return c;
}
function wheel(side, cx, cy, r) {
  const id = (s) => `wheel-${side}-${s}`;
  return [
    { id: id('tyre'), region: `wheel-${side}`, kind: 'circle', geom: [cx, cy, r], layer: 5, style: { width: 4 } },
    { id: id('spokes'), region: `wheel-${side}`, kind: 'path', geom: [spokes(cx, cy, r - 3, 4)], layer: 6, style: { width: 1 } },
    { id: id('hub'), region: `wheel-${side}`, kind: 'circle', geom: [cx, cy, 4], layer: 7, style: { fill: 'black', width: 1 } },
  ];
}
const line = (id, region, x1, y1, x2, y2, width = 3, layer = 3) => ({ id, region, kind: 'line', geom: [x1, y1, x2, y2], layer, style: { width } });

// Thin convex lens, f = 60 units. Ray maths belongs in the lesson (thin-lens: 1/v - 1/u = 1/f, Cartesian sign convention).
const lens = {
  key: 'convex-lens', domain: 'optics', purpose: 'Thin convex lens with principal axis, optical centre and focal points for ray-diagram lessons.',
  units: 'logical units, y down; lens centre (150,100), height 160, focal length 60; local bounds 0..300 x 20..180', views: ['side'],
  regions: { lens: ['lens'], axis: ['principal-axis'], points: ['focus-left', 'focus-right', 'twice-focus-left', 'twice-focus-right', 'optical-centre'] },
  idMap: 'lens (closed path), principal-axis (line), optical-centre, focus-left (F), focus-right (F), twice-focus-left (2F), twice-focus-right (2F) as small circles.',
  ports: { opticalCentre: [150, 100], focusLeft: [90, 100], focusRight: [210, 100], twiceFocusLeft: [30, 100], twiceFocusRight: [270, 100], lensTop: [150, 20], lensBottom: [150, 180] },
  labelAnchors: { F1: [90, 125], F2: [210, 125], '2F1': [30, 125], '2F2': [270, 125], O: [150, 125] },
  behaviorSlots: { rays: 'Author rays as line/arrow objects from the lesson; a ray through O is undeviated, a ray parallel to the axis passes through the far focus' },
  pivot: 'Not rotated.', layers: 'axis 1, lens 2, points 3.', colour: 'None required.',
  simplifications: ['Thin-lens idealisation; the surfaces are drawn as two quadratic arcs, not exact spherical caps.', 'Rays and images are not part of the entry.', NOTE],
  reference: 'Original geometry; focal points at +-f and +-2f along the principal axis.', reviewStatus: 'not reviewed',
  parts: [
    line('principal-axis', 'axis', 0, 100, 300, 100, 2, 1),
    { id: 'lens', region: 'lens', kind: 'path', layer: 2, style: { fill: 'white', width: 3 }, geom: [[M(150, 20), Q(190, 100, 150, 180), Q(110, 100, 150, 20), Z]] },
    ...[['optical-centre', 150], ['focus-left', 90], ['focus-right', 210], ['twice-focus-left', 30], ['twice-focus-right', 270]]
      .map(([id, x]) => ({ id, region: 'points', kind: 'circle', layer: 3, style: { fill: 'black', width: 1 }, geom: [x, 100, 3] })),
  ],
};

// Concave mirror: aperture 160, sag 30 => R = (80^2 + 30^2) / (2*30) = 121.7, f = R/2 = 60.8. Drawn as one quadratic arc (approximation).
const mirror = {
  key: 'concave-mirror', domain: 'optics', purpose: 'Concave spherical mirror with pole, focus and centre of curvature for reflection and image-formation lessons.',
  units: 'logical units, y down; pole (70,100), reflecting side faces right; local bounds 40..200 x 20..180', views: ['side'],
  regions: { mirror: ['mirror'], axis: ['principal-axis'], points: ['pole', 'focus', 'centre-of-curvature'] },
  idMap: 'mirror (open path), principal-axis, pole, focus (F), centre-of-curvature (C).',
  ports: { pole: [70, 100], focus: [131, 100], centreOfCurvature: [192, 100], mirrorTop: [100, 20], mirrorBottom: [100, 180] },
  labelAnchors: { P: [70, 125], F: [131, 125], C: [192, 125] },
  behaviorSlots: { rays: 'Author rays from the lesson: a ray parallel to the axis reflects through F; a ray through C returns on itself' },
  pivot: 'Not rotated.', layers: 'axis 1, mirror 2, points 3.', colour: 'None required.',
  simplifications: ['Arc is one quadratic curve approximating a circle of radius ~122; F = R/2 ~ 61 and C ~ 122 from the pole.', 'Valid for small apertures only (paraxial rays).', 'Back hatching is not drawn.', NOTE],
  reference: 'Original geometry; mirror relation f = R/2 and 1/v + 1/u = 1/f (Cartesian convention).', reviewStatus: 'not reviewed',
  parts: [
    line('principal-axis', 'axis', 40, 100, 230, 100, 2, 1),
    { id: 'mirror', region: 'mirror', kind: 'path', layer: 2, style: { width: 5 }, geom: [[M(100, 20), Q(40, 100, 100, 180)]] },
    ...[['pole', 70], ['focus', 131], ['centre-of-curvature', 192]].map(([id, x]) => ({ id, region: 'points', kind: 'circle', layer: 3, style: { fill: 'black', width: 1 }, geom: [x, 100, 3] })),
  ],
};

const bike = {
  key: 'bicycle-side', domain: 'mechanics', purpose: 'Side view of a bicycle with two rolling wheels for motion, gears and rolling-without-slip lessons.',
  units: 'logical units, y down; ground y=170; wheel radius 40; local bounds 30..270 x 40..170', views: ['side'],
  regions: { frame: ['seat-tube', 'top-tube', 'down-tube', 'chain-stay', 'seat-stay', 'fork', 'handlebar', 'saddle', 'chainring'], 'wheel-front': ['wheel-front-tyre', 'wheel-front-spokes', 'wheel-front-hub'], 'wheel-rear': ['wheel-rear-tyre', 'wheel-rear-spokes', 'wheel-rear-hub'] },
  idMap: 'Frame tubes are lines, chainring is a circle, wheels are wheel-{front|rear}-{tyre|spokes|hub}.',
  ports: { frontWheelCenter: [230, 130], rearWheelCenter: [70, 130], bottomBracket: [150, 130], saddle: [130, 56], handlebar: [200, 48] },
  labelAnchors: { frameLabel: [150, 30] },
  behaviorSlots: { translate: 'ANIMATE property 1 with the same offset on every part', roll: 'ANIMATE property 2 on wheel spokes: radians = distance / 40', pointer: 'ANCHOR a cue arrow end to a hub (kind 1)' },
  pivot: 'Spokes are four lines through the hub (centrally symmetric), so the pivot is the axle. Pedals and crank are not drawn, so the chainring does not turn with the wheels.',
  layers: 'frame 3, wheels 5-7.', colour: 'None required.',
  simplifications: ['Schematic diamond frame, no chain, pedals, brakes or gears drawn.', NOTE],
  reference: 'Original geometry. Rolling without slipping: angle = distance / radius.', reviewStatus: 'not reviewed',
  parts: [
    line('seat-tube', 'frame', 150, 130, 130, 62), line('top-tube', 'frame', 130, 62, 200, 62), line('down-tube', 'frame', 200, 62, 150, 130),
    line('chain-stay', 'frame', 70, 130, 150, 130), line('seat-stay', 'frame', 130, 62, 70, 130), line('fork', 'frame', 200, 62, 230, 130),
    line('handlebar', 'frame', 188, 48, 212, 48, 4), line('saddle', 'frame', 114, 56, 146, 56, 6),
    { id: 'chainring', region: 'frame', kind: 'circle', geom: [150, 130, 12], layer: 4, style: { width: 2 } },
    ...wheel('rear', 70, 130, 40), ...wheel('front', 230, 130, 40),
  ],
};

for (const e of [lens, mirror, bike]) {
  await mkdir(new URL(`./${e.key}/`, import.meta.url), { recursive: true });
  await writeFile(new URL(`./${e.key}/entry.json`, import.meta.url), JSON.stringify(e, null, 1) + '\n');
}
console.log('wrote convex-lens, concave-mirror, bicycle-side');
