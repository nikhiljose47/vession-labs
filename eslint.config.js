// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', 'node_modules/**', 'docs/**', 'lessons/**', 'local/**', 'reports/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['packages/**/*.ts', 'tools/**/*.ts'],
    rules: {
      eqeqeq: ['error', 'always'],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
  },
  {
    // Lesson data is untrusted; the runtime must never execute it.
    files: ['packages/protocol/**/*.ts', 'packages/codec/**/*.ts', 'packages/runtime/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', 'Function', 'eval', 'process', 'require', '__dirname'],
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Function']", message: 'Dynamic code generation is forbidden in lesson-data packages.' },
      ],
    },
  },
  {
    // The Studio page runs in the author's browser. It shows authored text with textContent only
    // and never evaluates it, so the same dynamic-code rules apply.
    files: ['apps/studio/studio.js', 'apps/console/intelligence.js', 'apps/console/intelligence-hub.js', 'apps/console/intelligence-improve.js', 'apps/console/console.js', 'apps/console/dev/console.js', 'tools/caretaker/harness/harness.js'],
    languageOptions: {
      globals: {
        FileReader: 'readonly', Uint8Array: 'readonly', document: 'readonly', window: 'readonly', fetch: 'readonly', atob: 'readonly', btoa: 'readonly', navigator: 'readonly', alert: 'readonly', confirm: 'readonly',
        Blob: 'readonly', URL: 'readonly', Element: 'readonly', Event: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly',
        innerWidth: 'readonly', innerHeight: 'readonly', getComputedStyle: 'readonly', requestAnimationFrame: 'readonly',
        Promise: 'readonly', Number: 'readonly', Math: 'readonly',
      },
    },
    rules: { eqeqeq: ['error', 'always'], 'no-eval': 'error', 'no-implied-eval': 'error', 'no-console': 'error' },
  },
  {
    // Node-only tooling and tests: these never ship to a browser.
    files: ['**/test/**/*.ts', 'tools/**/*.mjs', 'apps/studio/server.mjs', 'apps/console/**/*.mjs', '*.config.ts', 'eslint.config.js'],
    languageOptions: {
      globals: {
        setTimeout: 'readonly', clearTimeout: 'readonly',
        console: 'readonly', process: 'readonly', Buffer: 'readonly',
        URL: 'readonly', URLSearchParams: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly',
        __dirname: 'readonly', __filename: 'readonly',
      },
    },
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
);
