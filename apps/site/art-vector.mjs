// Original vector art written for this repository (docs/creator/assets.md): one character family whose hair, clothes,
// pose and expression are separate parts, and a set of foreground props. Pure data; colours are #RRGGBB.
export const rect = (x, y, w, h, r, fill, extra = {}) => ['rect', [x, y, w, h, r], { fill, color: fill, width: 1, ...extra }];
export const circle = (cx, cy, r, fill, extra = {}) => ['circle', [cx, cy, r], { fill, color: fill, width: 1, ...extra }];
export const path = (commands, fill, color = fill, width = 1) => ['path', [commands], { ...(fill ? { fill } : {}), color, width }];
export const M = (x, y) => [0, x, y]; export const L = (x, y) => [1, x, y]; export const Q = (cx, cy, x, y) => [2, cx, cy, x, y]; export const Z = [4];
export const poly = (points, fill) => path([M(...points[0]), ...points.slice(1).map((p) => L(...p)), Z], fill);
const stroke = (points, colour, width) => path([M(...points[0]), ...(points.length === 3 ? [Q(...points[1], ...points[2])] : points.slice(1).map((p) => L(...p)))], null, colour, width);

export const POSES = Object.freeze({ stand: 'Standing', wave: 'Waving', point: 'Pointing', hold: 'Holding', cheer: 'Cheering' });
export const EXPRESSIONS = Object.freeze({ neutral: 'Neutral', happy: 'Happy', concerned: 'Concerned', surprised: 'Surprised', thinking: 'Thinking' });

// Shoulder -> elbow -> hand for the left and right arm, in a 240 x 360 box.
const ARMS = {
  stand: [[[66, 132], [42, 180], [48, 228]], [[154, 132], [178, 180], [172, 228]]],
  wave: [[[66, 132], [42, 180], [48, 228]], [[154, 132], [212, 140], [208, 66]]],
  point: [[[66, 132], [42, 180], [48, 228]], [[154, 134], [190, 150], [234, 120]]],
  hold: [[[66, 132], [34, 196], [92, 190]], [[154, 132], [186, 196], [128, 190]]],
  cheer: [[[66, 130], [20, 110], [24, 46]], [[154, 130], [200, 110], [196, 46]]],
};

const HAIR = {
  short: (c) => [path([M(68, 58), Q(64, 8, 114, 10), Q(160, 12, 152, 62), Q(132, 34, 110, 34), Q(86, 34, 68, 58), Z], c)],
  long: (c) => [path([M(70, 56), Q(66, 6, 112, 8), Q(158, 8, 154, 60), L(166, 138), Q(148, 146, 140, 132), L(144, 56), Q(128, 34, 110, 34), Q(88, 36, 80, 58), L(80, 132), Q(70, 146, 54, 138), Z], c)],
  bun: (c) => [circle(110, 12, 20, c), path([M(70, 56), Q(66, 16, 110, 16), Q(156, 16, 150, 58), Q(132, 36, 110, 36), Q(88, 36, 70, 56), Z], c)],
  cap: (c) => [path([M(68, 46), Q(70, 6, 110, 8), Q(150, 8, 152, 46), Z], c), rect(104, 38, 72, 10, 5, c)],
  scarf: (c) => [path([M(62, 60), Q(56, 4, 112, 4), Q(166, 4, 158, 66), L(168, 130), Q(144, 140, 132, 118), Q(160, 40, 110, 36), Q(62, 40, 88, 118), Q(74, 140, 52, 130), Z], c)],
};

function face(expression, ink) {
  const eyes = expression === 'surprised' ? [circle(96, 58, 7, ink), circle(124, 58, 7, ink)] : [circle(96, 60, 4, ink), circle(124, 60, 4, ink)];
  const brows = {
    neutral: [], happy: [],
    concerned: [stroke([[86, 52], [102, 45]], ink, 3), stroke([[118, 45], [134, 52]], ink, 3)],
    surprised: [stroke([[86, 44], [96, 36], [106, 44]], ink, 3), stroke([[114, 44], [124, 36], [134, 44]], ink, 3)],
    thinking: [stroke([[86, 48], [106, 48]], ink, 3), stroke([[116, 44], [132, 38]], ink, 3)],
  }[expression];
  const mouth = {
    neutral: [stroke([[100, 80], [120, 80]], ink, 3)],
    happy: [path([M(94, 74), Q(110, 98, 126, 74), Z], '#7A2E2E', ink, 3)],
    concerned: [stroke([[96, 86], [110, 72], [124, 86]], ink, 3)],
    surprised: [circle(110, 82, 8, '#7A2E2E')],
    thinking: [stroke([[100, 82], [112, 76], [122, 78]], ink, 3)],
  }[expression];
  return [...eyes, ...brows, ...mouth];
}

