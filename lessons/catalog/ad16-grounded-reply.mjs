// The pasted reply for build-ad16-grounded.mjs: written once by a coding agent from the printed prompt, using only the figures in the three
// retrieved (synthetic) records: 18 and 54 teeth, module 10 mm, ratio 3, opposite senses. Pitch radii 90 mm and 270 mm; centres 360 mm apart.
// The 12 turns per minute shown for the driver is an illustrative speed chosen for viewing, and the lesson says so.
const object = (id, generator, params, parent, at, turn = 0) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, ...(parent ? { parent } : {}), transform: [...at, 0, 0, turn, 1000, 1000, 1000] });
const paint = (id, rgb) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'PAINT', rgb, finish: [250, 300, 1000] });
const spin = (id, milliRpm) => ({ tick: 20, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration: 280, params: [0, 0, 1000, milliRpm] });
const say = (tick, text) => ({ tick, op: 'SET_TEXT', id: 'say', text });

export const groundedReply = {
  schemaVersion: 1,
  metadata: { lessonId: 'ad16-grounded', revision: 1, title: 'Why the larger gear turns more slowly', locale: 'en-IN', classLevel: 9, subject: 'Physics', chapter: 'Machines', division: 'A', objectives: ['Relate the tooth counts of two meshed spur gears to their speeds and directions'], sourceRefs: ['Synthetic demonstration records demo-gear-driver, demo-gear-driven and demo-gear-mesh, revision 1.'], layout: 0 },
  main: ['stage'],
  scenes: [{
    id: 'stage', title: 'A meshed pair: 18 and 54 teeth', durationTicks: 300, view: [1280, 720],
    events: [
      { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: [150000, 180000, 1150000], lookAt: [90000, 0, 0], lens: 400 },
      object('shaftA', 'GROUP', [], null, [-180000, 0, 0]), object('driver', 'GEAR', [18, 10000, 40000], 'shaftA', [0, 0, 0]),
      object('shaftB', 'GROUP', [], null, [180000, 0, 0]), object('driven', 'GEAR', [54, 10000, 40000], 'shaftB', [0, 0, 0], 33),
      object('markA', 'BOX', [24000, 24000, 20000], 'driver', [50000, 0, 40000]),
      object('markB', 'BOX', [30000, 30000, 20000], 'driven', [190000, 0, 40000]),
      paint('driver', 0x1e88e5), paint('driven', 0x90a4ae), paint('markA', 0xffffff), paint('markB', 0xe53935),
      { tick: 0, op: 'ADD', id: 'say', kind: 'reflowText', geom: [2, 0, 'Two meshed spur gears with the same tooth size: 18 teeth and 54 teeth. Schematic tooth shape.'] },
      { tick: 0, op: 'SPATIAL_LABEL', id: 'driver', text: 'Driver: 18 teeth', duration: 300 },
      { tick: 0, op: 'SPATIAL_LABEL', id: 'driven', text: 'Driven: 54 teeth', duration: 300 },
      spin('driver', 12000), spin('driven', -4000),
      say(20, 'The teeth pass the meshing point one for one, so the gears turn in opposite directions.'),
      say(110, 'In one turn the driver passes 18 teeth. That moves the 54-tooth gear only 18 of its 54 teeth: one third of a turn.'),
      say(200, '54 / 18 = 3, so the driver turns three times for one turn of the large gear. Here 12 turns a minute becomes 4 (an illustrative speed).'),
    ],
  }],
  questions: [], simulations: [], narration: [],
};
