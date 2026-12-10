#!/usr/bin/env node
// Builds the Creator review page: every starter, scene layout, look and asset family with videos made by the same
// recipes, compiler and exporter the Create pages use. Scripts, names and the logo are invented.
// Needs `npm run build`, FFmpeg, Chrome or Edge and local/creator/media/blue-water-bottle-cc0.jpg.
//   node tools/creator/review.mjs     then   npm run console   and open http://127.0.0.1:4175/review/
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const load = (f) => import(pathToFileURL(`${process.cwd()}/apps/site/${f}`).href);
const [{ sanitizeProject, sanitizeBrand, reblock }, { buildLesson, ASSETS }, { planStoryboard }, { STARTERS, BLOCKS, applyComposition, chooseBlock, compositionFromProject }, { SAMPLE_POPULATION }, { LOOKS, TEMPLATES }, { exportTemplate }] = await Promise.all(
  ['project.mjs', 'recipes.mjs', 'storyboard.mjs', 'templates.mjs', 'data.mjs', 'registry.mjs', 'kits.mjs'].map(load));

const OUT = 'local/creator/review';
const STORE = 'local/console/image-assets';
for (const dir of [`${OUT}/work`, STORE]) mkdirSync(dir, { recursive: true });
for (const name of readdirSync('apps/site/art')) copyFileSync(`apps/site/art/${name}`, `${STORE}/${name}`);
const hash = (data) => createHash('sha256').update(data).digest('hex');
const keep = (bytes) => { const sha = hash(bytes); writeFileSync(`${STORE}/${sha}`, bytes); return sha; };

// The fictional brand: a drawn flower mark and a name. No real company's artwork.
const browser = new BrowserSession(findBrowser());
await browser.start();
const drawn = await browser.evaluate(`(() => { const c = document.createElement('canvas'); c.width = 360; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = '#FFF8EC'; g.beginPath(); g.roundRect(0, 0, 360, 96, 20); g.fill();
  g.fillStyle = '#E8A33D'; for (let i = 0; i < 10; i += 1) { g.beginPath(); g.ellipse(52 + Math.cos(i * Math.PI / 5) * 20, 48 + Math.sin(i * Math.PI / 5) * 20, 17, 9, i * Math.PI / 5, 0, 7); g.fill(); }
  g.fillStyle = '#B4532A'; g.beginPath(); g.arc(52, 48, 14, 0, 7); g.fill();
  g.fillStyle = '#1F2933'; g.font = '600 52px Georgia, serif'; g.fillText('Marigold', 100, 66); return c.toDataURL('image/png'); })()`);
await browser.close();
const logoBytes = Buffer.from(drawn.split(',')[1], 'base64');
writeFileSync(`${OUT}/marigold-logo.png`, logoBytes);
const logo = { sha: keep(logoBytes), mime: 'image/png', size: logoBytes.length, w: 360, h: 96, credit: 'Fictional Marigold logo, drawn for this demonstration' };
const kit = sanitizeBrand({ id: 'kreviewmarigold', revision: 1, name: 'Marigold (fictional)', accent: '#B4532A', background: '#FFF8EC', ink: '#1F2933', cta: 'Visit Marigold', logo });
const bottle = readFileSync('local/creator/media/blue-water-bottle-cc0.jpg');
const photo = { sha: keep(bottle), size: bottle.length, mime: 'image/jpeg', w: 960, h: 1280, credit: 'Photo: "Blue Water Bottle" by Byoung82, Wikimedia Commons, CC0' };

