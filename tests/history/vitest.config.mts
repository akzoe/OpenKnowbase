import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['tests/history/**/*.int.spec.ts'] },
})
