// ESLint for the core modules and the tooling added with it. The rest of the
// legacy interface code is not linted yet; add files here as they are cleaned.
import js from '@eslint/js';
import globals from 'globals';

// Globals the browser scripts share through window (loaded in index.html order).
const appGlobals = {
  LunivoBusinessConfig: 'readonly',
  LunivoDevices: 'readonly',
  LunivoSalesCore: 'readonly',
  LunivoReceipt: 'readonly',
  LunivoStore: 'readonly',
  LunivoProfiles: 'readonly',
  LunivoSuiteStore: 'readonly',
};

// Shared rule choices: empty catch blocks are deliberate (storage and optional
// browser APIs fail silently by design) and unused callback/catch parameters
// document the signature.
const rules = {
  ...js.configs.recommended.rules,
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
};

export default [
  {
    ignores: ['node_modules/**', 'test-results/**', 'coverage/**', '_catalog_site/**', 'android/**/build/**'],
  },
  {
    files: [
      'business-config.js',
      'sales-core.js',
      'receipt-core.js',
      'data-store.js',
      'suite-store.js',
      'app.js',
      'suite.js',
    ],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.commonjs, ...appGlobals },
    },
    rules,
  },
  {
    files: [
      'scripts/test-ui-all.cjs',
      'scripts/sync-version.cjs',
      'scripts/check-repo-files.cjs',
      'scripts/extract-upgrade-apks.cjs',
      'tests/version.test.cjs',
      'tests/suite-store.test.cjs',
      'tests/business-config.test.cjs',
      'tests/business-engine-config.test.cjs',
    ],
    ...js.configs.recommended,
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules,
  },
  {
    files: ['eslint.config.mjs'],
    ...js.configs.recommended,
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.node } },
  },
];
