// Maya, an original flat-illustration character (fictional; drawn here, in the spirit of the CC0 Open Peeps linework, using none of its art).
// One small 3D skeleton is turned and projected, so front, three-quarter and side views of a pose stay consistent by construction.
//   npm run build && node lessons/catalog/build-cf02-maya.mjs      -> local/cf02/maya/*.svg and sheet.png
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { BrowserSession, findBrowser } from '../../tools/caretaker/dist/cdp.js';

const INK = '#2a2430', SKIN = '#c98a64', HAIR = '#2f2230', TOP = '#e0a82e', TROUSERS = '#2f5d62', SHOE = '#b6483a', BOOK = '#3f6fb5';
export const VIEWS = { front: 0, quarter: 40, side: 90 };

// x = her left (screen right when facing us), y = up from the floor, z = forward.
const stand = { neck: [0, 300, 0], head: [0, 372, 4], hip: [0, 170, 0], ls: [38, 282, 0], rs: [-38, 282, 0], le: [54, 222, 2], re: [-54, 222, 2], lh: [58, 164, 8], rh: [-58, 164, 8], lk: [21, 90, 2], rk: [-21, 90, 2], lf: [23, 8, 0], rf: [-23, 8, 0] };
const pose = (changes) => ({ ...stand, ...changes });
export const POSES = {
  stand,
  walk: pose({ le: [48, 224, -26], lh: [48, 172, -46], re: [-48, 228, 28], rh: [-46, 190, 58], lk: [20, 96, 32], lf: [20, 12, 56], rk: [-20, 88, -20], rf: [-20, 22, -60] }),
  reach: pose({ head: [0, 366, 16], neck: [0, 296, 8], le: [46, 262, 46], lh: [24, 252, 100] }),
  hold: pose({ le: [52, 218, 16], re: [-52, 218, 16], lh: [24, 232, 52], rh: [-24, 232, 52], book: true }),
  relieved: pose({ head: [0, 374, -4], le: [58, 222, 14], lh: [12, 256, 40] }),
};
const FACES = {
  neutral: { brow: [0, 0], eye: 4.2, mouth: (w) => `q ${w} 6 ${w * 2} 0` },
  worry: { brow: [-8, 2], eye: 4.2, mouth: (w) => `q ${w} -9 ${w * 2} 0` },
  surprise: { brow: [0, -9], eye: 6, open: true },
  relief: { brow: [2, -2], eye: 0, mouth: (w) => `q ${w} 15 ${w * 2} 0` },
};
export const EXPRESSIONS = Object.keys(FACES);

