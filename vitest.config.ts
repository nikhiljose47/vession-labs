import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (name: string): string =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@vession/protocol': src('protocol'),
      '@vession/codec': src('codec'),
      '@vession/authoring': src('authoring'),
      '@vession/gpu3d': src('gpu3d'),
      '@vession/player': src('player'),
      '@vession/angular-adapter': src('angular-adapter'),
      '@vession/runtime/spatial': fileURLToPath(new URL('./packages/runtime/src/spatial/index.ts', import.meta.url)),
      '@vession/runtime/meshopt': fileURLToPath(new URL('./packages/runtime/src/spatial/meshopt.ts', import.meta.url)),
      '@vession/runtime/world': fileURLToPath(new URL('./packages/runtime/src/world/index.ts', import.meta.url)),
      '@vession/runtime/regions': fileURLToPath(new URL('./packages/runtime/src/world/regions.ts', import.meta.url)),
      '@vession/runtime/deform': fileURLToPath(new URL('./packages/runtime/src/deform/index.ts', import.meta.url)),
      '@vession/runtime/cloth': fileURLToPath(new URL('./packages/runtime/src/cloth/index.ts', import.meta.url)),
      '@vession/runtime/coupling': fileURLToPath(new URL('./packages/runtime/src/coupling/index.ts', import.meta.url)),
      '@vession/runtime/particles': fileURLToPath(new URL('./packages/runtime/src/particles/index.ts', import.meta.url)),
      '@vession/runtime/physics': fileURLToPath(new URL('./packages/runtime/src/physics/index.ts', import.meta.url)),
      '@vession/runtime': src('runtime'),
      '@vession/test-fixtures': src('test-fixtures'),
    },
  },
  test: {
    // Several tools/build cases rebuild a whole seed store or compile a lesson (0.3 to 3 s alone). With three parallel workers on a 7.7 GB
    // machine they have crossed the 5 s default and failed with a timeout that passes when run alone. No assertion depends on this.
    testTimeout: 30_000,
    include: ['packages/**/test/**/*.test.ts', 'tools/**/test/**/*.test.ts', 'apps/**/test/**/*.test.mjs'],
    environment: 'node',
    setupFiles: ['packages/runtime/test/setup-simulation.ts'],
  },
});
