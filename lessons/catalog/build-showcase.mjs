// Owner's quality showcase: rebuilds existing demonstrations with their own builders, packages each as a demo bundle and records facts about it
// into local/showcase-dashboard (git-ignored). No new lesson content or engine behaviour.
//   npm run build && node lessons/catalog/build-showcase.mjs              builds the bundles and catalog.json
//   npm run demo   (in another terminal)
//   node lessons/catalog/build-showcase.mjs --measure                     loads each one in headless Chrome/Edge: thumbnail, mount time, frame gaps
//   open http://127.0.0.1:4173/showcase.html
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';

const OUT = 'local/showcase-dashboard';
const BUNDLES = 'local/audio/export';
const E = 'Educational', R = 'Realistic';

const BUILDERS = [
  'build-i15-showcases', 'build-semantic-actions-demo', 'build-coupled-world-demo', 'build-human-ops-demo', 'build-mechanism-playback-demo',
  'build-i15-experiences', 'build-live-particles-demo', 'build-valve-spray-demo', 'build-workstation-c02', 'build-compressor-demo',
  'build-character-demo', 'build-automotive-showcase', 'build-class910-lessons',
];

// [group, bundle, title, style, extra]. `source` is a lesson JSON still to be compiled into the bundle, with `assets` its hashed files.
const ENTRIES = [
  ['2D', 'i15-1-theorem-2d', 'Circle theorem, drawn step by step', E],
  ['2D', 'sc-quadratic', 'Worked problem: quadratic equation', E, { source: 'local/lessons/class10-maths-quadratic-worked-01.json' }],
  ['2D', 'sc-beam', 'Drag the load on a beam (pointer interaction)', E, { source: 'lessons/reference/civil-beam-drag-load.json' }],
  ['Vehicles', 'sc-automotive', 'Automotive showcase: textured car on a road', R, { source: 'local/showcase/automotive-showcase.json', assets: 'local/showcase/assets' }],
  ['Vehicles', 'x-vehicle', 'Vehicle motion, explained', E],
  ['Machinery', 'sc-workstation', 'Workstation: motor, belt, conveyor and press', E, { source: 'local/lessons/workstation-teaching-c02.json' }],
  ['Machinery', 'sc-compressor', 'Air compressor with flow', R, { source: 'local/lessons/compressor-demo.json' }],
  ['Machinery', 'x-mechanism', 'Gears and mechanisms', E],
  ['Full-body humans', 'sc-character', 'Skinned human: idle, walk, reach', R, { source: 'local/character-demo/character-demo.json', assets: 'local/character-demo/assets' }],
  ['Full-body humans', 'x-handling', 'Figure handling an object', E],
  ["Rubik's Cube", 'x-cube', 'Cube scramble and solve', E],
  ['Walking', 'action-walk', 'Walking to a target', E],
  ['Robot manipulation', 'action-robot-carry', 'Robot arm carries a part', E],
  ['Cloth', 'sc-cloth-live', 'Live cloth with grab and release buttons', E, { url: '/?lesson=cloth', file: 'local/cloth-live-demo.ves' }],
  ['Cloth', 'x-soft', 'Soft materials, recorded', E],
  ['Particles', 'live-particles', 'Live spray and smoke with controls', E],
  ['Particles', 'valve-spray', 'Valve and spray, recorded', E],
  ['Live valve control', 'coupled-valve', 'Turn the valve; the arm lets go', E],
  ['Combined A+B+C', 'coupled-abc', 'Rig, rigid body, cloth and particles together', E],
  ['Environment streaming', 'i15-8-regions', 'Regions load and unload as the view moves', E],
  ['Long form', 'intermediate-tour', 'Intermediate tour (all fixtures in one lesson)', E],
];

const run = (args) => execFileSync(process.execPath, args, { stdio: 'pipe' });
const lastLine = (e) => String(e.stderr || e.message).trim().split('\n').filter((l) => /Error|error/.test(l)).pop() ?? 'failed';

