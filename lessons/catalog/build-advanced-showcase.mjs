// The local Advanced showcase page (experimental): one page for the seven demonstrations, their videos and a review checklist.
// Sizes and durations are read from the built bundles and files; playback figures from the last tools/quality/ad-showcase-proof.mjs run.
// Written to local/advanced-showcase/index.html and served by the Console at /showcase/. Nothing is uploaded or published.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';

const OUT = 'local/advanced-showcase';
const REBUILD = 'Authored by a builder script; no model prompt was used. The line above is the owner’s brief.';
const demos = [
  {
    bundle: 'i15-1-theorem-2d', video: 'd1-math-2d', title: '1. Animated 2D mathematics: chords of a circle',
    request: 'Animated 2D mathematical explanation', build: 'node lessons/catalog/build-i15-showcases.mjs',
    sequence: [['0:00', 'A chord is drawn; a prediction is asked'], ['0:10', 'The chord moves away from the centre while r, φ, d and L update'], ['0:40', 'Check your understanding (questions)']],
    features: 'Vector board, live-valued expressions, interaction and questions. Loads no 3D, physics, character or navigation module.',
    problems: 'Silent. The video adds question pauses, so it is longer than the lesson. Small text in a narrow window.',
  },
  {
    bundle: 'ad03-ad04', video: 'd2-machinery-vehicle', title: '2. Machinery and vehicle physics',
    request: 'Realistic 3D machinery and vehicle physics', build: 'node lessons/catalog/build-ad03-ad04-demo.mjs',
    sequence: [['0:00', 'LIVE: a car steers, pushes three crates and brakes (throttle, brake, steer sliders)'], ['0:13', 'LIVE: balls and a box meet a motor-driven paddle (speed slider)'], ['0:22', 'Recorded: boxes, rolling ball, off-centre hit, hinged door, sliding pusher'], ['0:41', 'Recorded: reverse parking'], ['0:59', 'Recorded: two speed bumps'], ['1:03', 'Recorded: crank and slider'], ['1:08', 'Recorded: conveyor diverter']],
    features: 'Rapier rigid bodies, joints, motors and a ray-cast vehicle, live in the first two scenes; the rest are recordings of the same solvers.',
    problems: 'Illustrative masses and forces, not engineering data. Schematic shapes. Later scenes are short and not interactive.',
  },
  {
    bundle: 'ad07-cube', video: 'd3-cube-solve', title: '3. A full-body human solves a prepared cube scramble',
    request: 'Full-body human solving a Rubik’s Cube', build: 'node tools/manipulation/build.mjs <quaternius dir>',
    sequence: [['0:00', 'The person takes the scrambled cube'], ['0:03', 'Four turns, U R U′ R′, one hand holding and one turning'], ['0:14', 'Solved']],
    features: '65-joint humanoid, hand and finger poses, exact cube state checked after every turn.',
    problems: 'A prepared four-move scramble, not a solver. Recorded motion, not physics. The cube is small in the frame.',
  },
  {
    bundle: 'ad07-handling', video: 'd4-handling', title: '4. Human and robot object manipulation',
    request: 'Robot and human object manipulation', build: 'node tools/manipulation/build.mjs <quaternius dir>',
    sequence: [['0:00', 'The person takes a door handle and walks it open'], ['0:10', 'Walks to a box, lifts, carries and places it'], ['0:23', 'A robot arm reaches, grasps, carries and places a block']],
    features: 'Reach, grasp, carry, place and release on a humanoid and an arm, with measured grip error (4 mm worst for door and box).',
    problems: 'Recorded motion; no forces or finger physics. Plain surroundings and floating captions. Check the door shot: from this camera the body appears to overlap the panel.',
  },
  {
    bundle: 'cloth-and-effects', video: 'd5-cloth-effects', title: '5. Cloth, water, smoke and fire',
    request: 'Cloth, water, smoke and fire effects', build: 'node lessons/catalog/build-ad09-ad10-demo.mjs',
    sequence: [['0:00', 'A towel follows the arm as the valve is turned'], ['0:02', 'Spray grows with the valve angle; smoke and flame rise'], ['0:00–0:10', 'A rubber sheet deforms; a baked water surface moves']],
    features: 'Live cloth (cotton and rubber), live particles (spray, smoke, flame), cached water deformation.',
    problems: 'Visual approximations, not material, fluid or combustion simulation. Schematic figure. Towel stretch up to 1.106 against a 1.10 cap. Seeking a live cloth scene takes up to about 0.7 s.',
  },
  {
    bundle: 'x-workshop', video: 'd6-workshop', title: '6. Combined workshop',
    request: 'Combined realistic workshop', build: 'node lessons/catalog/build-workshop-demo.mjs <quaternius dir>',
    sequence: [['0:00', 'The workshop'], ['0:22', 'The person walks a planned route to the table'], ['0:51', 'Picks up the cube and undoes a three-turn scramble'], ['1:30', 'Opens the valve: spray, smoke'], ['1:52', 'A ball meets a hanging cloth (live, one-way)'], ['2:02', 'Everything running'], ['2:16', 'A towel follows the forearm'], ['2:26', 'Carries a part to the robot bench'], ['2:41', 'The robot arm takes it to the shelf'], ['3:00', 'LIVE: a delivery cart drives into parcels (sliders)'], ['3:13', 'Shuts the valve and leaves']],
    features: 'One lesson clock: character, planned navigation, hand targets, coupled and bone-following cloth, particles, live rigid and vehicle physics.',
    problems: 'Grip error 26 mm when the part is set down. Cart, valve and robot are plain blocks; robot motion is authored. Cloth coupling is one-way. Silent.',
  },
  {
    bundle: 'ad16-grounded', video: 'd7-grounded', title: '7. Grounded prompt-to-playback',
    request: 'Show a spur gear pair turning in 3D and explain why the larger gear turns more slowly and the other way.', build: 'node lessons/catalog/build-ad16-grounded.mjs',
    sequence: [['0:00', '18-tooth and 54-tooth gears'], ['0:02', 'They turn in opposite directions'], ['0:11', 'One driver turn is one third of a driven turn'], ['0:20', '54 / 18 = 3']],
    features: 'Rights-gated retrieval, scoped prompt, validation of the reply by the real compiler and route profile, playable result.',
    problems: 'The three knowledge records are SYNTHETIC. The reply was written by a coding agent from the prompt: no AI provider was called. Tooth shape is schematic.',
    prompt: 'local/ad16-grounded/prompt.txt',
  },
];

const esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const bytes = (n) => `${n.toLocaleString('en-US')} B`;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const proof = existsSync('local/advanced-proof/gpu/results.json') ? JSON.parse(readFileSync('local/advanced-proof/gpu/results.json', 'utf8')) : { renderer: 'not run', results: [] };
const soft = existsSync('local/advanced-proof/software/results.json') ? JSON.parse(readFileSync('local/advanced-proof/software/results.json', 'utf8')) : { results: [] };
const probe = (file) => { try { return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]).toString()); } catch { return 0; } };

mkdirSync(OUT, { recursive: true });
const summary = [];
const sections = demos.map((d) => {
  const dir = `local/audio/export/${d.bundle}`;
  if (!existsSync(`${dir}/lesson.ves`)) throw new Error(`missing bundle ${d.bundle}: ${d.build}`);
  const lesson = readFileSync(`${dir}/lesson.ves`);
  const seconds = decodeLessonStrict(lesson).scenes.reduce((n, s) => n + s.durationTicks, 0) / 10;
  const assets = existsSync(`${dir}/assets`) ? readdirSync(`${dir}/assets`).reduce((n, f) => n + statSync(`${dir}/assets/${f}`).size, 0) : 0;
  const manifest = existsSync(`${dir}/manifest.json`) ? statSync(`${dir}/manifest.json`).size : 0;
  const mp4 = `${OUT}/${d.video}.mp4`;
  const video = existsSync(mp4) ? { bytes: statSync(mp4).size, seconds: probe(mp4) } : null;
  const row = proof.results.find((r) => r.bundle === d.bundle);
  const slow = soft.results.find((r) => r.bundle === d.bundle);
  summary.push({ bundle: d.bundle, seconds, instructionBytes: lesson.length, assetBytes: assets, totalBytes: lesson.length + assets + manifest, video });
  return `<section id="${d.video}">
<h2>${esc(d.title)}</h2>
<p><a href="/?bundle=${d.bundle}">Play in the Console</a> (<code>/?bundle=${d.bundle}</code>)${video ? ` · <a href="${d.video}.mp4">Open the MP4</a> · <code>local/advanced-showcase/${d.video}.mp4</code> (${clock(video.seconds)}, ${bytes(video.bytes)})` : ' · no video exported'}</p>
${video ? `<video controls preload="metadata" src="${d.video}.mp4"></video>` : ''}
<p><b>Request:</b> ${esc(d.request)}<br><small>${d.prompt ? 'The full prompt built from the request and the retrieved records is below.' : REBUILD} Rebuild: <code>${esc(d.build)}</code></small></p>
${d.prompt && existsSync(d.prompt) ? `<details><summary>Full generation prompt</summary><pre>${esc(readFileSync(d.prompt, 'utf8'))}</pre></details>` : ''}
<table><tr><th>Lesson time</th><th>Expected picture</th></tr>${d.sequence.map(([t, x]) => `<tr><td>${esc(t)}</td><td>${esc(x)}</td></tr>`).join('')}</table>
<p><b>Shows:</b> ${esc(d.features)}</p>
<p><b>Known problems and approximations:</b> ${esc(d.problems)}</p>
<p><b>Size:</b> duration ${clock(seconds)} · instructions ${bytes(lesson.length)} · assets ${bytes(assets)} · total delivery ${bytes(lesson.length + assets + manifest)} (player code not included)</p>
<p><b>Last automated run:</b> ${row && !row.error ? `ready in ${row.mountMs} ms, seek median ${row.seekMs.median} ms (worst ${row.seekMs.worst} ms), ${row.framesPerSecond} animation frames/s, JavaScript heap ${row.heapMB} MB, ${row.pageErrors.length} page errors` : 'not run'}${slow && !slow.error ? `; software WebGL: ${slow.framesPerSecond} animation frames/s` : ''}</p>
<ul class="check"><li><label><input type="checkbox"> Picture matches the sequence above</label></li><li><label><input type="checkbox"> Mathematics and science are correct</label></li><li><label><input type="checkbox"> Text is readable and nothing important is hidden</label></li><li><label><input type="checkbox"> Pause, seek and restart behave</label></li><li><label><input type="checkbox"> Approximations are honestly labelled</label></li></ul>
</section>`;
});

