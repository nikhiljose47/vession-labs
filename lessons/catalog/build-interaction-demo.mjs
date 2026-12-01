import { readFile, writeFile } from 'node:fs/promises';
const lesson = JSON.parse(await readFile(new URL('../../local/lessons/showcase-physics.json', import.meta.url), 'utf8'));
lesson.metadata.lessonId = 'showcase-direct-manipulation';
lesson.metadata.title = 'Rotate and resize the teaching objects';
lesson.metadata.objectives = ['Rotate the rectangle directly, then resize the circle.'];
lesson.simulations = [{ id: 'controls', templateId: 1,
  variables: [[0, 'Angle in degrees', 0, 360000, 1000, 0], [1, 'Circle radius', 20000, 100000, 1000, 50000]],
  bindings: [['turn', 10, [1, 0]], ['size', 3, [1, 1]]],
  description: 'Angle and radius are bounded inputs. Seek or restart restores the authored values.' }];
const cue = (interaction, object, variable, bounds, flags, prompt) => ({ tick: interaction === 1 ? 10 : 70,
  op: 'INTERACT', interaction, mode: 8, object, target: 'controls', flags, snap: variable, bounds, prompt,
  success: 'Updated. Continue to the next example.', retry: 'Drag the object, use arrow keys then Enter, or Skip.' });
lesson.scenes[0].events = [
  { tick: 0, op: 'ADD', id: 'heading', kind: 'reflowText', geom: [1, 0, 'Direct rotation and resizing. Keyboard arrows change the value; Enter finishes; Skip continues.'] },
  { tick: 0, op: 'ADD', id: 'turn', kind: 'rect', geom: [135, 200, 130, 70, 0], style: { fill: 'white', width: 3 } },
  { tick: 0, op: 'ADD', id: 'size', kind: 'circle', geom: [450, 235, 50], style: { fill: 'white', width: 3 } },
  { tick: 0, op: 'ADD', id: 'formula', kind: 'formula', geom: [2, 0, 'A = \\pi r^2'] },
  { tick: 0, op: 'SIM_START', sim: 'controls', policy: 2 },
  cue(1, 'turn', 0, [100, 135, 300, 335], 17, 'Turn the rectangle by dragging around its centre.'),
  cue(2, 'size', 1, [350, 135, 550, 335], 1, 'Resize the circle by dragging away from its centre.'),
];
await writeFile(new URL('../../local/lessons/showcase-direct-manipulation.json', import.meta.url), JSON.stringify(lesson, null, 2) + '\n');
