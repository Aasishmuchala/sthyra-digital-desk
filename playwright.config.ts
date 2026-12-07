// Browser tests: `npm run test:e2e`. They run against an existing build: `.next`, or the folder named by DESK_DIST
// (`DESK_DIST=.next-test npx next build`, then `DESK_DIST=.next-test npx playwright test`). They build nothing,
// on port 4217, with a fresh demo desk in .data-test/demo and the Postgres database ddesk_test, and on port 4218
// with an empty installation in .data-test/empty and ddesk_testempty (for /setup); the folders are git-ignored, and
// folders and databases are wiped at every start (the local Postgres of scripts/local-pg.mjs, started if need be).
// DESK_TEST_SLOW=<n> multiplies every time limit: for a run against a faraway hosted database (DESK_TEST_URL).
// DESK_HOSTED_URL=<address> runs the same suite against a hosted desk that is already running (with DESK_TEST_URL, its
// database, and DESK_TEST_DATA_DIR holding its accounts.json): no server is started here, and what cannot be checked
// from outside (local files, other processes, server-action ids of a build not here) is skipped, each saying why.
// Spec files run in name order, one at a time, because some change shared demo data (each says so at its top).
import { defineConfig, devices } from '@playwright/test'
import { BASE, CRON_SECRET, HOSTED, VERCEL_CRON_SECRET } from './tests/e2e/env'

const slow = Math.max(1, Number(process.env.DESK_TEST_SLOW) || 1)

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /.*\.spec\.ts$/,
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000 * slow,
  expect: { timeout: 10_000 * slow },
  reporter: process.env.CI ? 'line' : [['list']],
  use: {
    baseURL: BASE,
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  // The demo desk (none when hosted: that desk is already running). The empty installation on port 4218 is started
  // and restarted by 07-setup itself, because it runs once without DESK_SETUP_CODE and once with it.
  webServer: HOSTED ? undefined : {
    command: 'node tests/e2e/server.mjs',
    url: `${BASE}/sign-in`,
    reuseExistingServer: false,
    timeout: 60_000 * slow,
    stdout: 'ignore',
    stderr: 'pipe',
    env: { DESK_CRON_SECRET: CRON_SECRET, CRON_SECRET: VERCEL_CRON_SECRET },
  },
})
