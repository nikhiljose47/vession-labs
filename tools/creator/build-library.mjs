#!/usr/bin/env node
// Rebuilds apps/site/art/ and apps/site/library.mjs from the downloaded packs in local/creator/vendor/ (git-ignored).
// Sources, licences and digests: docs/creator/assets.md. Needs ffmpeg and Chrome. Run from the repository root.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const VENDOR = 'local/creator/vendor';
const OUT = 'apps/site/art';
const work = join(tmpdir(), 'vession-library');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
for (const dir of [work, OUT]) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); }

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const size = (file) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim().split(',').map(Number);
const unzip = (zip, to, ...names) => execFileSync('unzip', ['-o', '-q', '-j', join(VENDOR, zip), ...names, '-d', join(work, to)]);

const library = {};
function keep(id, role, group, label, file, credit) {
  const bytes = readFileSync(file);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const [w, h] = size(file);
  writeFileSync(join(OUT, sha), bytes);
  library[id] = { role, group, label, sha, bytes: bytes.length, mime: file.endsWith('.png') ? 'image/png' : 'image/jpeg', w, h, credit };
}

// Painted backgrounds (CC0).
const PAINTED = { 3: 'City on the water', 7: 'Winter forest', 8: 'Meadow and woods', 11: 'Desert', 13: 'Open sky', 15: 'Country path', 19: 'Forest', 28: 'Old ruins', 30: 'Mountain valley', 32: 'Frontier town' };
unzip('painted/painted.zip', 'paint');
for (const [n, label] of Object.entries(PAINTED)) {
  const out = join(work, `paint-${n}.jpg`);
  ffmpeg('-i', join(work, 'paint', `bg-${String(n).padStart(2, '0')}.JPG`), '-vf', 'scale=1600:-2', '-q:v', '5', '-map_metadata', '-1', out);
  keep(`bg-paint-${n}`, 'midground', 'Painted backgrounds', label, out, 'Painted background: OpenGameArt "40 game backgrounds #1", CC0');
}

// Cloudy Mountains (CC0), flattened into four parallax layers. The pack lists its layers front to back.
unzip('cloudy/cloudy.zip', 'cloud', '*.png');
const layer = (name) => join(work, 'cloud', `Cloudy Mountains - ${name}.png`);
const stack = (names, out, extra = []) => {
  const inputs = names.flatMap((n) => ['-i', layer(n)]);
  const chain = names.slice(1).map((_, i) => `${i ? `[v${i}]` : '[0]'}[${i + 1}]overlay=format=auto[v${i + 1}]`).join(';');
  const last = names.length > 1 ? `[v${names.length - 1}]` : '[0]';
  ffmpeg(...inputs, '-filter_complex', `${chain}${chain ? ';' : ''}${last}scale=1600:-2[o]`, '-map', '[o]', '-frames:v', '1', ...extra, out);
};
const credit = 'Cloudy Mountains: OpenGameArt "Cloudy Green Hills" by ahmadkh, CC0';
for (const [id, label, names, file] of [
  ['cloudy-sky', 'Sky', ['Sky', 'Sky Gradient', 'Clouds'], 'sky.jpg'],
  ['cloudy-far', 'Far hills', ['Hills 5', 'Hills 4', 'Hills 3'], 'far.png'],
  ['cloudy-mid', 'Near hills', ['Hills 2'], 'mid.png'],
  ['cloudy-near', 'Trees', ['Hills 1', 'Trees'], 'near.png'],
]) {
  const out = join(work, file);
  stack(names, out, file.endsWith('.jpg') ? ['-q:v', '5'] : []);
  keep(id, 'layer', 'Layers', label, out, credit);
}

// Humaaans (CC BY 4.0): ready-made characters in walking, pointing, talking and sitting poses.
const HUMAAANS = { 'standing-3': 'Explaining', 'standing-13': 'Presenting, skirt', 'standing-10': 'Gesturing, running', 'standing-11': 'Doctor walking', 'standing-14': 'Headscarf, long coat', 'standing-20': 'Reaching, headwrap', 'standing-4': 'Striding, long coat', 'standing-7': 'Walking, with cap', 'standing-1': 'Standing, ponytail', 'standing-19': 'Walking, beard', 'sitting-2': 'Sitting, talking', 'sitting-3': 'Wheelchair user' };
unzip('humaaans/humaaans.zip', 'hum', 'humaaans-master/Flat Assets/Humaaans/*@2x.png');
for (const [name, label] of Object.entries(HUMAAANS)) {
  const out = join(work, `hum-${name}.png`);
  ffmpeg('-i', join(work, 'hum', `${name}@2x.png`), '-vf', 'scale=-2:760', out);
  keep(`hum-${name}`, 'subject', 'Humaaans characters', label, out, 'Character: Humaaans by Pablo Stanley, CC BY 4.0');
}