const SOURCES = 'Invented for this review. No real person, place, product or event.';
const TIMELINE = { kind: 'timeline', title: 'Fictional dates', unit: '', route: false, source: 'Invented for this review', text: '1901, Well dug\n1932, First market\n1978, Road paved\n2004, School opened' };
const SCRIPTS = {
  'illustrated-story': 'A gardener opened the gate early. The forest path was quiet. A letter waited on the bench. She walked home smiling.',
  'news-explainer': 'A made-up town opened a new library. Many readers lived far away. The plan moved in four steps. The first van leaves on Saturday.',
  'history-explainer': 'A sample town began beside one well. Traders arrived with their carts. Four dates mark its growth. The old well still stands.',
  'product-launch': 'Long days can leave you thirsty. Meet a plain blue bottle. Fill it before you leave. Take a closer look.',
  'sales-explainer': 'Small shops lose track of orders. One shared list keeps them together. A sample shop used it on Monday. Try it with your next order.',
  'hr-onboarding': 'Welcome to the sample team. Collect your badge and laptop first. Ask your buddy when you are stuck. Today you meet, learn and settle in.',
  'class-lesson': 'Today we learn to multiply with rows. Multiplying counts equal groups. Draw 3 × 4 as rows of squares. Remember that rows times columns gives the total.',
  'course-explainer': 'A fraction names equal parts of a whole. First cut the whole into equal parts. Shade 1/4 of the strip. Equal parts are what matter.',
  'data-explainer': 'What does one chart really say? Each point is a yearly estimate. The axis does not start at zero. Check the axis before you judge.',
};
const POSTMAN = 'A made-up postman crossed the cold hills at dawn with one last parcel in a worn canvas bag on his shoulder. The village below was still asleep. He left the parcel on a wooden bench by the well. Then the church bell rang seven times.';
const BAKER = 'A made-up baker lit the oven before sunrise. The street smelled of warm bread. A child waited outside with two coins. The first loaf was the best one.';

let serial = 0;
function project(composition, script, { aspect, brand = null, extra = {}, edit = (s) => s } = {}) {
  const templateId = composition.templateId;
  const base = sanitizeProject({ id: `review${serial += 1}`, templateId, script, blocks: reblock(script), sources: SOURCES, aspect, ...extra });
  const chosen = sanitizeProject({ ...base, ...applyComposition(base, composition), brand, ...(aspect ? { aspect } : {}) });
  const scenes = planStoryboard(chosen).map((s, i) => edit({ ...s, ...(s.data?.kind === 'timeline' ? { data: TIMELINE } : s.data ? { data: SAMPLE_POPULATION } : {}) }, i));
  return sanitizeProject({ ...chosen, scenes });
}
const starter = (id) => STARTERS.find((s) => s.id === id);
const photoScenes = (s, i) => (i ? { ...s, layers: [...s.layers.filter((l) => l.assetId === null), { role: 'subject', assetId: 'photo', motion: 'none' }] } : s);

const items = [];
const add = (section, id, title, note, p) => items.push({ section, id, title, note, project: p, script: p.script });

add('demo', 'demo-creator', 'Creator: a painted story with the fictional channel kit', 'Painted journey starter, Marigold logo, long first sentence kept whole.', project(starter('story-painted'), POSTMAN, { brand: kit }));
add('demo', 'demo-business', 'Business: a product launch with a real photo', 'Clean product launch starter, CC0 photo, kit colours and call to action.', project(starter('launch-clean'), 'Long days away from your desk can leave you without water. This is a plain blue bottle with a lid and a handle. Fill it before you leave and keep it within reach. Take a closer look before you decide.', { brand: kit, extra: { photo }, edit: photoScenes }));
add('demo', 'demo-education', 'Education: reading a sourced chart', 'World Bank estimates, shown with their source.', project(starter('data-lesson'), 'Today we read one chart and ask what it can tell us. Each point is a yearly estimate of the people living in India. The upright axis does not start at zero, so a modest rise looks steep. Always check where an axis starts before you judge a change.', { extra: { sources: 'World Bank, World Development Indicators, SP.POP.TOTL, CC BY 4.0.' } }));

