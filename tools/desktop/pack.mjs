#!/usr/bin/env node
/**
 * Makes a ready-to-run Windows folder of Vession for one teacher: Native 2D only, no installer, no Blender.
 *   npm run pack:desktop            builds and writes the folder dist/desktop/Vession-2D
 *   npm run pack:desktop -- --zip   also writes dist/desktop/Vession-2D.zip
 * Nothing is uploaded. Only files tracked by git, built code, the npm packages the app really loads, Node and FFmpeg are copied, so local/
 * (lessons, settings, keys, recordings) and reports/ can never be included. It contains authoring tools: see docs/client-distribution.md.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url)), here = fileURLToPath(new URL('.', import.meta.url));
const slash = (p) => p.split(sep).join('/');

/** Tracked files the app reads. Tests, 3D sources, other tools and the owner's status documents stay out. */
const WANTED = [
  /^package\.json$/, /^apps\/(?:site|console)\//, /^knowledge\//, /^quality\//, /^samples\//, /^lessons\//,
  /^docs\/(?:external-authoring|teaching|visual|interaction|assets)\//, /^docs\/(?:about-engine|performance|roadmap)\.md$/, /^docs\/caretaker\/teaching-and-ofi-policy\.md$/,
  /^packages\/(?:protocol|codec|authoring|runtime|player|gpu3d)\/(?:package\.json$|schema\/)/, /^tools\/(?:build|caretaker)\/package\.json$/,
  /^tools\/(?:video|film|assets)\/[^/]+\.mjs$/,
];
const UNWANTED = [/(?:^|\/)tests?\//, /\.test\.[a-z]+$/, /(?:^|\/)local\//, /(?:^|\/)reports\//, /\.(?:env|key|pem)$/];
export const wanted = (path) => WANTED.some((r) => r.test(path)) && !UNWANTED.some((r) => r.test(path));

/** Names that must never be in the folder, and text that must never be in its files. Returns the problems found. */
export function privateProblems(folder, home = homedir()) {
  const out = [], needles = [home, home.replaceAll('\\', '/'), home.replaceAll('\\', '\\\\')].filter((x) => x.length > 3).map((x) => x.toLowerCase());
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() && !entry.isDirectory()) { out.push(`${entry.name}: a link`); continue; }
    if (!entry.isFile()) continue;
    const full = join(entry.parentPath, entry.name), rel = slash(relative(folder, full));
    if (/(?:^|\/)(?:local|reports|\.git)\//.test(rel) || /(?:^|\/)\.env|\.(?:key|pem)$|(?:^|\/)(?:caretaker|voices|users)\.json$/.test(rel)) out.push(`${rel}: private file`);
    if (/\.(?:exe|png|jpg|wasm|ves)$/.test(rel)) continue;
    const text = readFileSync(full, 'utf8'), low = text.toLowerCase();
    if (needles.some((n) => low.includes(n))) out.push(`${rel}: contains the path of this computer's user folder`);
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-ant-[A-Za-z0-9_-]{20,}|\bAKIA[A-Z0-9]{16}\b/.test(text)) out.push(`${rel}: looks like it contains a key`);
  }
  return out;
}

const findExe = (name, override) => {
  const run = override ? null : spawnSync('where.exe', [name], { encoding: 'utf8', windowsHide: true });
  const found = override || (run.status === 0 ? run.stdout.split(/\r?\n/)[0].trim() : '');
  if (!found || !existsSync(found)) throw new Error(`${name} was not found on this computer. Install it first.`);
  return realpathSync(found);
};
const copy = (from, to) => { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); };

