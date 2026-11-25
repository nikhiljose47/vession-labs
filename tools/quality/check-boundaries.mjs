#!/usr/bin/env node
/**
 * Dependency-boundary and lockfile audit (spec 01 section 3).
 *
 * Enforces, by reading actual import specifiers rather than package.json alone:
 *   - each package may import only its allowed workspace siblings;
 *   - browser packages may not import Node built-ins;
 *   - no package imports a dev-only or tooling package;
 *   - exactly one lockfile exists at the repository root.
 *
 * Exits non-zero with a precise list of violations.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Workspace packages a package may import. Mirrors spec 01 section 3. */
const ALLOWED = {
  protocol: [],
  codec: ['protocol'],
  authoring: ['protocol', 'codec'],
  runtime: ['protocol', 'codec'],
  player: ['protocol', 'runtime'],
  'angular-adapter': ['player'],
  'test-fixtures': ['protocol', 'codec'],
};

/** Packages shipped to a browser: no Node built-ins, no Node typings. */
const BROWSER = new Set(['protocol', 'codec', 'runtime', 'player', 'angular-adapter']);

/** Never importable from a shipped package. */
const DEV_ONLY = new Set(['test-fixtures', 'authoring']);

const NODE_BUILTINS = new Set([
  'assert', 'buffer', 'child_process', 'cluster', 'crypto', 'dns', 'events', 'fs', 'http',
  'https', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'readline', 'stream',
  'timers', 'tls', 'url', 'util', 'v8', 'vm', 'worker_threads', 'zlib',
]);

const violations = [];
const fail = (file, message) => violations.push({ file, message });

function sourceFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry) && !entry.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

const IMPORT_RE = /(?:^|[^.\w])(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]|(?:^|[^.\w])import\s*\(\s*['"]([^'"]+)['"]\s*\)|(?:^|[^.\w])require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function imports(file) {
  const text = readFileSync(file, 'utf8');
  const found = new Set();
  for (const m of text.matchAll(IMPORT_RE)) found.add(m[1] ?? m[2] ?? m[3]);
  return [...found];
}

const packagesDir = join(ROOT, 'packages');
const present = existsSync(packagesDir)
  ? readdirSync(packagesDir).filter((d) => statSync(join(packagesDir, d)).isDirectory())
  : [];

for (const pkg of present) {
  const allowed = ALLOWED[pkg];
  if (allowed === undefined) {
    fail(`packages/${pkg}`, `package has no entry in ALLOWED; add it to tools/quality/check-boundaries.mjs with an ADR`);
    continue;
  }
  const isBrowser = BROWSER.has(pkg);
  const isShipped = isBrowser;

  for (const file of sourceFiles(join(packagesDir, pkg, 'src'))) {
    const rel = relative(ROOT, file).split(sep).join('/');
    for (const spec of imports(file)) {
      if (spec.startsWith('.')) continue;

      const bare = spec.replace(/^node:/, '').split('/')[0];
      if (spec.startsWith('node:') || NODE_BUILTINS.has(bare)) {
        if (isBrowser) fail(rel, `browser package imports Node built-in "${spec}"`);
        continue;
      }

      const ws = spec.startsWith('@vession/') ? spec.slice('@vession/'.length).split('/')[0] : null;
      if (ws) {
        if (!allowed.includes(ws)) fail(rel, `"${pkg}" may not import "@vession/${ws}" (allowed: ${allowed.join(', ') || 'none'})`);
        if (isShipped && DEV_ONLY.has(ws)) fail(rel, `shipped package imports development-only "@vession/${ws}"`);
        continue;
      }

      const manifestPath = join(packagesDir, pkg, 'package.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      const declared = { ...manifest.dependencies, ...manifest.peerDependencies };
      if (!declared[bare] && !declared[spec]) {
        fail(rel, `imports "${spec}" which is not declared in packages/${pkg}/package.json`);
      }
    }
  }
}

const lockfiles = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].filter((f) => existsSync(join(ROOT, f)));
if (lockfiles.length !== 1 || lockfiles[0] !== 'package-lock.json') {
  fail('.', `expected exactly one lockfile (package-lock.json), found: ${lockfiles.join(', ') || 'none'}`);
}

for (const pkg of present) {
  const manifest = JSON.parse(readFileSync(join(packagesDir, pkg, 'package.json'), 'utf8'));
  for (const [name, range] of Object.entries(manifest.dependencies ?? {})) {
    if (typeof range === 'string' && (range.startsWith('file:') || range.startsWith('link:') || range === '*' || range === 'latest')) {
      fail(`packages/${pkg}/package.json`, `dependency "${name}" uses an unpublishable or floating range "${range}"`);
    }
  }
}

if (violations.length > 0) {
  console.error(`\nBoundary audit FAILED with ${violations.length} violation(s):\n`);
  for (const v of violations) console.error(`  ${v.file}\n    ${v.message}`);
  console.error('\nSee docs/spec/01-architecture-repo.md section 3.\n');
  process.exit(1);
}

console.log(`Boundary audit PASSED (${present.length} package(s) checked: ${present.join(', ') || 'none'}).`);