for (const look of LOOKS) {
  const base = look.id === 'whiteboard' ? { templateId: 'class-lesson', themeId: look.id, id: 'theme', version: 1, title: look.displayName, aspect: '16:9', accent: null, shape: [] } : { ...starter('story-cartoon'), themeId: look.id, shape: [] };
  const script = 'A gardener planted 3 × 4 seeds in rows. Rain came during the night. By spring the garden was full. She shared it with the street.';
  add('theme', `theme-${look.id}`, look.displayName, look.id === 'whiteboard' ? 'Whiteboard is offered for the same words under the class lesson goal.' : look.why, project(base, script));
}
add('reuse', 'reuse-postman', 'Cartoon story template, first script', 'Same saved arrangement.', project(starter('story-cartoon'), POSTMAN));
add('reuse', 'reuse-baker', 'Cartoon story template, second script', 'Same saved arrangement, new words only.', project(starter('story-cartoon'), BAKER));
for (const s of STARTERS) add('starter', `starter-${s.id}`, s.title, `${TEMPLATES.find((t) => t.id === s.templateId).displayName}. ${s.description}`, project(s, SCRIPTS[s.templateId], s.templateId === 'product-launch' && s.themeId === 'product-showcase' ? { extra: { photo }, edit: photoScenes } : {}));
for (const [id, block] of Object.entries(BLOCKS)) {
  const themeId = block.themes[0] === 'whiteboard' ? 'whiteboard' : 'editorial-cartoon';
  const templateId = themeId === 'whiteboard' ? 'class-lesson' : 'illustrated-story';
  const script = id === 'worked-example' ? 'Draw 3 × 4 as rows.' : `This is the ${block.label.split(':')[0].toLowerCase()} layout.`;
  const arrange = (s) => ({ ...chooseBlock(s, id), ...(id === 'evidence' ? { data: TIMELINE } : {}), durationMs: 5000 });
  add('layout', `layout-${id}`, block.label, `Slots: ${block.slots.join(', ')}.`, project({ templateId, themeId, id: 'layout', version: 1, title: block.label, aspect: '16:9', accent: null, shape: [] }, script, { edit: arrange }));
}

for (const [n, item] of items.entries()) {
  const json = JSON.stringify(buildLesson(item.project, { land: [] }));
  const base = `${OUT}/work/${item.id}`;
  const done = existsSync(`${OUT}/${item.id}.mp4`) && existsSync(`${base}.sha`) && readFileSync(`${base}.sha`, 'utf8') === hash(json);
  if (!done) {
    writeFileSync(`${base}.json`, json);
    execFileSync(process.execPath, ['tools/build/dist/cli.js', 'compile', `${base}.json`, '--out', `${base}.ves`, '--manifest', `${base}.manifest.json`], { stdio: ['ignore', 'ignore', 'inherit'] });
    const render = () => execFileSync(process.execPath, ['tools/video/export.mjs', `${base}.ves`, '--assets', STORE, '--resolution', '720p', '--fps', '30', '--preset', 'preview', '--overwrite', '--out', `${OUT}/${item.id}.mp4`], { stdio: ['ignore', 'ignore', 'inherit'] });
    // The headless browser occasionally fails to start a render; one more try is enough.
    try { render(); } catch { render(); }
    writeFileSync(`${base}.sha`, hash(json));
  }
  // The preview still is taken late in the first scene, after its entrance has finished.
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', String(item.project.scenes[0].durationMs * 0.85 / 1000), '-i', `${OUT}/${item.id}.mp4`, '-frames:v', '1', '-vf', 'scale=640:-1', `${OUT}/${item.id}.png`]);
  console.log(`${n + 1}/${items.length} ${item.id}`);
}

