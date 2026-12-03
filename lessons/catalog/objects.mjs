#!/usr/bin/env node
// CLI over the semantic catalog and the local asset index. Prints JSON.
//   npm run objects -- list [--category vehicles] [--query car]
//   npm run objects -- show <object>
//   npm run objects -- instantiate <object> [--prefix a-] [--tick 0] [--set wheelRadius=32] [--set scale=0.8]
//   npm run objects -- import <file> --kind svg|png|glb|blender|external --id <slug> --alt "..." [--source "..."] [--license CC0-1.0] [--catalog <object>]
//   npm run objects -- assets [--kind image|model|vector] [--query text] [--catalog <object>]
//   npm run objects -- place <assetId> [--object-id id] [--x 0 --y 0 --w 200 --h 200]
import { parseArgs } from 'node:util';
import { describe, instantiateObject, listObjects } from './semantic.mjs';
import { importAsset, instantiateAsset, searchAssets } from './asset-store.mjs';

const print = (value) => console.log(JSON.stringify(value, null, 2));
const text = { type: 'string' };

try {
  const { positionals: [command, target], values: v } = parseArgs({ allowPositionals: true, options: {
    category: text, query: text, prefix: text, tick: text, set: { type: 'string', multiple: true }, kind: text, id: text, alt: text,
    source: text, license: text, catalog: text, 'object-id': text, x: text, y: text, w: text, h: text,
  } });
  const number = (s) => (s === undefined ? undefined : Number(s));
  const need = () => { if (!target) throw new Error(`${command} needs a name or file`); return target; };
  if (command === 'list') print(listObjects({ category: v.category, query: v.query }).map(({ id, name, category, synonyms }) => ({ id, name, category, synonyms })));
  else if (command === 'show') {
    const found = describe(need());
    if (!found) throw new Error(`unknown object "${target}"`);
    print(found);
  } else if (command === 'instantiate') {
    const params = Object.fromEntries((v.set ?? []).map((pair) => { const [k, n] = pair.split('='); return [k, Number(n)]; }));
    print(instantiateObject(need(), { prefix: v.prefix, tick: number(v.tick), params }));
  } else if (command === 'import') {
    const result = await importAsset({ path: need(), kind: v.kind ?? 'external', id: v.id, alt: v.alt, source: v.source, licence: v.license, catalog: v.catalog });
    print(result);
    if (!result.ok) process.exitCode = 1;
  } else if (command === 'assets') print(searchAssets({ kind: v.kind, query: v.query, catalog: v.catalog }));
  else if (command === 'place') print(instantiateAsset(need(), { objectId: v['object-id'], x: number(v.x), y: number(v.y), w: number(v.w), h: number(v.h) }));
  else throw new Error('usage: objects <list|show|instantiate|import|assets|place> (see lessons/catalog/objects.mjs)');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
