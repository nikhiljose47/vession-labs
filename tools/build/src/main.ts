import { parseArgs } from 'node:util';
import { benchCommand } from './bench.js';
import { compressCommand, unpackCommand, verifyManifestCommand } from './delivery.js';
import { ContentError, UsageError } from './files.js';
import { factoryCommand } from './factory/commands.js';
import { audioCommand } from './narration/commands.js';
import { compileCommand, inspectCommand, statsCommand, validateCommand } from './lesson-commands.js';
import { emit, ExitCode, type CommandOptions, type Io } from './output.js';

export { ExitCode, type Io } from './output.js';

export const USAGE = `Usage: vession <command> <file> [options]

Lesson commands
  validate <source.json | lesson.ves>       check a lesson source or a compiled lesson
  compile  <source.json>                    compile to canonical bytes (default: next to the source)
           [--out f.ves] [--optimize] [--manifest m.json [--base-url /vessions] [--optional caps]]
  inspect  <lesson.ves>                     decode and print a compiled lesson
  stats    <source.json | lesson.ves>       sizes by section, gzip/Brotli sizes, JSON vs binary [--optimize]

Delivery commands
  compress <lesson.ves> [--codec br|gzip|none] [--out f.vespack]   offline envelope
  unpack   <file.vespack> [--out f.ves]                            verify and extract
  verify-manifest <manifest.json> --lesson <lesson.ves>            check a manifest against its lesson

Audio (run: vession audio --help)
  audio plan|preview|generate|import|export   authoring-time narration audio

Content factory (run: vession factory --help)
  factory plan|status|estimate|run|regenerate|export|catalogue   bulk curriculum generation

Measurement
  bench    <source.json>... [--reps 5] [--out dir]   compression and timing report (default dir: reports/)

Options
  --json        machine-readable output
  -o, --out     output path
  -h, --help    show this help

Exit status: 0 success, 1 invalid lesson or content, 2 usage or file error.
`;

const SINGLE_FILE = new Set(['validate', 'compile', 'inspect', 'stats', 'compress', 'unpack', 'verify-manifest']);

function parse(argv: readonly string[]) {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      json: { type: 'boolean', default: false },
      out: { type: 'string', short: 'o' },
      manifest: { type: 'string' },
      lesson: { type: 'string' },
      codec: { type: 'string' },
      'base-url': { type: 'string' },
      optional: { type: 'string' },
      optimize: { type: 'boolean', default: false },
      reps: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const opts: CommandOptions = {
    json: values.json === true, optimize: values.optimize === true,
    ...(values.out !== undefined ? { out: values.out } : {}),
    ...(values.manifest !== undefined ? { manifest: values.manifest } : {}),
    ...(values.lesson !== undefined ? { lesson: values.lesson } : {}),
    ...(values.codec !== undefined ? { codec: values.codec } : {}),
    ...(values['base-url'] !== undefined ? { baseUrl: values['base-url'] } : {}),
    ...(values.optional !== undefined ? { optional: values.optional } : {}),
    ...(values.reps !== undefined ? { reps: values.reps } : {}),
  };
  return { command: positionals[0], files: positionals.slice(1), help: values.help === true, opts };
}

/** Run the CLI. Never throws for expected failures; resolves to the exit status. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  if (argv[0] === 'audio') return audioCommand(argv.slice(1), io);
  if (argv[0] === 'factory') return factoryCommand(argv.slice(1), io);
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (e) {
    io.err(`vession: ${(e as Error).message}\n\n${USAGE}`);
    return ExitCode.USAGE;
  }
  const { command, files, help, opts } = parsed;

  if (help) { io.out(USAGE); return ExitCode.OK; }
  if (command === undefined) { io.err(USAGE); return ExitCode.USAGE; }
  if (command !== 'bench' && !SINGLE_FILE.has(command)) {
    io.err(`vession: unknown command "${command}"\n\n${USAGE}`);
    return ExitCode.USAGE;
  }
  if (SINGLE_FILE.has(command) && files.length !== 1) {
    io.err(`vession: ${command} needs ${files.length === 0 ? 'a file' : `exactly one file (unexpected argument "${files[1]}")`}\n\n${USAGE}`);
    return ExitCode.USAGE;
  }
  const file = files[0]!;

  try {
    switch (command) {
      case 'validate': return validateCommand(file, opts, io);
      case 'compile': return compileCommand(file, opts, io);
      case 'inspect': return inspectCommand(file, opts, io);
      case 'stats': return statsCommand(file, opts, io);
      case 'compress': return compressCommand(file, opts, io);
      case 'unpack': return await unpackCommand(file, opts, io);
      case 'verify-manifest': return verifyManifestCommand(file, opts, io);
      default: return benchCommand(files, opts, io);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`vession: ${e.message}\n`);
      return ExitCode.USAGE;
    }
    if (e instanceof ContentError) {
      emit(io, opts.json, { file, error: { code: e.code, message: e.message } }, [`error ${e.code} (root): ${e.message}`]);
      return ExitCode.INVALID;
    }
    throw e; // a bug: let it surface with a stack trace
  }
}