// A template file made by the real exporter, and the kit, for the buttons on the page.
const shareable = (await exportTemplate({ ...compositionFromProject(items[0].project, { id: 'treviewpainted', title: 'Review painted story', description: 'Painted layout from the review page' }) }, { kit })).text;
writeFileSync(`${OUT}/review-template.json`, shareable);
writeFileSync(`${OUT}/review-kit.json`, JSON.stringify(kit));
writeFileSync(`${OUT}/review.js`, `const say = (t) => { document.getElementById('installed').textContent = t; };
document.getElementById('install').addEventListener('click', async () => {
  try {
    const { importTemplate, kitStore, templateStore } = await import('/apps/site/kits.mjs');
    const kit = await (await fetch('/review/review-kit.json')).json();
    const kits = kitStore(localStorage); const templates = templateStore(localStorage);
    const read = await importTemplate(await (await fetch('/review/review-template.json')).text(), templates.list());
    if (!read.ok) { say(read.diagnostics.join(' ')); return; }
    kits.save(kit);
    if (!read.already) templates.save({ ...read.record, kitId: kit.id });
    say('Done. Open the Create wizard: "Review painted story" is under "Use a saved template", and the kit is under "Customize this look".');
  } catch (error) { say('Could not install: ' + error.message); }
});
`);

// ---- asset families -------------------------------------------------------------------------------------------
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tokens = LOOKS[0].tokenSet;
const svg = (a) => `<svg viewBox="0 0 ${a.size[0]} ${a.size[1]}">${a.parts(tokens, { pose: 'stand', expression: 'happy' }).map(([kind, g, s]) => {
  const paint = `fill="${s.fill ?? 'none'}" stroke="${s.color ?? 'none'}" stroke-width="${s.width ?? 1}" opacity="${(s.opacity ?? 1000) / 1000}"`;
  if (kind === 'rect') return `<rect x="${g[0]}" y="${g[1]}" width="${g[2]}" height="${g[3]}" rx="${g[4]}" ${paint}/>`;
  if (kind === 'circle') return `<circle cx="${g[0]}" cy="${g[1]}" r="${g[2]}" ${paint}/>`;
  return `<path d="${g[0].map(([op, ...v]) => `${'MLQCZ'[op === 4 ? 4 : op]}${v.join(' ')}`).join(' ')}" stroke-linejoin="round" ${paint}/>`;
}).join('')}</svg>`;
const families = new Map();
const credits = new Set();
for (const [id, a] of Object.entries(ASSETS)) {
  if (a.role === 'layer') continue;
  const family = `${{ subject: 'Characters and subjects', midground: 'Backgrounds', foreground: 'Foreground objects' }[a.role]}: ${a.group ?? 'Products'}`;
  let picture;
  if (a.sha) {
    const file = `a-${id.toLowerCase().replace(/[^a-z0-9-]/g, '-')}.${a.mime === 'image/png' ? 'png' : 'jpg'}`.slice(0, 64);
    copyFileSync(`apps/site/art/${a.layers ? ASSETS[a.layers[0][0]].sha : a.sha}`, `${OUT}/${file}`);
    picture = `<img loading="lazy" src="/review/${file}" alt="">`;
    if (a.credit) credits.add(a.credit);
  } else picture = svg(a);
  if (!families.has(family)) families.set(family, []);
  families.get(family).push(`<figure>${picture}<figcaption>${esc(a.label)}</figcaption></figure>`);
}

const cards = (section) => `<div class="grid">${items.filter((i) => i.section === section).map((i) => `<article id="${i.id}"><h3>${esc(i.title)}</h3><p class="note">${esc(i.note)}</p>
<video controls preload="none" poster="/review/${i.id}.png" src="/review/${i.id}.mp4"></video><p class="script"><b>Input script</b> ${esc(i.script)}</p></article>`).join('\n')}</div>`;
const section = (id, title, intro, body) => `<section id="${id}"><h2>${title}</h2>${intro ? `<p>${intro}</p>` : ''}${body}</section>`;
const FEEDBACK = 'Visual quality: /10\nCharacter quality: /10\nAnimation: /10\nStorytelling: /10\nUI simplicity: /10\nEditing experience: /10\nTemplate variety: /10\nYouTube readiness: /10\n\nBest feature:\nWorst feature:\nWhat is missing:\nWhat looks artificial:\nWhat I want improved:';

