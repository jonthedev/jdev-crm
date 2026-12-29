//  @ts-check

import { tanstackConfig } from '@tanstack/eslint-config'

export default [
  ...tanstackConfig,
  {
    rules: {
      'import/no-cycle': 'off',
      'import/order': 'off',
      'sort-imports': 'off',
      '@typescript-eslint/array-type': 'off',
      '@typescript-eslint/require-await': 'off',
      'pnpm/json-enforce-catalog': 'off',
    },
  },
  {
    // ADR-010: src/domain is the v1.5 Go-extraction boundary — pure and
    // serializable. Domain source imports only relative siblings; tests keep
    // their vitest imports.
    files: ['src/domain/**/*.ts'],
    ignores: ['src/domain/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'drizzle-orm',
                'drizzle-orm/*',
                '**/db',
                '**/db/**',
                '**/functions',
                '**/functions/**',
                '../**',
              ],
              message:
                'ADR-010: src/domain is pure and serializable — nothing from the database or the app crosses the boundary.',
            },
            {
              group: [
                'node:fs',
                'node:os',
                'node:process',
                'fs',
                'os',
                'process',
              ],
              message:
                'ADR-010: no environment or IO references in the domain.',
            },
            {
              group: ['@tanstack/*', '~/*', '@/*'],
              message:
                'ADR-010: src/domain imports only its own modules — no framework or path-alias imports.',
            },
          ],
        },
      ],
    },
  },
  {
    ignores: [
      'eslint.config.js',
      'prettier.config.js',
      '.output/',
      '.tanstack/',
    ],
  },
]
