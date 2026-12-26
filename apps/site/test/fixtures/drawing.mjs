// Two hand-made Teacher replies that use basic 3D and layered 2.5D. Fixtures: they prove the path from a reply to the player, not what an AI will write.
const board = (id, tick, x, y, text) => ({ tick, op: 'ADD', id, kind: 'diagramText', layer: 20, geom: [x, y, text, 1], style: { color: '#175B9C', fontSize: [1, 32], extended: { fontWeight: 700 } } });
const beat = (id, fromTick, toTick, mode, cueIndex, newIds, readingIds, pose, focusIds = []) => ({ id, fromTick, toTick, mode, cueIndex, newIds, readingIds, contextIds: [], focusIds, pose });
/** Turn the example of a prepared request into a reply of the asked drawing mode, with the request's own ids kept. */
export function drawingReply(example, visual) {
  const r = JSON.parse(example), s = r.lesson.scenes[0], says = (i, text) => { r.lesson.narration[i].text = text; };
  // only the envelope and the ids of the example are used, so any subject's example will do
  Object.assign(s, { id: 'depth', durationTicks: 600, view: [1280, 720] }); r.lesson.scenes = [s]; r.lesson.main = ['depth']; r.lesson.questions = []; r.teaching = [{ sceneIndex: 0, beats: [] }];
  r.lesson.narration = [0, 300, 500].map((startTick, i) => ({ id: `depth-n${i + 1}`, scene: 'depth', startTick, durationTicks: 60, text: '', audio: null, offsetTicks: 0 }));
  if (visual === 'solid') {
    r.lesson.metadata.title = 'A cone from every side'; s.title = 'Cone';
    says(0, 'This is a cone. It has a flat circular base and one apex.'); says(1, 'The height goes from the centre of the base straight up to the apex. Here it is 4 cm.'); says(2, 'The volume is one third of base area times height. With radius 3 and height 4 that is 12 pi cubic centimetres.');
    s.events = [{ tick: 0, op: 'ADD', id: 'cone', kind: 'primitive3d', layer: 5, geom: [640, 190, 320, 300, 4, [3, 4]], style: { color: '#175B9C', width: 4 } }, { tick: 0, op: 'ANIMATE', id: 'cone', property: 5, to: [350, 250], duration: 0, easing: 0 },
      { tick: 100, op: 'ANIMATE', id: 'cone', property: 5, to: [3950, 250], duration: 60, easing: 0 }, board('r-t', 200, 800, 540, 'radius 3 cm, height 4 cm'), board('v-t', 400, 800, 590, 'V = 1/3 × 9π × 4 = 12π cm³')];
    r.teaching[0].beats = [beat('cone', 0, 100, 'coach', 0, ['cone'], [], 'explaining'), beat('turn', 100, 200, 'observe', null, [], [], 'pointing', ['cone']), beat('size', 200, 300, 'board', null, ['r-t'], ['r-t'], 'explaining'), beat('height', 300, 400, 'coach', 1, [], [], 'explaining'), beat('volume', 400, 500, 'board', null, ['v-t'], ['v-t'], 'pointing'), beat('recap', 500, 600, 'coach', 2, [], [], 'celebrating')];
  } else {
    r.lesson.metadata.title = 'Near things seem to move faster'; s.title = 'Depth';
    says(0, 'Look at three rows of posts: far, middle and near.'); says(1, 'We moved to the right. Every row slid left, and the near row slid most.'); says(2, 'This apparent shift is called parallax. The nearer the object, the larger the shift.');
    const rows = [['far', 1, 250, 40, '#9FB6C9', 1], ['mid', 2, 330, 70, '#5E88AD', 5], ['near', 3, 440, 110, '#175B9C', 10]];
    s.events = rows.flatMap(([id, layer, y, h, color]) => [{ tick: 0, op: 'ADD', id, kind: 'group', layer, geom: [0, 0, 1280, 720, 0, 1280, 720] }, ...[0, 1, 2].map((k) => ({ tick: 0, op: 'ADD', id: `${id}${k}`, kind: 'rect', layer, parent: id, geom: [800 + k * 130, y, Math.round(h / 3), h, 0], style: { fill: color, color, width: 1 } }))]);
    s.events.push(...rows.map(([id, , , , , d]) => ({ tick: 100, op: 'ANIMATE', id, property: 1, to: [-Math.round(150 * (0.2 + 0.08 * d)), 0], duration: 50, easing: 0 })), board('far-t', 200, 860, 215, 'far: small shift'), board('near-t', 400, 860, 600, 'near: large shift'));
    r.teaching[0].beats = [beat('rows', 0, 100, 'coach', 0, rows.flatMap(([id]) => [id, `${id}0`, `${id}1`, `${id}2`]), [], 'explaining'), beat('move', 100, 200, 'observe', null, [], [], 'pointing', ['near']), beat('far-name', 200, 300, 'board', null, ['far-t'], ['far-t'], 'explaining'), beat('why', 300, 400, 'coach', 1, [], [], 'explaining'), beat('near-name', 400, 500, 'board', null, ['near-t'], ['near-t'], 'pointing'), beat('recap', 500, 600, 'coach', 2, [], [], 'celebrating')];
  }
  return JSON.stringify(r);
}