/** hair style, hair, top, trousers, skin */
const CAST = {
  'person-student': ['Student', 'short', '#2B1B12', null, '#34495E', '#C68B59'],
  'person-adult': ['Adult at work', 'short', '#5A4636', '#2E7D6B', '#22303C', '#C68B59'],
  'person-teacher': ['Teacher', 'bun', '#3A2418', '#8E4585', '#2F2F46', '#B97C4B'],
  'person-reporter': ['Reporter', 'long', '#1F140E', '#2E6F95', '#2B2B2B', '#E0AC69'],
  'person-doctor': ['Doctor', 'short', '#4A4A4A', '#E8EEF2', '#35506B', '#8D5524'],
  'person-shopkeeper': ['Shopkeeper', 'cap', '#B5473A', '#D9A441', '#4A3B2A', '#C68642'],
  'person-elder': ['Elder', 'bun', '#CFCFCF', '#7B8F6A', '#4B4B5A', '#D2A679'],
  'person-child': ['Child', 'short', '#1B1B1B', '#F2B84B', '#2E6F95', '#C68B59'],
  'person-volunteer': ['Volunteer', 'scarf', '#6B4C9A', '#3E8E5B', '#33333F', '#B97C4B'],
  'person-worker': ['Delivery worker', 'cap', '#2E6F95', '#E4572E', '#22303C', '#8D5524'],
};

function person(id, tokens, { pose = 'stand', expression = 'neutral' } = {}) {
  const [, style, hair, top, trousers, skin] = CAST[id];
  const shirt = top ?? tokens.accent;
  const arm = ([a, b, c]) => [stroke([a, b, c], shirt, 22), circle(c[0], c[1], 12, skin)];
  const [left, right] = ARMS[pose] ?? ARMS.stand;
  return [
    rect(76, 232, 30, 118, 8, trousers), rect(116, 232, 30, 118, 8, trousers), rect(66, 340, 46, 18, 8, tokens.ink), rect(114, 340, 46, 18, 8, tokens.ink),
    path([M(54, 130), Q(60, 100, 110, 100), Q(160, 100, 166, 130), L(158, 244), L(62, 244), Z], shirt),
    rect(98, 84, 24, 26, 6, skin), circle(110, 56, 40, skin), ...HAIR[style](hair), ...face(EXPRESSIONS[expression] ? expression : 'neutral', '#1F1A17'),
    ...arm(left), ...arm(right),
  ];
}

const people = Object.fromEntries(Object.entries(CAST).map(([id, [label]]) => [id, { label, role: 'subject', group: 'Drawn characters', posable: true, size: [240, 360], parts: (t, opts) => person(id, t, opts) }]));

