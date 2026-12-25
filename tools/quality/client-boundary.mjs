/**
 * Boundary checks for the playback-only client (shared/vession-player). Used by pack-client.mjs and its negative tests.
 * Every function throws on a violation; nothing here writes into the public folder.
 */
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

/** Workspace packages whose built output may be part of the client (the playback dependency graph). */
export const ALLOWED_PACKAGE_DIRS = ['protocol', 'codec', 'runtime', 'player'];
/** Third-party runtime files that may be retained. KaTeX is the one approved runtime dependency (ADR 0041). */
export const ALLOWED_THIRD_PARTY = ['node_modules/katex/dist/katex.mjs'];
/** Files the public folder may contain at its top level. */
export const ALLOWED_TOP_LEVEL = new Set(['README.md', 'SHA256SUMS', 'THIRD_PARTY_NOTICES.txt', 'VERSION', 'chunks',
  'client-api.d.ts', 'commands.d.ts', 'learning-api.d.ts', 'audience.d.ts', 'distribution.json', 'package.json', 'vession-player.d.ts', 'vession-player.js']);
/** Authoring, encoding, compiling and manifest-building identifiers that must not survive in any emitted chunk. */
export const FORBIDDEN_SYMBOL = /^(encode[A-Z]|ByteWriter$|compile[A-Z]|buildManifest$|authoring[A-Z]|buildPrompt|createCaretaker|Workshop[A-Z]|IntelService)/;
/** Text that must never appear in any distributed file (private paths, credentials, private subsystems, source content). */
export const FORBIDDEN_TEXT = [
  [/[A-Za-z]:[\\/]+Users[\\/]/i, 'absolute Windows user path'],
  [/vession-labs/i, 'repository folder name'],
  [/\/home\/[a-z0-9_-]+\//i, 'absolute home path'],
  [/\b(ANTHROPIC_API_KEY|SARVAM_API_KEY|OPENAI_API_KEY|api[_-]?key\s*[:=]|sk-ant-[A-Za-z0-9])/i, 'credential or key name'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/caretaker\.json|sarvam\.key|voices\.json|\blocal\/(lessons|caretaker|feedback)/i, 'private local file reference'],
  [/\bknowledge\/[a-z-]+\.json\b/i, 'knowledge data reference'],
  [/sourceMappingURL=/, 'source map reference'],
  [/"sourcesContent"/, 'embedded original source'],
];
const FORBIDDEN_FILE = /(\.map$|\.(ts|tsx|mts|cts)$(?<!\.d\.ts)|\.env|\.key$|\.pem$|\.jsonl$|\.ves$|\.vespack$|\.log$|(^|\/)(tools|src|test|local|reports|knowledge|docs|lessons|node_modules)(\/|$))/;

const norm = path => path.split(sep).join('/');

/** True when an esbuild input path is part of the allowed playback graph. */
export function isAllowedInput(input) {
  const path = norm(input);
  if (ALLOWED_THIRD_PARTY.includes(path)) return true;
  return new RegExp(`^packages/(${ALLOWED_PACKAGE_DIRS.join('|')})/dist/`).test(path);
}

/** Inspect esbuild's real input/output graph and each emitted chunk's syntax. `readOutput(file)` returns its text. */
export function inspectGraph(metafile, readOutput) {
  const seen = new Set();
  for (const [file, output] of Object.entries(metafile.outputs)) {
    if (/\.map$/.test(file)) throw new Error(`Source map emitted: ${file}`);
    for (const [input, contribution] of Object.entries(output.inputs)) {
      if (contribution.bytesInOutput === 0) continue;
      if (!isAllowedInput(input)) throw new Error(`Non-client code retained in ${file}: ${input}`);
      seen.add(norm(input));
    }
    for (const dependency of output.imports) {
      if (dependency.external) throw new Error(`Unresolved external dependency: ${dependency.path}`);
    }
    const source = ts.createSourceFile(file, readOutput(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const visit = node => {
      if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isVariableDeclaration(node)) && node.name &&
          ts.isIdentifier(node.name) && FORBIDDEN_SYMBOL.test(node.name.text)) {
        throw new Error(`Authoring/encoding symbol retained in ${file}: ${node.name.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return [...seen].sort();
}

const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
  ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);

/** Static and dynamic import/export specifiers of a JS file, read from the syntax tree (not text, which KaTeX strings would fool). */
export function moduleSpecifiers(file, text) {
  const found = [];
  const visit = node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) found.push(arg.text);
      else throw new Error(`Computed dynamic import in ${file}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
  return found;
}

/** Inspect the finished public folder: file allowlist, forbidden names, leaked text, chunk paths, checksums. */
export function inspectDistribution(dir) {
  const files = walk(dir).map(file => norm(file.slice(dir.length + 1))).sort();
  for (const entry of readdirSync(dir)) {
    if (!ALLOWED_TOP_LEVEL.has(entry)) throw new Error(`Unexpected top-level entry in the distribution: ${entry}`);
  }
  for (const file of files) {
    if (FORBIDDEN_FILE.test(file)) throw new Error(`Forbidden file in the distribution: ${file}`);
    if (file.startsWith('chunks/') && !/^chunks\/[^/]+\.js$/.test(file)) throw new Error(`Unexpected file in chunks/: ${file}`);
    const text = readFileSync(join(dir, file), 'utf8');
    // The README documents the (empty) boundary in prose; THIRD_PARTY_NOTICES names nothing private either, so all files are scanned.
    for (const [pattern, label] of FORBIDDEN_TEXT) {
      if (pattern.test(text)) throw new Error(`Leaked ${label} in ${file}`);
    }
    if (file.endsWith('.js')) {
      for (const spec of moduleSpecifiers(file, text)) {
        if (!spec.startsWith('./') && !spec.startsWith('../')) throw new Error(`Non-relative import "${spec}" in ${file}`);
        if (!existsSync(resolve(dirname(join(dir, file)), spec))) throw new Error(`Missing chunk "${spec}" imported by ${file}`);
      }
    }
  }
  const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n');
  const listed = new Set();
  for (const line of sums) {
    const [hash, name] = line.split(/\s{2}/);
    listed.add(name);
    if (name === 'SHA256SUMS') continue;
    if (!statSync(join(dir, name), { throwIfNoEntry: false })) throw new Error(`SHA256SUMS names a missing file: ${name}`);
    if (createHash('sha256').update(readFileSync(join(dir, name))).digest('hex') !== hash) throw new Error(`Checksum mismatch: ${name}`);
  }
  for (const file of files) if (file !== 'SHA256SUMS' && !listed.has(file)) throw new Error(`File missing from SHA256SUMS: ${file}`);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const version = readFileSync(join(dir, 'VERSION'), 'utf8').trim();
  const info = JSON.parse(readFileSync(join(dir, 'distribution.json'), 'utf8'));
  if (pkg.version !== version || info.clientVersion !== version) throw new Error('Version mismatch between package.json, VERSION and distribution.json');
  return files;
}