writeFileSync(`${OUT}/index.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vession Creator review</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:1200px;padding:20px;color:#111}nav a{margin-right:14px;white-space:nowrap}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:18px}
article{border:1px solid #d0d5dd;border-radius:12px;padding:12px}h3{margin:0}video{width:100%;aspect-ratio:16/9;background:#000;border-radius:8px}.note,.script{font-size:14px;color:#475467}.btn{display:inline-block;border:1.5px solid #111;border-radius:999px;padding:8px 16px;margin:4px 6px 4px 0;background:#fff;color:#111;text-decoration:none;font:inherit;cursor:pointer}
.family{display:flex;flex-wrap:wrap;gap:10px}figure{margin:0;width:130px;border:1px solid #d0d5dd;border-radius:8px;padding:6px;background:#eef2f7;text-align:center;font-size:12px}figure img,figure svg{width:100%;height:100px;object-fit:contain}textarea{width:100%;height:290px}</style></head><body>
<h1>Vession Creator review</h1><p>Every video is silent, rendered on this computer by the same recipes and exporter the Create pages use. Names, stories and the Marigold brand are invented.</p>
<p><a class="btn" href="/create/video">Open the Create wizard</a> ${TEMPLATES.map((t) => `<a class="btn" href="/create/video?template=${t.id}">New: ${esc(t.displayName)}</a>`).join('')}</p>
<nav><a href="#demos">Demos</a><a href="#themes">Themes</a><a href="#reuse">Reuse</a><a href="#kit">Kit and sharing</a><a href="#starters">12 starters</a><a href="#layouts">8 layouts</a><a href="#assets">Assets</a><a href="#feedback">Feedback</a></nav>
${section('demos', 'Creator, Business and Education demonstrations', '', cards('demo'))}
${section('themes', 'The same script in each theme', 'The four looks that exist today. Judge whether they differ enough.', cards('theme'))}
${section('reuse', 'The same template with two scripts', '', cards('reuse'))}
${section('kit', 'Channel kit, save, export, import and reuse', 'The kit below is the fictional Marigold brand. You can also upload your own logo in the wizard under “Customize this look”.',
  `<p><img src="/review/marigold-logo.png" alt="Marigold logo" width="270"></p><p>Colours: accent ${kit.accent}, background ${kit.background}, text ${kit.ink}. Call to action: ${kit.cta}.</p>
<p><button class="btn" id="install">Add the sample kit and template to this browser</button> <a class="btn" href="/review/review-template.json" download="review.vession-template.json">Download the template file</a></p><p id="installed" role="status"></p>
<ol><li>Press the first button, then open the wizard and press <b>New video</b> beside “Review painted story”.</li><li>To try import instead: download the file, open the wizard and choose it under “Or import a template file”.</li><li>To export your own: finish a video, open <b>Edit video</b>, choose <b>Save as template</b>, then <b>Save and download to share</b>.</li></ol>`)}
${section('starters', 'All 12 starter templates', '', cards('starter'))}
${section('layouts', 'All 8 reusable scene layouts', '', cards('layout'))}
${section('assets', 'Character, background and foreground families', 'Drawn items are shown with the cartoon colours and a standing, happy pose.', [...families].map(([name, list]) => `<h3>${esc(name)} (${list.length})</h3><div class="family">${list.join('')}</div>`).join('') + `<h3>Credits</h3><ul>${[...credits].map((c) => `<li>${esc(c)}</li>`).join('')}<li>${esc(photo.credit)}</li></ul>`)}
${section('feedback', 'Your feedback', 'Copy, fill in and send back. Screenshots and videos help.', `<textarea aria-label="Feedback form">${FEEDBACK}</textarea>`)}
<script type="module" src="/review/review.js"></script></body></html>
`);
console.log(`Review page ready: ${items.length} videos in ${OUT}/`);