const wheel = (x, y, ink) => [circle(x, y, 26, ink), circle(x, y, 11, '#C9CED4')];
const prop = (label, parts) => ({ label, role: 'foreground', group: 'Props', size: [200, 200], parts });
const props = {
  'prop-phone': prop('Phone', (t) => [rect(60, 20, 80, 160, 16, t.ink), rect(68, 36, 64, 118, 4, '#BFE3F0'), circle(100, 168, 6, '#FFFFFF')]),
  'prop-laptop': prop('Laptop', (t) => [rect(36, 40, 128, 90, 8, t.ink), rect(46, 50, 108, 70, 4, '#BFE3F0'), poly([[22, 134], [178, 134], [196, 160], [4, 160]], '#8A929C')]),
  'prop-newspaper': prop('Newspaper', (t) => [rect(30, 40, 140, 130, 4, '#FFFFFF', { color: t.ink, width: 3 }), rect(42, 54, 116, 18, 2, t.ink), rect(42, 84, 52, 48, 2, '#AAB2BB'), rect(104, 86, 54, 6, 2, t.ink), rect(104, 102, 54, 6, 2, t.ink), rect(104, 118, 40, 6, 2, t.ink), rect(42, 146, 116, 6, 2, t.ink)]),
  'prop-microphone': prop('Microphone', (t) => [circle(100, 56, 36, '#8A929C'), rect(86, 88, 28, 70, 8, t.ink), rect(94, 158, 12, 22, 0, t.ink), rect(66, 176, 68, 12, 6, t.ink)]),
  'prop-cup': prop('Cup', (t) => [stroke([[140, 90], [186, 120], [140, 144]], t.accent, 12), path([M(50, 70), L(146, 70), L(136, 170), Q(98, 186, 60, 170), Z], t.accent), stroke([[84, 56], [70, 36], [86, 16]], '#AAB2BB', 6), stroke([[112, 56], [98, 36], [114, 16]], '#AAB2BB', 6)]),
  'prop-bottle': prop('Water bottle', () => [rect(80, 16, 40, 22, 6, '#1F4E79'), path([M(76, 38), L(124, 38), Q(146, 60, 144, 90), L(144, 180), Q(100, 196, 56, 180), L(56, 90), Q(54, 60, 76, 38), Z], '#4BA3E3'), rect(58, 108, 84, 36, 2, '#EAF6FF')]),
  'prop-chair': prop('Chair', () => [rect(50, 20, 22, 110, 6, '#8D5B3A'), rect(50, 112, 100, 20, 6, '#A9714B'), rect(54, 132, 14, 60, 0, '#6F4529'), rect(132, 132, 14, 60, 0, '#6F4529')]),
  'prop-lamp': prop('Lamp', (t) => [poly([[66, 26], [134, 26], [160, 90], [40, 90]], '#F2B84B'), rect(95, 90, 10, 86, 0, t.ink), rect(60, 176, 80, 14, 7, t.ink)]),
  'prop-clock': prop('Clock', (t) => [circle(100, 100, 80, t.ink), circle(100, 100, 68, '#FFFFFF'), stroke([[100, 100], [100, 48]], t.ink, 8), stroke([[100, 100], [136, 112]], t.accent, 8), circle(100, 100, 8, t.ink)]),
  'prop-tree': prop('Tree', () => [rect(88, 110, 24, 82, 4, '#8D5B3A'), circle(100, 72, 54, '#3E8E5B'), circle(62, 100, 36, '#2F6E46'), circle(140, 100, 36, '#4FA66B')]),
  'prop-bush': prop('Bush', () => [circle(60, 150, 38, '#2F6E46'), circle(140, 150, 38, '#3E8E5B'), circle(100, 126, 50, '#4FA66B'), rect(24, 150, 152, 40, 18, '#3E8E5B')]),
  'prop-car': prop('Car', (t) => [path([M(14, 140), L(24, 108), Q(48, 104, 62, 70), Q(100, 62, 144, 72), L(166, 106), Q(190, 112, 190, 140), Z], t.accent), poly([[70, 80], [98, 78], [98, 104], [56, 104]], '#BFE3F0'), poly([[108, 78], [136, 82], [150, 104], [108, 104]], '#BFE3F0'), ...wheel(56, 146, t.ink), ...wheel(150, 146, t.ink)]),
  'prop-bus': prop('Bus', (t) => [rect(8, 52, 184, 96, 16, '#E8A33D'), ...[22, 62, 102, 142].map((x) => rect(x, 66, 32, 34, 4, '#BFE3F0')), rect(8, 116, 184, 10, 0, t.ink), ...wheel(48, 150, t.ink), ...wheel(152, 150, t.ink)]),
  'prop-bicycle': prop('Bicycle', (t) => [circle(48, 140, 38, '#FFFFFF', { color: t.ink, width: 7 }), circle(152, 140, 38, '#FFFFFF', { color: t.ink, width: 7 }), path([M(48, 140), L(82, 92), L(134, 92), L(100, 140), Z, M(100, 140), L(82, 92), M(134, 92), L(152, 140), M(134, 92), L(126, 70), L(146, 68), M(82, 92), L(76, 76), L(94, 76)], null, t.accent, 7)]),
  'prop-house': prop('House', (t) => [rect(40, 92, 120, 96, 4, '#F3DFC1'), poly([[24, 96], [100, 28], [176, 96]], t.accent), rect(86, 132, 30, 56, 4, '#8D5B3A'), rect(52, 112, 24, 24, 2, '#2E6F95'), rect(124, 112, 24, 24, 2, '#2E6F95')]),
  'prop-school': prop('School', (t) => [rect(16, 90, 168, 100, 4, '#D9A441'), poly([[60, 90], [100, 46], [140, 90]], '#B5473A'), rect(96, 14, 5, 34, 0, t.ink), poly([[101, 14], [128, 22], [101, 30]], t.accent), rect(86, 138, 28, 52, 2, '#6F4529'), ...[28, 58, 120, 150].map((x) => rect(x, 108, 22, 24, 2, '#FFF4E0'))]),
  'prop-shop': prop('Shop', (t) => [rect(24, 60, 152, 130, 4, '#2E6F95'), rect(16, 56, 168, 30, 6, t.accent), ...[16, 58, 100, 142].map((x) => path([M(x, 86), Q(x + 21, 112, x + 42, 86), Z], '#FFFFFF')), rect(40, 120, 70, 46, 2, '#BFE3F0'), rect(124, 118, 36, 72, 2, '#FFF4E0')]),
  'prop-bench': prop('Bench', (t) => [rect(14, 76, 172, 16, 6, '#A9714B'), rect(14, 102, 172, 16, 6, '#A9714B'), rect(8, 130, 184, 18, 6, '#8D5B3A'), rect(28, 148, 12, 42, 0, t.ink), rect(160, 148, 12, 42, 0, t.ink)]),
  'prop-signpost': prop('Signpost', (t) => [rect(94, 30, 12, 160, 4, '#6F4529'), poly([[40, 44], [150, 44], [176, 62], [150, 80], [40, 80]], t.accent), poly([[162, 96], [54, 96], [28, 114], [54, 132], [162, 132]], '#2E6F95')]),
  'prop-mailbox': prop('Mailbox', (t) => [rect(92, 110, 16, 80, 0, t.ink), path([M(44, 120), L(44, 70), Q(44, 30, 100, 30), Q(156, 30, 156, 70), L(156, 120), Z], '#B5473A'), rect(68, 66, 64, 12, 6, '#FFF4E0')]),
  'prop-key': prop('Key', () => [circle(60, 100, 42, '#D9A441'), circle(60, 100, 18, '#FFFFFF'), rect(96, 90, 94, 20, 4, '#D9A441'), rect(150, 110, 14, 28, 2, '#D9A441'), rect(176, 110, 14, 20, 2, '#D9A441')]),
  'prop-bulb': prop('Idea bulb', (t) => [circle(100, 82, 58, '#FFD54A'), rect(76, 128, 48, 40, 6, '#8A929C'), rect(84, 168, 32, 14, 7, t.ink), stroke([[82, 78], [100, 108], [118, 78]], '#B8860B', 6)]),
  'prop-umbrella': prop('Umbrella', (t) => [path([M(16, 96), Q(100, -16, 184, 96), Q(156, 78, 128, 96), Q(100, 78, 72, 96), Q(44, 78, 16, 96), Z], t.accent), stroke([[100, 88], [100, 172]], t.ink, 8), stroke([[100, 172], [100, 194], [76, 178]], t.ink, 8)]),
  'prop-ball': prop('Ball', () => [circle(100, 120, 68, '#E4572E'), stroke([[36, 100], [100, 140], [164, 100]], '#FFFFFF', 10)]),
  'prop-apple': prop('Apple', () => [path([M(100, 70), Q(40, 40, 36, 108), Q(40, 178, 100, 170), Q(160, 178, 164, 108), Q(160, 40, 100, 70), Z], '#C0392B'), stroke([[100, 70], [100, 36]], '#6F4529', 8), path([M(104, 44), Q(132, 16, 152, 34), Q(130, 60, 104, 44), Z], '#3E8E5B')]),
  'prop-globe': prop('Globe', (t) => [circle(100, 84, 66, '#4BA3E3'), path([M(62, 52), Q(104, 28, 112, 62), Q(80, 74, 94, 100), Q(60, 110, 62, 52), Z], '#4FA66B'), path([M(120, 90), Q(158, 78, 152, 112), Q(130, 136, 120, 90), Z], '#4FA66B'), rect(94, 150, 12, 30, 0, t.ink), rect(58, 178, 84, 14, 7, t.ink)]),
  'prop-flag': prop('Flag', (t) => [rect(48, 16, 10, 178, 4, t.ink), path([M(58, 24), Q(98, 6, 130, 28), Q(152, 42, 180, 30), L(180, 98), Q(150, 114, 126, 96), Q(98, 76, 58, 94), Z], t.accent)]),
  'prop-camera': prop('Camera', (t) => [rect(24, 62, 152, 106, 14, t.ink), rect(58, 42, 48, 24, 6, t.ink), circle(100, 116, 40, '#8A929C'), circle(100, 116, 24, '#2E6F95'), circle(154, 82, 8, '#FFD54A')]),
  'prop-envelope': prop('Envelope', (t) => [rect(24, 52, 152, 108, 6, '#FFFFFF', { color: t.ink, width: 5 }), path([M(24, 54), L(100, 116), L(176, 54)], null, t.accent, 6)]),
  'prop-trophy': prop('Trophy', () => [stroke([[58, 44], [12, 56], [66, 100]], '#D9A441', 10), stroke([[142, 44], [188, 56], [134, 100]], '#D9A441', 10), path([M(52, 26), L(148, 26), Q(146, 116, 100, 120), Q(54, 116, 52, 26), Z], '#F2B84B'), rect(90, 118, 20, 40, 0, '#D9A441'), rect(60, 156, 80, 30, 4, '#8D5B3A')]),
};

export const VECTOR_ASSETS = Object.freeze({ ...people, ...props });
