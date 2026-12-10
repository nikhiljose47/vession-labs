import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PROTOCOL_SUPPORT } from '@vession/protocol';
import { runReleasePlan } from '../src/release-plan.js';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');

describe('runReleasePlan', () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  function setupWorkspace(packages: readonly string[]): string {
    const root = mkdtempSync(join(tmpdir(), 'vession-release-plan-'));
    dirs.push(root);
    mkdirSync(join(root, 'dist', 'release'), { recursive: true });
    mkdirSync(join(root, 'lessons', 'examples'), { recursive: true });
    mkdirSync(join(root, 'lessons', 'reference'), { recursive: true });

    const tgzBytes = Buffer.from('vession-pack');
    const tgzSha = createHash('sha256').update(tgzBytes).digest('hex');
    writeFileSync(join(root, 'dist', 'release', 'vession-protocol.tgz'), tgzBytes);

    for (const pkg of packages) {
      mkdirSync(join(root, 'packages', pkg), { recursive: true });
      writeFileSync(join(root, 'packages', pkg, 'package.json'), JSON.stringify({ version: '1.0.0' }));
    }

    writeFileSync(join(root, 'dist', 'release', 'release-manifest.json'), JSON.stringify({
      artifacts: [{ file: 'vession-protocol.tgz', sha256: tgzSha }],
      packages: packages.map((pkg) => ({ name: `@vession/${pkg}`, version: '1.0.0' })),
      wire: {
        major: PROTOCOL_SUPPORT.major,
        maxMinor: PROTOCOL_SUPPORT.maxMinor,
        capabilities: [...PROTOCOL_SUPPORT.capabilities],
      },
    }));

    const sampleLesson = readFileSync(resolve(REPO_ROOT, 'lessons/examples/smoke-circle-starter.json'), 'utf8');
    writeFileSync(join(root, 'lessons', 'examples', 'example-a.json'), sampleLesson);
    writeFileSync(join(root, 'lessons', 'reference', 'reference-a.json'), sampleLesson);
    return root;
  }

  it('checks all 6 shipped packages including gpu3d and compiles lessons/examples + lessons/reference', async () => {
    const completeRoot = setupWorkspace(['protocol', 'codec', 'runtime', 'gpu3d', 'player', 'angular-adapter']);
    const okResult = await runReleasePlan(completeRoot, {});
    expect(okResult.report.checks.find((c) => c.name === 'Package versions')).toMatchObject({ status: 'PASS' });
    expect(okResult.report.checks.find((c) => c.name === 'Lesson sources')).toMatchObject({
      status: 'PASS',
      detail: '2 lesson sources compile',
    });

    const missingGpuRoot = setupWorkspace(['protocol', 'codec', 'runtime', 'player', 'angular-adapter']);
    const failResult = await runReleasePlan(missingGpuRoot, {});
    expect(failResult.report.checks.find((c) => c.name === 'Package versions')).toMatchObject({
      status: 'FAIL',
      detail: expect.stringContaining('gpu3d'),
    });
  });
});
