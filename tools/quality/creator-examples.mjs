#!/usr/bin/env node
// Rebuild the three Creator 01 examples (Creator, Business, Education) in both shapes into local/creator/ (git-ignored).
// Run from the repository root after `npm run build`:  node tools/quality/creator-examples.mjs
// Export one:  npm run video -- local/creator/<name>.ves --aspect 9:16 --out local/creator/<name>.mp4
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const load = (f) => import(pathToFileURL(`${process.cwd()}/apps/site/${f}`).href);
const [p, sb, r] = await Promise.all([load('project.mjs'), load('storyboard.mjs'), load('recipes.mjs')]);
const make = (id, template, script, extra = {}) => {
  let pr = p.sanitizeProject({ id, templateId: template, script, blocks: p.reblock(script), ...extra });
  return p.sanitizeProject({ ...pr, scenes: sb.planStoryboard(pr) });
};
const projects = {
  'creator-story': make('creator-story', 'illustrated-story', 'This is a made-up story about a new community library. A student walks past it on the way home. The student steps inside and puts a bag down by a desk. Rows of books fill the shelves. The student chooses one book and opens it. The walk home can wait a little longer.'),
  'business-launch': make('business-launch', 'product-launch', 'Marigold is a fictional notebook, made up for this demonstration. Loose notes are easy to lose. Marigold keeps them in one reusable cover. When the pages are full, you swap in a new refill and keep the cover. See the sample page to learn more.', { details: { cta: 'See the sample page' } }),
  'education-array': make('education-array', 'class-lesson', 'Today we find out what 2 × 3 means. Draw 2 rows with 3 squares in each row. Count them: 2 × 3 makes 6 squares. Half of one bar is written 1/2. Multiplication counts equal groups.'),
};
mkdirSync('local/creator', { recursive: true });
for (const [name, pr] of Object.entries(projects)) {
  for (const aspect of ['16:9', '9:16']) {
    const n = `${name}-${aspect.replace(':', 'x')}`;
    const q = p.sanitizeProject({ ...pr, aspect });
    writeFileSync(`local/creator/${n}.project.json`, JSON.stringify(q, null, 2));
    writeFileSync(`local/creator/${n}.json`, JSON.stringify(r.buildLesson(q), null, 1));
    try { console.log(n, execFileSync(process.execPath, ['tools/build/dist/cli.js', 'compile', `local/creator/${n}.json`, '--out', `local/creator/${n}.ves`, '--manifest', `local/creator/${n}.manifest.json`], { encoding: 'utf8' }).trim().slice(-200)); }
    catch (e) { console.log(n, 'FAIL', (e.stdout + e.stderr).slice(0, 1500)); process.exitCode = 1; }
  }
}
