// F04H: copy a finished CF04 job's video into local/cf04/films and record its measured facts (ffprobe + ebur128 on the file
// itself, the job's own status metrics) for the review page. Usage:
//   node lessons/catalog/f04h-publish.mjs <project> <jobId> <outName> <order> [kind words...]
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { root } from './cf03-film.mjs';

const FF = process.env.USERPROFILE ? `${process.env.USERPROFILE}/AppData/Local/Microsoft/WinGet/Links/` : '';
const bin = (n) => (existsSync(`${FF}${n}.exe`) ? `${FF}${n}.exe` : n);
const [project, job, out, order, ...kind] = process.argv.slice(2);
const dir = root(`local/cf04/jobs/${project}/${job}`), st = JSON.parse(readFileSync(`${dir}/status.json`, 'utf8'));
const spec = JSON.parse(readFileSync(`${dir}/job.json`, 'utf8')).spec;
const proj = JSON.parse(readFileSync(root(`local/cf035/project/${project}.json`), 'utf8'));
const src = `${dir}/${st.video}`; copyFileSync(src, root(`local/cf04/films/${out}.mp4`));
const probe = spawnSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height', '-of', 'json', src], { encoding: 'utf8' });
const p = JSON.parse(probe.stdout), v = p.streams.find((s) => s.width), a = p.streams.find((s) => !s.width);
const loud = spawnSync(bin('ffmpeg'), ['-nostdin', '-i', src, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const I = loud.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)[0], TP = loud.match(/Peak:\s+(-?[\d.]+) dBFS/g)?.at(-1)?.match(/-?[\d.]+/)[0];
const m = st.metrics, au = st.audio;
const measured = {
  'Create job': `${project} / ${job}`, file: `${(+p.format.duration).toFixed(2)} s, ${v.width}x${v.height} ${v.codec_name} 30 fps + ${a?.codec_name ?? 'no audio'}`,
  loudness: `${I} LUFS integrated, ${TP} dBTP true peak (ebur128 on the file)`,
  ...(m ? { contact: `penetration fingers ${m.penetrationMm?.fingers ?? '-'} mm, hands ${m.penetrationMm?.hands ?? '-'} mm, body ${m.penetrationMm?.body ?? '-'} mm; foot slip ${m.footSlipMm} mm; object jump ${m.objectJumpMm} mm` } : { contact: 'no characters (mechanism route)' }),
  ...(au ? { sound: `${au.beds} ambience beds, ${au.cues} cues; footsteps ${au.footstepsSounded}/${au.footstepContacts} contacts sounded` } : {}),
  route: spec.route === 'mechanism' ? `reused existing lesson: ${spec.mechanism}` : 'character baker',
};
const limits = [...(au?.pending ?? []).map((x) => `pending: ${x}`)];
writeFileSync(root(`local/cf04/films/${out}.status.json`), JSON.stringify({ order: Number(order), title: proj.present.title + (spec.aspect === '9:16' ? ' (portrait 9:16)' : ''), kind: kind.join(' '), fixture: Boolean(proj.meta?.fixture), label: spec.label ?? null, portrait: spec.aspect === '9:16', video: `${out}.mp4`, measured, limits }, null, 1));
console.log(out, measured.file, measured.loudness);
