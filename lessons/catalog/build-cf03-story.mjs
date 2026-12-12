// CF03 film 2: the connected 60-90 s story from an editable direction file.
//   node lessons/catalog/build-cf03-story.mjs [direction.json] [outDir] [name]
import { readFile } from 'node:fs/promises';
import { buildFilm, root } from './cf03-film.mjs';
const [file = 'local/cf03/film/story.direction.json', out = 'local/cf03/film', name = 'story'] = process.argv.slice(2);
const direction = JSON.parse(await readFile(root(file), 'utf8'));
console.log(JSON.stringify(await buildFilm(direction, out, name)));