// Open Peeps (CC0): the two supplied drawings, rasterised without scripts or network on a transparent page.
for (const [id, label, source] of [['peep-57', 'Peep 1', 'peeps1/peep-57.svg'], ['peep-86', 'Peep 2', 'peeps2/peep-86.svg']]) {
  const svg = readFileSync(join(VENDOR, source), 'utf8');
  if (/<script|\son\w+=|href="(?!#)/i.test(svg)) throw new Error(`${source} contains active or external content`);
  const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const page = join(work, `${id}.html`);
  const out = join(work, `${id}.png`);
  writeFileSync(page, `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>html,body{margin:0;background:transparent}img{display:block;width:${w * 2}px;height:${h * 2}px}</style><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000', `--window-size=${Math.max(500, w * 2)},${Math.round(h * 2)}`, `--screenshot=${resolve(out)}`, pathToFileURL(page).href], { stdio: 'ignore' });
  const cut = join(work, `${id}-cut.png`);
  ffmpeg('-i', out, '-vf', `crop=${Math.round(w * 2)}:${Math.round(h * 2)}:0:0`, cut);
  keep(id, 'subject', 'Open Peeps characters', label, cut, 'Character: Open Peeps by Pablo Stanley, CC0');
}

// Open Peeps flat assets (CC0): ready-made standing and sitting figures.
const PEEPS = { 'standing-1': 'Curly hair, shirt', 'standing-10': 'Ponytail, arms crossed', 'standing-16': 'Pointing up', 'standing-5': 'Headscarf', 'standing-18': 'Blazer', 'standing-23': 'Hat and beard, explaining', 'standing-22': 'Glasses, explaining', 'standing-21': 'Polka dots', 'standing-4': 'Long hair, walking', 'standing-25': 'Curly hair, walking', 'standing-2': 'Prosthetic leg', 'sitting-14': 'Wheelchair, waving', 'sitting-9': 'Sitting on the floor', 'sitting-6': 'Sitting, laughing' };
unzip('open-peeps/Flat Assets.zip', 'peeps', ...Object.keys(PEEPS).map((n) => `Flat Assets/Templates/*/peep-${n}.png`));
for (const [name, label] of Object.entries(PEEPS)) {
  const out = join(work, `peep-${name}.png`);
  ffmpeg('-i', join(work, 'peeps', `peep-${name}.png`), '-vf', "scale=-2:'min(760,ih)'", out);
  keep(`peep-${name}`, 'subject', 'Open Peeps characters', label, out, 'Character: Open Peeps by Pablo Stanley, CC0');
}

// Kenney "Background elements" (CC0): scenery props and four ready-made places.
const kenney = join(VENDOR, 'kenney_background-elements');
const KENNEY = { house_beige_front: 'Beige house', house_grey_side: 'Grey house', tree01: 'Pine', tree13: 'Poplar', tree29: 'Round tree', tower_beige: 'Tower', castle_grey: 'Castle', temple: 'Tent', piramid: 'Pyramid', cloud2: 'Cloud', fence: 'Fence', sun: 'Sun', moon_half: 'Half moon' };
for (const [name, label] of Object.entries(KENNEY)) keep(`kenney-${name}`, 'foreground', 'Kenney scenery', label, join(kenney, 'PNG', `${name}.png`), 'Scenery: Kenney (kenney.nl), CC0');
for (const [name, label] of Object.entries({ castle: 'Castle hills', desert: 'Cartoon desert', forest: 'Cartoon forest', talltrees: 'Tall trees' })) {
  const out = join(work, `kenney-bg-${name}.png`);
  ffmpeg('-i', join(kenney, 'Samples', `colored_${name}.png`), '-vf', 'scale=1280:-2', out);
  keep(`kenney-bg-${name}`, 'midground', 'Cartoon places', label, out, 'Scenery: Kenney (kenney.nl), CC0');
}

writeFileSync('apps/site/library.mjs', `// Generated by tools/creator/build-library.mjs. Each file is apps/site/art/<sha>.\nexport const LIBRARY = Object.freeze(${JSON.stringify(library, null, 1)});\n`);
rmSync(work, { recursive: true, force: true });
console.log(`${Object.keys(library).length} assets, ${Object.values(library).reduce((n, a) => n + a.bytes, 0)} bytes`);
