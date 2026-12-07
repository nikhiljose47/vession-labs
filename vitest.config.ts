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
      '@vession/runtime/spatial': fileURLToPath(new URL('./packages/runtime/src/spatial/index.ts', import.meta.url)),
      '@vession/runtime/meshopt': fileURLToPath(new URL('./packages/runtime/src/spatial/meshopt.ts', import.meta.url)),
      '@vession/runtime/world': fileURLToPath(new URL('./packages/runtime/src/world/index.ts', import.meta.url)),
      '@vession/runtime': src('runtime'),
      '@vession/test-fixtures': src('test-fixtures'),
    },
  },
  test: {
    include: ['packages/**/test/**/*.test.ts', 'tools/**/test/**/*.test.ts', 'apps/**/test/**/*.test.mjs'],
    environment: 'node',
    setupFiles: ['packages/runtime/test/setup-simulation.ts'],
  },
});
