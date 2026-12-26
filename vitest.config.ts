import { defineConfig } from 'vitest/config'

// Standalone test config — deliberately does NOT load the app's vite.config.ts
// (TanStack Start + Nitro plugins have nothing to offer unit tests and slow them down).
// Money-rule tests in src/domain need no database (ADR-004: table-driven, milliseconds).
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
})
