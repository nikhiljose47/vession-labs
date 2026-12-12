// Compile and export a CF03 film (1080p MP4, both aspects) from lessons built by cf03-film.mjs.
// The painted room and the PBR garden need different picture profiles, so the lesson is exported as two time ranges (room, garden)
// and joined with FFmpeg; audio is the lesson's own mixed track in both, already levelled (no export-time normalizing).
//   node lessons/catalog/cf03-export.mjs <name> [direction.json] [16x9|9x16|both]
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { filmTime, root } from './cf03-film.mjs';

const [name, directionFile = `local/cf03/film/${name0()}.direction.json`, which = 'both'] = process.argv.slice(2);
function name0() { return process.argv[2] ?? 'story'; }
const d = JSON.parse(await readFile(root(directionFile), 'utf8'));
const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: root('.'), stdio: ['ignore', 'pipe', 'pipe'], shell: cmd.endsWith('.cmd'), maxBuffer: 1 << 26 }); if (r.status !== 0) { console.error(r.error?.message ?? '', String(r.stdout).slice(-1500), String(r.stderr).slice(-1500)); process.exit(1); } return String(r.stdout); };
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
mkdirSync(root('local/cf03/media'), { recursive: true });
const split = filmTime(d, Object.values(d.worlds).find((w) => w.origin > 0)?.origin ?? 0);
for (const tag of which === 'both' ? ['16x9', '9x16'] : [which]) {
  const lesson = `local/cf03/film/${name}-${tag}`;
  run('node', ['tools/build/dist/cli.js', 'compile', `${lesson}.json`, '--out', `${lesson}.ves`, '--manifest', `${lesson}.manifest.json`]);
  const aspect = tag === '16x9' ? '16:9' : '9:16';
  const parts = [];
  for (const [i, [from, to, surfaces]] of [[0, split, 'local/cf02/flat'], [split, null, d.variants?.yard ? `local/cf03/garden-${d.variants.yard}` : 'local/cf03/garden']].entries()) {
    const out = `local/cf03/media/.${name}-${tag}-part${i}.mp4`;
    const args = ['run', '-s', 'video', '--', `${lesson}.ves`, '--assets', 'local/cf03/assets', '--surfaces', surfaces, '--aspect', aspect, '--renderer', 'gpu', '--no-captions', '--no-normalize', '--resolution', '1080p', '--fps', '30', '--from', String(from), ...(to === null ? [] : ['--to', String(to)]), '--overwrite', '--out', out];
    console.log(run(npm, args).split('\n').filter((l) => /^written|^gpu/.test(l)).join('\n'));
    parts.push(out);
  }
  const list = root(`local/cf03/media/.${name}-${tag}.txt`);
  writeFileSync(list, parts.map((p) => `file '${basename(p)}'`).join('\n'));
  const final = `local/cf03/media/${name}-${tag}.mp4`;
  if (existsSync(root(final))) rmSync(root(final));
  run('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', final]);
  for (const p of parts) rmSync(root(p));
  rmSync(list);
  console.log(`joined ${final}`);
}