writeFileSync(`${OUT}/index.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vession Advanced showcase</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#111}video{width:100%;max-width:48rem;background:#000}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:.2rem .6rem;text-align:left;vertical-align:top}section{border-top:2px solid #ddd;margin-top:2rem}pre{white-space:pre-wrap;background:#f4f4f4;padding:1rem}ul.check{list-style:none;padding:0}</style></head><body>
<h1>Vession Advanced showcase (experimental)</h1>
<p>Local and private. Videos are silent preview exports, not cleared for distribution. Nothing here has had a human review; the checkboxes are for yours and are not saved.</p>
<p>Automated playback figures come from headless Chrome/Edge on one laptop (${esc(proof.renderer)}). They are not device measurements.</p>
<ol>${demos.map((d) => `<li><a href="#${d.video}">${esc(d.title.slice(3))}</a></li>`).join('')}</ol>
${sections.join('\n')}
<section><h2>Outstanding gates (none of these is done)</h2><ul>
<li>External AI provider: no live call. Demonstration 7 uses synthetic records and a reply written by a coding agent.</li>
<li>Physical devices: phones, tablets, touch, stylus and screen readers.</li>
<li>Human review: viewing, mathematics, teaching quality and listening.</li>
<li>Distribution export: only the refusals are verified; no successful rights-cleared export.</li>
</ul></section>
</body></html>
`);
writeFileSync(`${OUT}/summary.json`, `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary));
