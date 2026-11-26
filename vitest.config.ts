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
      '@vession/runtime': src('runtime'),
      '@vession/test-fixtures': src('test-fixtures'),
    },
  },
  test: {
    include: ['packages/**/test/**/*.test.ts', 'tools/**/test/**/*.test.ts', 'apps/**/test/**/*.test.mjs'],
    environment: 'node',
  },
});
