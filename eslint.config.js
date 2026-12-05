import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// The engine must never depend on a game (docs/SPEC.md §2).
const noDemoImports = {
  group: ['**/demo', '**/demo/**'],
  message: 'src/engine must not import from src/demo (docs/SPEC.md §2).',
};

// geo (vendor/geo) is a development-time reference and test oracle, never part of the
// build. Port the code you need into src/ instead (docs/SPEC.md §3).
const geoMessage =
  'geo is a reference only: port the code into src/ with a provenance header (docs/SPEC.md §3). geo may be imported only in tests/ and tools/.';
const noGeo = { name: '@geo/paths', message: geoMessage };
const noGeoPaths = {
  group: ['@geo/paths/*', '**/vendor/geo', '**/vendor/geo/**'],
  message: geoMessage,
};

const restrict = (paths, patterns) => ['error', { paths, patterns }];

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'coverage/',
      'test-results/',
      'playwright-report/',
      'node_modules/',
      'vendor/',
      '.remember/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: { 'no-restricted-imports': restrict([noGeo], [noGeoPaths]) },
  },
  {
    files: ['src/engine/**/*.ts'],
    rules: { 'no-restricted-imports': restrict([noGeo], [noGeoPaths, noDemoImports]) },
  },
  prettier,
);