export function maya({ view = 'front', posture = 'stand', face = 'neutral', head: headOnly = false } = {}) {
  const yaw = (VIEWS[view] * Math.PI) / 180, cos = Math.cos(yaw), sin = Math.sin(yaw);
  const j = POSES[posture];
  /** Turn about the vertical axis and drop depth; `d` orders the drawing, near last. */
  const at = ([x, y, z]) => ({ x: 200 + x * cos + z * sin, y: 450 - y, d: z * cos - x * sin });
  const p = Object.fromEntries(Object.entries(j).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, at(v)]));
  const stroke = (points, width, colour) => {
    const d = points.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ');
    return `<path d="${d}" stroke="${INK}" stroke-width="${width + 6}"/><path d="${d}" stroke="${colour}" stroke-width="${width}"/>`;
  };
  const dot = (q, r, colour) => `<circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="${r}" fill="${colour}" stroke="${INK}" stroke-width="3"/>`;
  const arm = (s) => ({ d: (p[`${s}e`].d + p[`${s}h`].d) / 2, svg: stroke([p[`${s}s`], p[`${s}e`]], 20, TOP) + stroke([p[`${s}e`], p[`${s}h`]], 15, TOP) + dot(p[`${s}h`], 10, SKIN) });
  const leg = (s) => {
    const side = s === 'l' ? 1 : -1, hip = at([side * 18, j.hip[1], j.hip[2]]), foot = j[`${s}f`], toe = at([foot[0] + side * 3, foot[1], foot[2] + 24]);
    return { d: p[`${s}k`].d, svg: stroke([hip, p[`${s}k`], p[`${s}f`]], 27, TROUSERS) + stroke([p[`${s}f`], toe], 17, SHOE) };
  };
  // The torso is a slab with some depth, so it keeps a body's width seen from the side.
  const half = (w, deep) => Math.abs(w * cos) + Math.abs(deep * sin);
  const torso = () => {
    const n = p.neck, h = p.hip, top = half(40, 22), low = half(30, 19);
    return `<path d="M${n.x - top * 0.45} ${n.y + 6} Q${n.x - top - 4} ${n.y + 10} ${n.x - top} ${n.y + 34} L${h.x - low} ${h.y} Q${h.x} ${h.y + 14} ${h.x + low} ${h.y} L${n.x + top} ${n.y + 34} Q${n.x + top + 4} ${n.y + 10} ${n.x + top * 0.45} ${n.y + 6} Q${n.x} ${n.y + 22} ${n.x - top * 0.45} ${n.y + 6} Z" fill="${TOP}" stroke="${INK}" stroke-width="3"/>`;
  };
  const H = p.head, R = 52;
  /** A point on the face, `a` degrees round from the nose; null once it has turned out of sight. */
  const onFace = (a, dy, out = 0.86) => {
    const turn = ((a + VIEWS[view]) * Math.PI) / 180;
    return Math.cos(turn) < -0.05 ? null : { x: H.x + Math.sin(turn) * R * out, y: H.y + dy, k: Math.max(0.25, Math.cos(turn)) };
  };
  const f = FACES[face];
  const eye = (a, inner) => {
    const e = onFace(a, 2);
    if (!e) return '';
    const brow = `<path d="M${e.x - 9 * e.k} ${e.y - 15 + (inner < 0 ? f.brow[1] : f.brow[0] + f.brow[1])} L${e.x + 9 * e.k} ${e.y - 15 + (inner < 0 ? f.brow[0] + f.brow[1] : f.brow[1])}" stroke="${INK}" stroke-width="3.5"/>`;
    return brow + (f.eye ? `<ellipse cx="${e.x}" cy="${e.y}" rx="${f.eye * Math.max(0.6, e.k)}" ry="${f.eye * 1.15}" fill="${INK}"/>` : `<path d="M${e.x - 6 * e.k} ${e.y + 1} q ${6 * e.k} -7 ${12 * e.k} 0" stroke="${INK}" stroke-width="3.5" fill="none"/>`);
  };
  const mouthAt = onFace(0, 27, 0.8);
  const mouth = !mouthAt ? '' : f.open ? `<ellipse cx="${mouthAt.x}" cy="${mouthAt.y}" rx="${7 * Math.max(0.5, mouthAt.k)}" ry="9" fill="#7a2f33" stroke="${INK}" stroke-width="2.5"/>`
    : `<path d="M${mouthAt.x - 11 * mouthAt.k} ${mouthAt.y} ${f.mouth(11 * mouthAt.k)}" stroke="${INK}" stroke-width="3.5" fill="none"/>`;
  const nose = onFace(0, 13, view === 'side' ? 1.1 : 0.9);
  const noseSvg = !nose ? '' : `<path d="M${nose.x - 2} ${nose.y - 9} Q${nose.x + 8} ${nose.y + 2} ${nose.x - 3} ${nose.y + 4}" fill="${view === 'side' ? SKIN : 'none'}" stroke="${INK}" stroke-width="3"/>`;
  const bun = at([j.head[0], j.head[1] + 40, j.head[2] - 40]);
  const back = onFace(180, 0, 0.55) ?? { x: H.x - sin * R * 0.45 };
  const hairBehind = `<ellipse cx="${(H.x + back.x) / 2}" cy="${H.y + 4}" rx="${R + 9}" ry="${R + 12}" fill="${HAIR}" stroke="${INK}" stroke-width="3"/>`;
  const ear = onFace(view === 'front' ? 92 : -92, 10, 0.98);
  const fringeShift = sin * 22;
  const head = (bun.d < H.d ? dot(bun, 22, HAIR) : '') + hairBehind
    + `<circle cx="${H.x + sin * 5}" cy="${H.y + 5}" r="${R - 4}" fill="${SKIN}" stroke="${INK}" stroke-width="3"/>`
    + `<path d="M${H.x - R - 1 + fringeShift * 0.4} ${H.y + 4} C${H.x - R} ${H.y - 66} ${H.x + R + fringeShift} ${H.y - 68} ${H.x + R - 2 + fringeShift * 0.25} ${H.y - 6} C${H.x + 20 + fringeShift} ${H.y - 16} ${H.x + 2 + fringeShift} ${H.y - 24} ${H.x - 6 + fringeShift} ${H.y - 36} C${H.x - 14} ${H.y - 14} ${H.x - 30} ${H.y - 8} ${H.x - R - 1 + fringeShift * 0.4} ${H.y + 4} Z" fill="${HAIR}" stroke="${INK}" stroke-width="3"/>`
    + (ear && view === 'side' ? `<path d="M${ear.x + 4} ${ear.y - 9} q -14 -2 -12 11 q 2 11 12 8" fill="${SKIN}" stroke="${INK}" stroke-width="2.5"/>` : '') + eye(-24, -1) + eye(24, 1) + noseSvg + mouth;
  const neck = stroke([p.neck, { x: H.x, y: H.y + 34 }], 18, SKIN);
  const book = j.book ? { d: p.lh.d + 6, svg: `<path d="M${p.rh.x - 6} ${p.rh.y - 26} L${p.lh.x + 6 + sin * 20} ${p.lh.y - 26} L${p.lh.x + 6 + sin * 20} ${p.lh.y + 12} L${p.rh.x - 6} ${p.rh.y + 12} Z" fill="${BOOK}" stroke="${INK}" stroke-width="3"/>` } : null;
  const parts = [leg('l'), leg('r'), { d: 0, svg: torso() + neck }, arm('l'), arm('r'), ...(book ? [book] : [])].sort((a, b) => a.d - b.d);
  const box = headOnly ? `${H.x - 80} ${H.y - 90} 160 160` : '0 0 400 480';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" fill="none" stroke-linecap="round" stroke-linejoin="round">${headOnly ? '' : `<ellipse cx="200" cy="450" rx="78" ry="11" fill="#00000022" stroke="none"/>${parts.map((q) => q.svg).join('')}`}${headOnly ? stroke([{ x: H.x, y: H.y + 85 }, { x: H.x, y: H.y + 34 }], 18, SKIN) : ''}${head}</svg>`;
}

