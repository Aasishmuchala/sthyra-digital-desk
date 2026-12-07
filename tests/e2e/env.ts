// Where the test server runs and keeps its data. Shared by playwright.config.ts, the global setup and the fixtures.
import { join, resolve } from 'node:path'

export const ROOT = resolve(__dirname, '..', '..')
export const PORT = Number(process.env.DESK_TEST_PORT ?? 4217)
/**
 * DESK_HOSTED_URL runs the suite against a hosted copy of the desk that is already running (a staging site, seeded
 * with the demo desk) instead of starting the local test server. Empty when not hosted.
 */
export const HOSTED = (process.env.DESK_HOSTED_URL ?? '').replace(/\/+$/, '')
export const BASE = HOSTED || `http://localhost:${PORT}`
if (HOSTED && !process.env.DESK_TEST_URL) {
  throw new Error('DESK_HOSTED_URL needs DESK_TEST_URL, the connection string of the hosted desk\'s own database.')
}
/** The app folder whose `.next` build is served (its server-action ids are read from there too). */
export const APP_DIR = process.env.DESK_APP_DIR ? resolve(process.env.DESK_APP_DIR) : ROOT
/** The build folder inside APP_DIR (DESK_DIST, as next.config.ts reads it): `.next` unless set, e.g. `.next-test`. */
export const DIST = process.env.DESK_DIST || '.next'
/** Holds accounts.json (the demo people and their passwords); when hosted, that file is all it holds. */
export const DATA_DIR = process.env.DESK_TEST_DATA_DIR ? resolve(process.env.DESK_TEST_DATA_DIR) : join(ROOT, '.data-test', 'demo')

/** The private Postgres of scripts/local-pg.mjs, and the throwaway databases the test servers use (emptied at every start). */
export const PG = process.env.DESK_TEST_PG ?? 'postgres://127.0.0.1:54340'
export const DB_NAME = process.env.DESK_TEST_DB ?? 'ddesk_test'
/**
 * DESK_TEST_URL runs the demo-desk tests against a hosted database instead (a whole connection string for a
 * THROWAWAY login whose name starts with ddesk_check, already empty: tests/e2e/server.mjs does not empty it). With
 * DESK_HOSTED_URL it is required: the hosted desk's own database, which the tests read and, where they say so, change.
 */
export const DB_URL = process.env.DESK_TEST_URL || `${PG}/${DB_NAME}`

/** The second server: a new installation with no people, for /setup. */
export const EMPTY_PORT = Number(process.env.DESK_TEST_EMPTY_PORT ?? 4218)
export const EMPTY_BASE = `http://localhost:${EMPTY_PORT}`
export const EMPTY_DATA_DIR = process.env.DESK_TEST_EMPTY_DATA_DIR ? resolve(process.env.DESK_TEST_EMPTY_DATA_DIR) : join(ROOT, '.data-test', 'empty')
// (scripts/local-pg.mjs takes ddesk_<letters and digits> only: no second underscore.)
export const EMPTY_DB_NAME = process.env.DESK_TEST_EMPTY_DB ?? 'ddesk_testempty'
export const EMPTY_DB_URL = `${PG}/${EMPTY_DB_NAME}`
/** The timed routes' secret on both test servers (DESK_CRON_SECRET, the x-desk-cron header); DESK_TEST_CRON_SECRET for a hosted desk. */
export const CRON_SECRET = process.env.DESK_TEST_CRON_SECRET || 'desk-test-cron-secret-0f3a9c'
/** Vercel Cron's secret on both test servers (CRON_SECRET, sent as `Authorization: Bearer <it>`); DESK_TEST_VERCEL_CRON_SECRET for a hosted desk. */
export const VERCEL_CRON_SECRET = process.env.DESK_TEST_VERCEL_CRON_SECRET || 'desk-test-vercel-cron-7d21b4e8'
