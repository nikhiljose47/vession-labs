#!/usr/bin/env node
// Does each recording fit the slot its cue declares? Reads a scene plan and a { cueId: "file.wav" } map, measures the real decoded duration with
// ffprobe and reports. It never speeds up, trims or pads anything: a recording longer than its slot is a mismatch for a person to resolve.
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';

const [planPath, mapPath] = process.argv.slice(2);
if (!planPath || !mapPath) { process.stderr.write('usage: node tools/video/narration-fit.mjs <plan.json> <files.json>\n'); process.exit(2); }
const plan = JSON.parse(readFileSync(planPath, 'utf8')), map = JSON.parse(readFileSync(mapPath, 'utf8')), fps = plan.fps;
const probe = (file) => { const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8', windowsHide: true }); const v = Number(r.stdout.trim()); return r.status === 0 && Number.isFinite(v) ? v : null; };
let bad = 0;
for (const c of plan.audio?.cues ?? []) {
  const slot = (c.end - c.start) / fps, rel = map[c.id];
  if (c.source === 'text-only' || rel === undefined) { process.stdout.write(`${c.id}: slot ${slot.toFixed(2)} s, ${c.source === 'text-only' ? 'caption only' : 'NO RECORDING'}\n`); if (c.source !== 'text-only') bad += 1; continue; }
  const file = resolve(dirname(resolve(mapPath)), rel), d = existsSync(file) ? probe(file) : null;
  if (d === null) { process.stdout.write(`${c.id}: recording unreadable (${rel})\n`); bad += 1; continue; }
  const verdict = d > slot + 1 / fps ? `TOO LONG by ${(d - slot).toFixed(2)} s: lengthen the cue, shorten the text or record again; nothing was changed` : `fits (${(slot - d).toFixed(2)} s of silence follows)`;
  if (d > slot + 1 / fps) bad += 1;
  process.stdout.write(`${c.id}: slot ${slot.toFixed(2)} s, recording ${d.toFixed(2)} s, ${verdict}\n`);
}
process.exit(bad ? 1 : 0);