const out = resolve('local/cf02/maya');
await mkdir(out, { recursive: true });
const cells = [];
const add = async (name, options, label) => {
  const svg = maya(options);
  await writeFile(`${out}/${name}.svg`, svg);
  cells.push(`<figure>${svg}<figcaption>${label}</figcaption></figure>`);
};
for (const posture of Object.keys(POSES)) for (const view of Object.keys(VIEWS)) await add(`${posture}-${view}`, { posture, view }, `${posture} · ${view}`);
for (const view of Object.keys(VIEWS)) for (const face of EXPRESSIONS) await add(`face-${face}-${view}`, { view, face, head: true }, `${face} · ${view}`);
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f4f1ea;font:14px sans-serif;display:grid;grid-template-columns:repeat(6,1fr);width:1920px}figure{margin:6px;text-align:center}svg{width:100%;height:340px}</style>${cells.slice(0, 15).join('')}${'<figure></figure>'.repeat(3)}${cells.slice(15).join('')}`;
await writeFile(`${out}/sheet.html`, html);
const session = new BrowserSession(findBrowser());
await session.start();
try {
  await session.resize(1920, 1900, 1);
  await session.navigate(pathToFileURL(`${out}/sheet.html`).href);
  await writeFile(`${out}/sheet.png`, await session.capture('png'));
} finally { await session.close(); }
console.log(`maya: ${cells.length} drawings in ${out}`);
