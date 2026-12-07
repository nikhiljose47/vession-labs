// Development-only route trace (I03, ADR 0087). Prints, per lesson, what the selective runtime plan derives from the content and what a
// SelectiveHost with counting loaders really requests/initialises/disposes while every scene is activated; with --bundle it also checks
// the production bundler graph of the player entry for STATIC edges to optional engines. Provider calls are 0 by construction (no provider is imported).
// Usage: node tools/quality/route-trace.mjs [--bundle] [--json] <lesson.json|lesson.ves>...   (needs `npm run build`)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..', '..');
const mod = (p) => import(pathToFileURL(resolve(root, p)).href);
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const files = args.filter((a) => !a.startsWith('--'));
const { compile } = await mod('packages/authoring/dist/index.js');
const { decodeLessonStrict } = await mod('packages/codec/dist/index.js');
const { planRuntime, planScenes, SelectiveHost, OPTIONAL_MODULES } = await mod('packages/runtime/dist/index.js');

const rows = [];
for (const f of files) {
  let lesson; let planCaps;
  if (f.endsWith('.ves')) lesson = decodeLessonStrict(new Uint8Array(readFileSync(f)));
  else {
    const r = compile(readFileSync(f, 'utf8'));
    if (!r.lesson) { rows.push({ file: f, error: r.diagnostics.filter((d) => d.severity === 'error').slice(0, 3).map((d) => `${d.code} ${d.path} ${d.message}`) }); continue; }
    lesson = r.lesson; planCaps = r.planCapabilities;
  }
  const plan = planRuntime(lesson); const scenes = planScenes(lesson);
  const loaders = Object.fromEntries(OPTIONAL_MODULES.map((m) => [m, async () => ({ createDriver: () => ({ sync: () => ({}), dispose() {} }) })]));
  const host = new SelectiveHost(plan, loaders, scenes);
  for (let i = 0; i < scenes.length; i++) host.activateScene(i);
  await Promise.all(plan.modules.map((m) => host.load(m).catch(() => undefined)));
  const denied = []; for (const m of OPTIONAL_MODULES) if (!plan.modules.includes(m)) { try { await host.load(m); } catch { denied.push(m); } }
  host.dispose();
  rows.push({ file: f, capabilities: plan.capabilities, modules: plan.modules, is2dOnly: plan.is2dOnly, sceneModules: scenes.map((s) => s.modules), planCapabilities: planCaps ?? null, counters: host.counters, deniedWithoutLoading: denied, providerCalls: 0 });
}

let bundle = null;
if (flags.has('--bundle')) {
  const esbuild = await import('esbuild');
  const res = await esbuild.build({ entryPoints: [resolve(root, 'packages/player/dist/index.js')], bundle: true, splitting: true, format: 'esm', outdir: 'out', write: false, metafile: true, minify: true, external: ['three', 'katex'], logLevel: 'error' });
  const OPT = /(^three($|\/))|gpu3d|runtime\/dist\/world|render\/spatial|simulation-module|spatial\/(evaluate|geometry|glb|particles)/;
  const entryKey = Object.keys(res.metafile.outputs).find((k) => res.metafile.outputs[k].entryPoint);
  // chunks reachable from the entry through STATIC edges only
  const seen = new Set(); const stack = [entryKey];
  while (stack.length) { const k = stack.pop(); if (seen.has(k)) continue; seen.add(k); for (const i of res.metafile.outputs[k].imports) if (i.kind === 'import-statement' && !i.external) stack.push(i.path); }
  const staticExternal = [...seen].flatMap((k) => res.metafile.outputs[k].imports.filter((i) => i.kind === 'import-statement' && i.external).map((i) => i.path));
  const staticInputs = [...seen].flatMap((k) => Object.keys(res.metafile.outputs[k].inputs));
  const optBytes = [...seen].reduce((n, k) => n + Object.entries(res.metafile.outputs[k].inputs).filter(([p]) => OPT.test(p)).reduce((m, [, v]) => m + v.bytesInOutput, 0), 0);
  const dynamic = [...seen].flatMap((k) => res.metafile.outputs[k].imports.filter((i) => i.kind === 'dynamic-import').map((i) => i.path));
  bundle = {
    entryBytes: [...seen].reduce((n, k) => n + res.metafile.outputs[k].bytes, 0), staticChunks: seen.size, dynamicImports: [...new Set(dynamic)].sort(),
    staticExternalImports: [...new Set(staticExternal)].sort(), optionalEngineInputsInStaticClosure: staticInputs.filter((p) => OPT.test(p)).sort(), optionalEngineBytesInStaticClosure: optBytes,
    staticThree: staticExternal.some((p) => p === 'three' || p.startsWith('three/')),
  };
}
if (flags.has('--json')) console.log(JSON.stringify({ rows, bundle }, null, 1));
else {
  for (const r of rows) {
    if (r.error) { console.log(`${r.file}: COMPILE ERROR ${r.error.join(' | ')}`); continue; }
    const c = r.counters;
    console.log(`${r.file}\n  modules=[${r.modules}] is2dOnly=${r.is2dOnly} requested=${JSON.stringify(c.requested)} initialized=${JSON.stringify(c.initialized)} disposed=${JSON.stringify(c.disposed)} denied-without-load=[${r.deniedWithoutLoading}] provider=0${r.planCapabilities ? ` planCaps=[${r.planCapabilities}]` : ''}`);
  }
  if (bundle) console.log(`bundle (player entry, static closure): ${bundle.staticChunks} chunk(s), ${bundle.entryBytes} B minified\n  static external imports: [${bundle.staticExternalImports}]\n  optional engine inputs in static closure (${bundle.optionalEngineBytesInStaticClosure} B): [${bundle.optionalEngineInputsInStaticClosure}]\n  dynamic imports: [${bundle.dynamicImports.length}] ${bundle.dynamicImports.join(', ')}`);
}
