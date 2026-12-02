#!/usr/bin/env node
// Derives knowledge/capabilities.json from the built protocol and authoring packages.
//   node tools/quality/sync-capabilities.mjs           rewrite the file
//   node tools/quality/sync-capabilities.mjs --check   exit 1 if the file differs (no write)
// Needs `npm run build` first. The wire/capability fields come from code, never from hand edits.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MANDATORY_CAPABILITIES, PROTOCOL_SUPPORT } from '../../packages/protocol/dist/index.js';
import { AUTHORING_OPS } from '../../packages/authoring/dist/index.js';

export function deriveCapabilities() {
  return {
    generatedFrom: 'PROTOCOL_SUPPORT and AUTHORING_OPS; regenerate with `node tools/quality/sync-capabilities.mjs`, never edit by hand',
    wire: { major: PROTOCOL_SUPPORT.major, maxMinor: PROTOCOL_SUPPORT.maxMinor },
    capabilities: [...PROTOCOL_SUPPORT.capabilities],
    mandatory: [...MANDATORY_CAPABILITIES],
    authoringOps: Object.keys(AUTHORING_OPS),
  };
}

const target = fileURLToPath(new URL('../../knowledge/capabilities.json', import.meta.url));
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = `${JSON.stringify(deriveCapabilities(), null, 2)}\n`;
  if (process.argv.includes('--check')) {
    const current = readFileSync(target, 'utf8').replace(/\r\n/g, '\n');
    if (current !== text) { console.error('knowledge/capabilities.json is stale; run sync-capabilities.mjs'); process.exit(1); }
    console.log('knowledge/capabilities.json matches the code');
  } else { writeFileSync(target, text); console.log('wrote', target); }
}
