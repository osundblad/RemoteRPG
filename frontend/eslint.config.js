// @ts-check
const eslint = require('@eslint/js');
const { defineConfig, globalIgnores } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = defineConfig([
  // Build output, reports and the generated SVG parts are not ours to lint.
  globalIgnores(['dist/', 'coverage/', '.angular/', 'public/', 'test-results/']),
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
      // A name starting with an underscore is there only to be skipped, e.g. a parameter a stand-in must declare.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {
      // "!= null" is how the templates ask for "neither null nor undefined".
      '@angular-eslint/template/eqeqeq': ['error', { allowNullOrUndefined: true }],
      // The color picker is a form control of its own: a label around it names it.
      '@angular-eslint/template/label-has-associated-control': [
        'error',
        { controlComponents: ['app-color-picker', 'app-material-select'] },
      ],
    },
  },
]);
