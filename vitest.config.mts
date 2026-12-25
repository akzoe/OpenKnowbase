import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  // Use the same marker implementation as Next.js on the server.
  resolve: { alias: { 'server-only': 'next/dist/compiled/server-only/empty.js' } },
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'isolated',
          include: ['tests/int/**/*.int.spec.ts', 'src/packages/*/tests/**/*.test.ts'],
          exclude: ['tests/int/creator.int.spec.ts', 'tests/int/media.int.spec.ts'],
          fileParallelism: true,
          maxWorkers: 4,
        },
      },
      {
        extends: true,
        test: {
          name: 'persistent',
          // These two suites share the seeded local D1/R2 bindings.
          include: ['tests/int/creator.int.spec.ts', 'tests/int/media.int.spec.ts'],
          fileParallelism: false,
        },
      },
    ],
  },
})
