// The one CF02 review page: local/cf02/index.html, opened straight from disk. Run after the demos are exported.
//   node lessons/catalog/build-cf02-review.mjs
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../local/cf02/', import.meta.url));
const missing = [];
const there = (p) => existsSync(root + p) || (missing.push(p), false);

/** Four moments of a film in one picture, taken from the exported file itself. */
function stills(video, name, seconds) {
  if (!there(video)) return '';
  const picks = [0.12, 0.4, 0.65, 0.9].map((f) => `eq(n\\,${Math.round(f * seconds * 30)})`).join('+');
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', root + video, '-vf', `select='${picks}',scale=800:-1,tile=2x2`, '-frames:v', '1', root + name]);
  if (made.status !== 0) throw new Error(`stills of ${video}: ${made.stderr}`);
  return picture(name, 'Four moments from the exported film');
}
const picture = (p, caption) => (there(p) ? `<figure><a href="${p}"><img src="${p}" alt="${caption}" loading="lazy"></a><figcaption>${caption}</figcaption></figure>` : '');
const film = (p, caption, tall) => (there(p) ? `<figure class="${tall ? 'tall' : 'wide'}"><video src="${p}" controls muted preload="metadata"></video><figcaption><a href="${p}">${caption}</a></figcaption></figure>` : '');
const pair = (name) => `<div class="films">${film(`demos/${name}-16x9.mp4`, 'Landscape 1920×1080', false)}${film(`demos/${name}-9x16.mp4`, 'Portrait 1080×1920', true)}</div>`;
const section = (title, note, body) => `<section><h2>${title}</h2><p>${note}</p>${body}</section>`;

const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CF02 visual review</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:1200px;margin:auto;padding:24px;color:#1b2430;background:#faf8f4}img,video{width:100%;border-radius:8px;background:#000}figure{margin:12px 0}figcaption{font-size:14px;color:#5a6472}.films{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap}.wide{flex:3 1 520px}.tall{flex:1 1 220px;max-width:300px}h2{margin-top:40px}</style>
<h1>CF02 visual review</h1>
<p>Everything below was made on this machine from CC0 assets (<a href="../../docs/creator/cf02-assets.json">sources and licences</a>). Videos are silent. No scores are given here; they are yours to give.</p>
${section('1. Illustrated room: Maya finds her notebook', 'Walk in, search, notice, reach, grasp, lift, relief. 12 seconds, four shots. The room is one painted mesh whose light was baked in Blender; Vession draws it unlit.', pair('room') + stills('demos/room-16x9.mp4', 'room-stills.jpg', 12))}
${section('2. Fictional urban street (illustrative reconstruction)', 'An invented street, no real event, place or person. 18 seconds: a motorcycle passes, a car stops at the crossing, a pedestrian crosses, the view from above.', pair('street') + stills('demos/street-16x9.mp4', 'street-stills.jpg', 18))}
${section('3. Workshop', 'Photographed materials, rounded edges and a chosen key light, with a character walking to the bench and working.', pair('workshop') + stills('demos/workshop-16x9.mp4', 'workshop-stills.jpg', 8))}
${section('4. Maya: views and poses', 'One model, so front, three-quarter and side agree. Rows: standing, walking, reaching, holding, relieved.', picture('maya3d/poses.png', 'Five poses in three views') + picture('maya3d/faces.png', 'Neutral, worry, surprise, relief in three views'))}
${section('5. Before and after', 'The earlier drawn Maya and the earlier flat workshop.', picture('maya/sheet.png', 'Before: Maya drawn from a line skeleton') + picture('frames/compare.png', 'Workshop: CF01 (left) against bevels and key light (right)'))}
${section('6. Vession against Blender Cycles', 'Same geometry, materials, lights and cameras. Cycles occludes the indoor sky light, so its corners and contact shadows are deeper and it reads more solid; Vession is flatter and brighter under furniture. Cycles took about 49 s a frame against about 1 to 1.5 s for Vession. gpu3d stays the renderer; Cycles stays an offline comparison and asset tool.', picture('frames/vs-cycles.png', 'Vession (left) and Cycles (right): wide, medium, close'))}
<section><h2>7. What still falls short</h2><ul>
<li>Not feature-film quality: Maya is a free VRoid sample with flat toon paint, stiff hair and skirt (no cloth or hair motion), and simple fingers.</li>
<li>Poses and expressions are baked into one clip. There is no runtime posing, inverse kinematics or lip sync, and no sound.</li>
<li>The hold is placed by calculation, not contact physics: fingers can sit slightly off or into the notebook at close range.</li>
<li>Maya's room shadow is a flat disc. She does not shade the desk or notebook.</li>
<li>The street buildings repeat modules, the far ends are closed by simple facades, the car is low-polygon, its wheels do not turn and it stops without braking motion.</li>
<li>The pedestrian is a stock figure in adventure clothing, not a street outfit.</li>
<li>Street props carry colour only (to fit the 20 MB model limit); buildings and road keep more detail.</li>
<li>Portrait versions mostly reuse the landscape staging with a taller lens. The workshop portrait opens with a blank strip above the wall (a lower camera stalled the capture).</li>
<li>The workshop concrete floor texture looks blotchy, like broken stone.</li>
<li>4K is deferred. Touch devices, other browsers and screen readers were not tried.</li>
</ul></section></html>`;
await writeFile(root + 'index.html', page);
console.log(`review page: ${root}index.html`, missing.length ? `MISSING ${missing.join(', ')}` : '(all media present)');
