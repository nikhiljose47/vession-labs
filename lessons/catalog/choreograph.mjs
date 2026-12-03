// A05 choreography CLI (authoring only). Run `npm run build` first.
//   node lessons/catalog/choreograph.mjs --list
//   node lessons/catalog/choreograph.mjs lessons/choreography/<name>.json local/lessons/<name>.json
// Then: npm run vession -- compile local/lessons/<name>.json
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { lowerLesson, RECIPES, PRESETS, EASINGS } from './choreography.mjs';

const [input, output] = process.argv.slice(2);
if (input === '--list') {
  console.log(JSON.stringify({ status: 'experimental', recipes: RECIPES, presets: PRESETS, easings: Object.keys(EASINGS) }, null, 2));
} else if (!input || !output || resolve(input) === resolve(output)) {
  console.error('usage: choreograph.mjs --list | <source.json> <out.json> (the two files must differ)');
  process.exitCode = 2;
} else {
  try {
    const { lesson, report } = lowerLesson(JSON.parse(await readFile(input, 'utf8')));
    await mkdir(dirname(resolve(output)), { recursive: true });
    await writeFile(output, `${JSON.stringify(lesson, null, 2)}\n`);
    console.log(JSON.stringify({ wrote: output, scenes: report }, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