async function main() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Run this on 64-bit Windows: it copies the Windows programs of this computer.');
  const base = join(root, 'dist/desktop'), out = join(base, 'Vession-2D'), app = join(out, 'app'), zip = join(base, 'Vession-2D.zip');
  const ffmpeg = findExe('ffmpeg.exe', process.env.VESSION_FFMPEG); // before the slow steps
  // A folder someone has tried holds their work: never delete it silently.
  if (existsSync(join(app, 'local'))) throw new Error(`${out} has been used (app\\local exists). Move or delete that folder yourself, then run this again.`);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  // Only tracked files are copied, so a new file that git does not know yet would be missing and its page would not open.
  const fresh = git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter((p) => p && wanted(p));
  if (fresh.length) throw new Error(`Git does not track these new files yet, so they would be missing from the copy. Commit them (or git add them) first:\n  ${fresh.join('\n  ')}`);
  console.log('Building...');
  execFileSync('npm.cmd', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
  rmSync(out, { recursive: true, force: true }); rmSync(zip, { force: true });

  const files = git('ls-files', '-z').split('\0').filter((p) => p && wanted(p) && existsSync(join(root, p)));
  for (const p of files) copy(join(root, p), join(app, p));
  for (const p of ['packages/protocol', 'packages/codec', 'packages/authoring', 'packages/runtime', 'packages/player', 'packages/gpu3d', 'tools/build', 'tools/caretaker']) {
    cpSync(join(root, p, 'dist'), join(app, p, 'dist'), { recursive: true, filter: (f) => !/\.(?:map|d\.ts|tsbuildinfo)$/.test(f) });
  }

  // Which npm packages does the app load? Ask the bundler instead of keeping a list by hand. Optional heavy ones are left out.
  const { build } = await import('esbuild');
  const LEFT_OUT = ['sharp', '@huggingface/transformers', '@recast-navigation/core', '@recast-navigation/generators', '@dimforge/rapier3d-deterministic-compat'];
  const { metafile } = await build({
    absWorkingDir: root, entryPoints: ['apps/console/server.mjs', 'tools/video/export.mjs', 'tools/film/film-run.mjs', 'tools/build/dist/cli.js', 'tools/caretaker/dist/cli.js'],
    bundle: true, write: false, outdir: 'unused', platform: 'node', format: 'esm', metafile: true, logLevel: 'error', external: LEFT_OUT, tsconfigRaw: { compilerOptions: {} },
  });
  const packages = new Set(['node_modules/katex']), missing = [];
  for (const input of Object.keys(metafile.inputs)) {
    const pkg = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (pkg) packages.add(pkg[1]); else if (!existsSync(join(app, input))) missing.push(input);
  }
  if (missing.length) throw new Error(`The app loads files that this script does not copy. Add them to WANTED in tools/desktop/pack.mjs:\n  ${missing.join('\n  ')}`);
  for (const p of packages) cpSync(join(root, p), join(app, p), { recursive: true, dereference: true, filter: (f) => !/\.(?:map|d\.ts|d\.mts|d\.cts)$/.test(f) });
  // Workspace packages are links in this repository, and a ZIP cannot hold links. A one-line module keeps a single copy of each.
  for (const name of ['protocol', 'codec', 'authoring', 'runtime', 'player', 'gpu3d']) {
    const { exports } = JSON.parse(readFileSync(join(root, 'packages', name, 'package.json'), 'utf8')), at = join(app, 'node_modules/@vession', name), map = {};
    mkdirSync(at, { recursive: true });
    Object.entries(exports).forEach(([key, value], i) => {
      if (!value.import) return;
      writeFileSync(join(at, `${i}.js`), `export * from '../../../packages/${name}/${value.import.slice(2)}';\n`); map[key] = `./${i}.js`;
    });
    writeFileSync(join(at, 'package.json'), `${JSON.stringify({ name: `@vession/${name}`, private: true, type: 'module', exports: map }, null, 2)}\n`);
  }

  copy(process.execPath, join(out, 'tools/node.exe')); copy(ffmpeg, join(out, 'tools/ffmpeg.exe'));
  const licence = (exe) => [dirname(exe), dirname(dirname(exe))].map((d) => join(d, 'LICENSE')).find(existsSync);
  const texts = { node: licence(process.execPath), ffmpeg: licence(ffmpeg) };
  for (const [name, file] of Object.entries(texts)) if (file) copy(file, join(out, 'tools', `${name}-LICENSE.txt`));
  const version = spawnSync(ffmpeg, ['-version'], { encoding: 'utf8', windowsHide: true }).stdout.split(/\r?\n/)[0];
  writeFileSync(join(out, 'tools/NOTICES.txt'), [`Node.js ${process.version} (https://nodejs.org, licence: https://github.com/nodejs/node/blob/main/LICENSE)`,
    `${version}\r\nFFmpeg is free software under its own licence (GPL for this kind of build). Source: https://ffmpeg.org and https://www.gyan.dev/ffmpeg/builds/`,
    'The npm packages in app/node_modules keep their own licence files.', 'Vession itself has no redistribution licence: please do not pass this folder on.', ''].join('\r\n\r\n'));

  const crlf = (text) => text.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n');
  copy(join(here, 'start.mjs'), join(app, 'start.mjs'));
  writeFileSync(join(out, 'READ ME FIRST.txt'), crlf(readFileSync(join(here, 'READ-ME-FIRST.txt'), 'utf8')));
  writeFileSync(join(out, 'Start Vession.cmd'), crlf('@echo off\ntitle Vession\ncd /d "%~dp0"\nif not exist "tools\\node.exe" (\n  echo Please extract the whole ZIP first: right-click it and choose Extract All.\n  pause\n  exit /b 1\n)\n"tools\\node.exe" "app\\start.mjs"\nif errorlevel 1 pause\n'));
  writeFileSync(join(out, 'Open my videos.cmd'), crlf('@echo off\ncd /d "%~dp0"\nif not exist "app\\local\\video" mkdir "app\\local\\video"\nexplorer "app\\local\\video"\nexit /b 0\n'));
  const dirty = git('status', '--porcelain', '--untracked-files=no').trim() ? ' plus uncommitted changes' : '';
  writeFileSync(join(app, 'VERSION.txt'), `${git('rev-parse', '--short', 'HEAD').trim()}${dirty}, packed ${new Date().toISOString().slice(0, 10)}\r\n`);

  const problems = privateProblems(out);
  if (problems.length) { rmSync(out, { recursive: true, force: true }); throw new Error(`Stopped and removed the folder. Private data check:\n  ${problems.slice(0, 20).join('\n  ')}`); }
  const size = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).reduce((n, e) => n + statSync(join(e.parentPath, e.name)).size, 0);
  console.log(`Ready: ${out} (${Math.round(size(out) / 1e6)} MB). Private data check passed.${dirty ? ' It includes uncommitted changes.' : ''}`);
  if (!process.argv.includes('--zip')) { console.log('No ZIP was made. Add --zip when you are ready to send it.'); return; }
  console.log('Making the ZIP...');
  execFileSync(join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe'), ['-a', '-c', '-f', zip, '-C', base, 'Vession-2D'], { stdio: 'inherit' });
  console.log(`ZIP: ${zip} (${Math.round(statSync(zip).size / 1e6)} MB)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