async function build() {
  const { decodeLessonStrict } = await import('../../packages/codec/dist/index.js');
  mkdirSync(OUT, { recursive: true });
  const problems = [];
  for (const name of BUILDERS) {
    try { run([`lessons/catalog/${name}.mjs`]); console.log(`built ${name}`); } catch (e) { problems.push(`${name}: ${lastLine(e)}`); console.log(`FAILED ${problems.at(-1)}`); }
  }
  const rows = ENTRIES.map(([group, bundle, title, style, extra = {}]) => {
    const row = { group, bundle, title, style, url: extra.url ?? `/?bundle=${bundle}` };
    try {
      const dir = `${BUNDLES}/${bundle}`;
      if (extra.source) {
        mkdirSync(`${dir}/assets`, { recursive: true });
        run(['tools/build/dist/cli.js', 'compile', extra.source, '--out', `${dir}/lesson.ves`, '--manifest', `${dir}/manifest.json`]);
        if (extra.assets) for (const f of readdirSync(extra.assets)) copyFileSync(`${extra.assets}/${f}`, `${dir}/assets/${f}`);
      }
      const file = extra.file ?? `${dir}/lesson.ves`;
      const lesson = decodeLessonStrict(new Uint8Array(readFileSync(file)));
      row.seconds = lesson.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10;
      row.capabilities = lesson.metadata.requiredCapabilities;
      row.instructionBytes = statSync(file).size;
      row.assetBytes = lesson.assets.reduce((n, a) => n + a.sizeBytes, 0);
    } catch (e) { row.error = lastLine(e); }
    return row;
  });
  writeFileSync(`${OUT}/catalog.json`, JSON.stringify({ builtAt: new Date().toISOString(), problems, rows }, null, 1));
  console.log(`${rows.filter((r) => !r.error).length}/${rows.length} entries ready; problems: ${problems.length}`);
  for (const r of rows.filter((x) => x.error)) console.log(`NOT AVAILABLE ${r.bundle}: ${r.error}`);
}

async function measure() {
  const { BrowserSession, findBrowser } = await import('../../tools/caretaker/dist/cdp.js');
  const base = `http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}`;
  const { default: sharp } = await import('sharp');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const catalog = JSON.parse(readFileSync(`${OUT}/catalog.json`, 'utf8'));
  for (const row of catalog.rows.filter((r) => !r.error)) {
    const s = new BrowserSession(findBrowser(), { gpu: true });
    try {
      await s.start(); await s.resize(1100, 760);
      const t0 = Date.now(); await s.navigate(base + row.url);
      for (let i = 0; i < 150 && (await s.evaluate('String(!!window.__player)')) !== 'true'; i++) await sleep(100);
      if ((await s.evaluate('String(!!window.__player)')) !== 'true') throw new Error(await s.evaluate('document.getElementById("message").textContent'));
      const mountMs = Date.now() - t0;
      await sleep(2500);
      await s.evaluate(`(async()=>{await window.__player.seek(${(row.seconds * 0.45).toFixed(1)});return '';})()`); await sleep(2500);
      // the thumbnail is the board only, not the player controls
      const box = JSON.parse(await s.evaluate('(()=>{const r=[...document.querySelectorAll("#player svg,#player canvas")].map((e)=>e.getBoundingClientRect()).sort((a,b)=>b.width*b.height-a.width*a.height)[0];return JSON.stringify({left:Math.round(r.x+scrollX),top:Math.round(r.y+scrollY),width:Math.round(r.width),height:Math.round(r.height)});})()'));
      await sharp(await s.screenshot()).extract(box).toFile(`${OUT}/${row.bundle}.png`);
      const frames = JSON.parse(await s.evaluate(`(async()=>{const d=[];window.__player.play();let last=performance.now();const end=last+3000;await new Promise(done=>{const f=(n)=>{d.push(n-last);last=n;n<end?requestAnimationFrame(f):done();};requestAnimationFrame(f);});window.__player.pause();d.sort((a,b)=>a-b);return JSON.stringify({median:d[d.length>>1],p95:d[Math.floor(d.length*0.95)]});})()`));
      const gpu = await s.evaluate('(()=>{const g=document.createElement("canvas").getContext("webgl2");const x=g&&g.getExtension("WEBGL_debug_renderer_info");return x?g.getParameter(x.UNMASKED_RENDERER_WEBGL):"unknown";})()');
      const errors = [...(s.drainErrors?.() ?? []).filter((e) => !/favicon|status of 404/.test(e)), ...JSON.parse(await s.evaluate('JSON.stringify((window.__assetErrors??[]).map((e)=>e.message??String(e)))'))];
      row.measured = { mountMs, frameMedianMs: Math.round(frames.median), frameP95Ms: Math.round(frames.p95), gpu, errors: errors.slice(0, 3) };
    } catch (e) { row.measured = { errors: [String(e.message ?? e)], failed: true }; }
    finally { await s.close(); }
    console.log(row.bundle, JSON.stringify({ ...row.measured, gpu: undefined }));
    writeFileSync(`${OUT}/catalog.json`, JSON.stringify(catalog, null, 1));
  }
}

if (!existsSync('packages/codec/dist/index.js')) throw new Error('run npm run build first');
await (process.argv.includes('--measure') ? measure() : build());
