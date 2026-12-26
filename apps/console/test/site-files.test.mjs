// The Console serves only listed site files. A page whose module graph reaches an unlisted file is blank, so every imported file must be on the list.
import { readFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import { expect, it } from 'vitest';

const list = readFileSync('apps/console/server.mjs', 'utf8').split('\n').find((l) => l.startsWith('const SITE_FILE = ')), served = new RegExp(/^const SITE_FILE = \/(.*)\/;/.exec(list)[1]);
it('serves every site file that the pages import', () => {
  const seen = new Set(), missing = [], queue = ['apps/site/app.js', 'apps/site/nav.js'];
  while (queue.length) {
    const f = queue.pop(); if (seen.has(f)) continue; seen.add(f); if (f.startsWith('apps/site/') && !served.test(`/${f}`)) missing.push(f);
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:^|\n)\s*(?:import|export)[^;'"]*?(?:from\s*)?['"](\.[^'"]+\.m?js)['"]|import\(\s*['"](\.[^'"]+\.m?js)['"]\s*\)/g)) queue.push(posix.join(dirname(f), m[1] ?? m[2]));
  }
  expect(seen.has('apps/site/coach-flow.mjs')).toBe(true); expect(seen.size).toBeGreaterThan(20); expect(missing).toEqual([]);
});
