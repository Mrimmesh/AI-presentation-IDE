import eslint from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.build/**'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'test/server.test.mjs'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/core/node-file-system.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['node:fs', 'node:fs/**', 'fs', 'fs/**'],
          message: 'Import filesystem APIs only from the core storage module.',
        }],
      }],
    },
  },
);
