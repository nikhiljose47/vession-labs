// Build illustrative, unreviewed simulation lessons into local/lessons/ (git-ignored).
//   node lessons/reference/build-sim-templates.mjs                     all templates, defaults
//   node lessons/reference/build-sim-templates.mjs --list              parameter metadata as JSON
//   node lessons/reference/build-sim-templates.mjs <id> [name=value] [preset=name]
// Needs `npm run build` first. Output is overwritten: a06-<id>.json.
import { fileURLToPath } from 'node:url';
import { SIM_TEMPLATES, buildSimulationLesson, describeTemplates } from './sim-templates.mjs';
import { write } from './lib.mjs';

const [id, ...rest] = process.argv.slice(2);
if (id === '--list') {
  console.log(JSON.stringify(describeTemplates(), null, 2));
} else {
  const params = {};
  let preset;
  for (const argument of rest) {
    const [name, value] = argument.split('=');
    if (name === 'preset') preset = value;
    else params[name] = Number(value);
  }
  for (const template of id ? [id] : Object.keys(SIM_TEMPLATES)) {
    const source = buildSimulationLesson(template, { params, preset });
    const path = fileURLToPath(new URL(`../../local/lessons/${source.metadata.lessonId}.json`, import.meta.url));
    console.log('wrote', write(path, source));
  }
}
