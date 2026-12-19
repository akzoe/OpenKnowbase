import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

const eslintConfig = [
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          vars: 'all',
          args: 'after-used',
          ignoreRestSiblings: false,
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^(_|ignore)',
        },
      ],
    },
  },
  {
    files: ['tests/**/*.ts', 'src/packages/*/tests/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: 'ExpressionStatement > CallExpression[callee.object.name="fc"][callee.property.name="assert"]',
        message: 'Await or return fc.assert. Even synchronous properties return a promise.',
      }],
    },
  },
  {
    ignores: [
      'tmp/',
      '.next/',
      '.open-next/',
      '.wrangler/',
      'cloudflare-env.d.ts',
      'playwright-report/',
      'test-results/',
      'src/payload-types.ts',
      'src/payload-generated-schema.ts',
      'src/app/(payload)/admin/importMap.js',
    ],
  },
]

export default eslintConfig
