// Unit tests for the code in lib/. `npm run test:unit`. Those that need a database get a scratch Postgres one (tests/unit/helpers/tempdb.ts). The browser tests are Playwright's (playwright.config.ts).
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // Each file in its own process: the database connection lives on globalThis and DATABASE_URL and DESK_DATA_DIR are read at import.
    pool: 'forks',
    isolate: true,
  },
})
