// I15 contact sheets for a PERSON to review: board frames of each bundle at several times, desktop or phone width, in headless software WebGL.
// Screenshots are not approval. Needs the builders, then the demo server.
//   node docs/amateur/examples/i15-visual-sheet.mjs <sheet-name> [--phone] <bundle>...      -> local/i15/sheets/<sheet-name>.png
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawnOriginal = cp.spawn; cp.spawn = (exe, args, o) => spawnOriginal(exe, [...args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], o); syncBuiltinESMExports();
const { BrowserSession, findBrowser } = await import('../../../tools/caretaker/dist/cdp.js');
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2), name = args.shift(), phone = args[0] === '--phone' && !!args.shift();
const base = `http://127.0.0.1:${process.env.VESSION_DEMO_PORT ?? 4173}`;
const fractions = (process.env.AT ?? '0.15,0.5,0.9').split(',').map(Number);
mkdirSync('local/i15/sheets/frames', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(phone ? 390 : 1000, phone ? 1400 : 1000);
const cells = [], notes = [];
for (const bundle of args) {
  await s.navigate(`${base}/?bundle=${bundle}`);
  for (let i = 0; i < 60 && !(await s.evaluate('!!window.__player')); i++) await sleep(300);
  await sleep(3500);
  const { decodeLessonStrict } = await import('../../../packages/codec/dist/index.js');
  const total = decodeLessonStrict(new Uint8Array(readFileSync(`local/audio/export/${bundle}/lesson.ves`))).scenes.reduce((n, x) => n + x.durationTicks, 0) / 10;
  for (const f of fractions) {
    const t = Math.round(total * f * 10) / 10;
    await s.evaluate(`window.__player.seek(${t})`); await sleep(1600);
    const r = JSON.parse(await s.evaluate('(()=>{const e=document.querySelector(".vp-stage")??document.getElementById("player");const r=e.getBoundingClientRect();return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height,o:document.documentElement.scrollWidth-innerWidth})})()'));
    const file = `${bundle}-${Math.round(f * 100)}.png`;
    writeFileSync(`local/i15/sheets/frames/${file}`, await s.screenshot());
    cells.push({ file, r, label: `${bundle} ${t}s / ${total}s${r.o > 0 ? `  page overflows by ${r.o}px` : ''}` });
  }
  const errors = (s.drainErrors?.() ?? []).filter((e) => !/favicon|status of 404/.test(e));
  const asset = await s.evaluate('JSON.stringify((window.__assetErrors??[]).map(e=>e.message))');
  if (errors.length || asset !== '[]') notes.push(`${bundle}: ${errors.slice(0, 2).join(' | ')} ${asset}`);
}
const scale = phone ? 0.7 : 0.42;
const html = `<body style="margin:0;background:#333;font:12px sans-serif;color:#fff;display:grid;grid-template-columns:repeat(${fractions.length},max-content);gap:4px">${cells.map((c) =>
  `<div><div>${c.label}</div><div style="width:${c.r.w * scale}px;height:${c.r.h * scale}px;overflow:hidden"><img src="frames/${c.file}" style="transform-origin:0 0;transform:scale(${scale}) translate(${-c.r.x}px,${-c.r.y}px)"></div></div>`).join('')}</body>`;
writeFileSync('local/i15/sheets/sheet.html', html);
await s.resize(Math.ceil(fractions.length * ((cells[0]?.r.w ?? 300) * scale + 4)), Math.ceil(args.length * ((cells[0]?.r.h ?? 200) * scale + 20)));
const { pathToFileURL } = await import("node:url"); await s.navigate(pathToFileURL("local/i15/sheets/sheet.html").href); await sleep(1500);
writeFileSync(`local/i15/sheets/${name}.png`, await s.screenshot());
await s.close();
console.log(`local/i15/sheets/${name}.png`, notes.length ? notes.join('\n') : 'no page or asset errors');
