// Run from repo root after npm run build:
// node lessons/reference/build-statics-authoring.mjs
// npm run vession -- compile local/lessons/statics-authoring-beam.json --out local/lessons/statics-authoring-beam.ves --manifest local/lessons/statics-authoring-beam.manifest.json
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { authorBeam, BEAM_EXAMPLE } from './statics-authoring.mjs';
import { lesson, write, add_, text, caption, setCaption, reveal } from './lib.mjs';

export function buildBeamExample() {
  const b = authorBeam(BEAM_EXAMPLE);
  const fmt = n => Number(n.toFixed(6)).toString();
  const line = (tick, id, coords, width = 3) => add_(tick, id, 'line', coords, { width });
  const title = s => add_(0, 'title', 'reflowText', [1, 0, s]);
  const xOf = x => 100 + 75 * x;
  const model = [title('Where do the support reactions come from?'),
    caption(0, 'explain', 'Prerequisite: force and moment balance. Predict which support carries more load.'),
    line(0, 'beam', [100, 230, 700, 230], 6),
    add_(0, 'pin', 'polygon', [[[100, 234], [80, 270], [120, 270]], true], { width: 3 }),
    add_(0, 'roller', 'circle', [700, 250, 16], { width: 3 }),
    line(0, 'pin-ground', [70, 275, 130, 275]), line(0, 'roller-ground', [670, 270, 730, 270]),
    text(0, 'A', 100, 310, 'A: pin'), text(0, 'B', 700, 310, 'B: roller'),
    text(0, 'span', 400, 365, 'L = 8 m; x measured from A'),
    setCaption(50, 'explain', 'Ideal end pin and vertical roller; static vertical point loads; self-weight ignored. No settlement or deflection is modeled. Force arrows are schematic.'),
  ];
  b.pointLoads.forEach((load, i) => {
    model.push(add_(90, `load-${i}`, 'arrow', [xOf(load.xM), 120, xOf(load.xM), 222, 10], { width: 3 }),
      text(90, `load-label-${i}`, xOf(load.xM), 90, `${load.downKn} kN at ${load.xM} m`));
  });
  model.push(setCaption(90, 'explain', 'Two downward loads: 12 kN at x = 2 m and 4 kN at x = 6 m.'),
    setCaption(160, 'explain', 'About A: RB times 8 = 12 times 2 + 4 times 6 = 48 kN m. Thus RB = 6 kN.'),
    add_(160, 'right-reaction', 'arrow', [700, 460, 700, 330, 10], { width: 3 }),
    text(160, 'right-value', 650, 500, `RB = ${fmt(b.reactionRightKn)} kN`),
    setCaption(240, 'explain', 'Upward force balance: RA + RB = 16 kN, so RA = 10 kN. The loads are nearer A overall.'),
    add_(240, 'left-reaction', 'arrow', [100, 460, 100, 330, 10], { width: 3 }),
    text(240, 'left-value', 150, 500, `RA = ${fmt(b.reactionLeftKn)} kN`));

  const diagram = (id, heading, graph, units, explanation, recap) => {
    const events = [title(heading), caption(0, 'explain', explanation),
      line(0, 'x-axis', [100, 300, 730, 300], 2), line(0, 'y-axis', [100, 450, 100, 140], 2),
      text(0, 'zero', 65, 310, '0'), text(0, 'x-label', 400, 510, 'x (m) from A'),
      text(0, 'y-label', 400, 100, `${units}; positive plotted upward`),
    ];
    [0, 2, 6, 8].forEach(x => events.push(text(0, `x-${x}`, xOf(x), 480, `${x}`)));
    graph.points.slice(1).forEach((p, i) => {
      const prev = graph.points[i];
      events.push(line(50, `segment-${i}`, [...prev, ...p]), reveal(50, `segment-${i}`, 10, 0));
    });
    // Values and explicit scale preserve meaning even when the plot auto-scales.
    events.push(setCaption(140, 'explain', recap),
      text(0, 'scale', 400, 550, `Vertical scale: 130 px = ${fmt(130 * graph.unitsPerPixel)} ${units}`));
    if (id === 'moment') {
      events.push(text(100, 'peak', 400, 140, `Peak = ${fmt(b.peakMoment.knM)} kN m at x = ${fmt(b.peakMoment.xM)} m`));
    }
    return { id, title: heading, durationTicks: 280, view: [800, 590], events };
  };
  return lesson({
    id: 'statics-authoring-beam', title: 'Beam reactions, shear and bending moment', subject: 'Physics', chapter: 'Static equilibrium',
    objectives: ['Use force and moment balance to find reactions', 'Read shear jumps and a sagging-positive moment diagram'],
    sourceRefs: ['Original worked example derived from sum of vertical forces = 0 and sum of moments = 0; checked by hand and with solveBeam.'],
    scenes: [
      { id: 'reactions', title: 'Reactions', durationTicks: 340, view: [800, 590], events: model },
      diagram('shear', 'Shear: each downward load makes a drop', b.shearGraph, 'kN',
        'V is the upward reaction minus downward loads to the left. At a load, use the value just to its right. External sections are zero.',
        'V = +10 kN for 0 < x < 2; -2 kN for 2 < x < 6; -6 kN for 6 < x < 8. RB returns it to zero. Coincident x coordinates show jumps, not ramps.'),
      diagram('moment', 'Bending moment: area under the shear diagram', b.momentGraph, 'kN m',
        'Sagging moment is positive. With point loads only, V is constant between loads, so M is a straight line on each interval.',
        'M(0) = 0; M(2) = 10 times 2 = 20; M(6) = 20 - 2 times 4 = 12; M(8) = 12 - 6 times 2 = 0 kN m. Educational equilibrium model only; not for structural design or safety approval.'),
    ],
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = fileURLToPath(new URL('../../local/lessons/statics-authoring-beam.json', import.meta.url));
  console.log('Wrote unreviewed draft:', write(path, buildBeamExample()));
}
