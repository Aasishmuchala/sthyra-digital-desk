# Sthyra Digital Desk

The operating platform for Sthyra Digital, a branding, digital and marketing agency. It follows a Client from first
Enquiry to delivered work: Clients and Contacts, Enquiries, Projects with one Workstream for each Category, Deliverables
and Revision rounds, tasks, Retainers with monthly Cycles, Templates, a Team page, a calendar and search, with notices
and email.

Phase 1 is built (this repository). Phase 2 (a client portal and review of files) and Phase 3 (Invoices, proposals,
reports) are outlines and are not built. The words used in the screens and the code are in
`GLOSSARY.md`; the settled decisions are in `docs/decisions.md` and `docs/adr/`. The owner's plain-English guide is
`docs/owner-guide.md`. Putting the desk on the internet is described in `DEPLOY.md`: nothing in it has been done yet.

## Start it on this Mac

Needs Node 24 and Postgres 17 (`brew install postgresql@17`, once). Install the packages once with `npm install`.

```
npm run desk
```

Then open http://localhost:4210.

`npm run desk` first starts a private Postgres for this project only (port 54340, data in `.pg/`), then builds the app
and starts it with the demo desk switched on. That Postgres keeps running after the desk is closed.

## Commands

```
npm run db:up        # private Postgres on 54340 (data in .pg/); makes the databases ddesk and ddesk_test
npm run db:down      # stop it
npm run dev          # demo desk on http://localhost:4210 (DESK_DEMO=1, plain-http cookies), live reload
npm run desk         # the same from a production build
npm run typecheck    # tsc --noEmit
npm run lint         # eslint
npm run test:unit    # Vitest; database tests use scratch databases named ddesk_u<name>
npm run test:e2e     # Playwright against an existing build
node scripts/local-pg.mjs reset ddesk   # empty the local desk (a fresh demo desk is seeded at the next start)
```

Browser tests run against a build, so make one first. They use their own folder for it:

```
DESK_DIST=.next-test npx next build && DESK_DIST=.next-test npx playwright test
```

The specs run one at a time, in name order, and some change the shared demo data (each says so at its top). A single
spec: `DESK_DIST=.next-test npx playwright test tests/e2e/29-workstreams.spec.ts`. The folders and databases of the tests
are emptied at every start.

## Ports and databases

| Use | Port | Database | Data folder |
|---|---|---|---|
| the desk (`npm run dev`, `npm run desk`) | 4210 | `ddesk` | `.data/` |
| browser tests, demo desk | 4217 | `ddesk_test` | `.data-test/demo/` |
| browser tests, empty desk (`/setup`) | 4218 | `ddesk_testempty` | `.data-test/empty/` |
| private Postgres | 54340 | `ddesk`, `ddesk_test`, `ddesk_testempty`, `ddesk_u<name>` | `.pg/` |

Database names all start with `ddesk`, and the session cookie is `ddesk_session` (`__Host-ddesk_session` over https).
The setting names stay `DESK_*`; `.env.example` lists every one with a plain line above it.

## Where things live

- The first start fills an empty desk with a made-up demo studio. The sign-in details of every demo person are written
  to `.data/accounts.json` (the browser tests': `.data-test/demo/accounts.json`). Keep that file private; it is never
  committed.
- `app/` holds the screens, `components/` the parts they share, `lib/` the reads and operations and the database,
  `tests/unit/` and `tests/e2e/` the tests, `docs/templates.md` the seven Templates the desk starts with.
- The desk has twenty-two designs. `lib/themes.ts` lists them and says which one a person sees. The styles of each are
  in `app/globals.css`, a byte copy of `design/project/desk.css`; what the app adds is in `app/additions.css`, in
  theme variables only, so it holds in every design. An Admin picks the studio's design at the top of Settings; each
  person picks their own under the menu with their name ("Design").
- The timed jobs are `app/api/health/nightly`, `flush` and `morning`; `vercel.json` sets when Vercel will call them.
  `/api/health` answers `{"ok":true}` when the database answers. By hand, send a `GET` with the header
  `x-desk-cron: <DESK_CRON_SECRET>` (a `POST` without the desk's own Origin is refused by the proxy); without a secret
  set, those routes answer 404.

## The layer rule

- `lib/<domain>.ts` holds the reads and the operations. A read is `fn(viewer, ...)` and returns only what that person
  may see. An operation is `fn(actor, input)`: it asks `can()` from `lib/access.ts` first, checks its input with zod,
  writes inside `tx()`, records the change, and answers a `Result` instead of throwing when it refuses.
- `app/**/actions.ts` files are thin: find the signed-in person (`actionUser()`), call the operation, `revalidatePath`.
- Pages start with `requireUser()` (or `requireProject()`), then call reads. No SQL in `app/` or `components/` except
  the foundation screens copied from the sister app.
- Refusals use two fixed sentences: "You cannot do that." and "That was not found." (the same for missing and hidden).
- Dates are text `YYYY-MM-DD`, times are ISO text, money is whole rupees, "today" is `today()` in India time.
- Nothing is deleted: business rows carry `archived_at` (a checklist line, a blocked-by link and a Project's member row
  are the exceptions: taking one off removes it).

## The fences

`tests/unit/fences.test.ts` reads the source and fails when:

1. **The money fence.** A money column (`expected_value`, `expected_monthly`, `agreed_value`, `agreed_monthly`) is named
   outside `lib/money.ts` (and `lib/schema.ts`, `lib/seed.ts`). Every read there answers nothing to a person who may not
   see money, so a page that never calls in cannot show money by accident.
2. **The delete fence.** A `DELETE FROM` names a table outside the short list of tables whose rows may go (sessions,
   one-time links, counters, the activity log's housekeeping, sent emails and read notices after 180 days, the morning
   round's marks after 7 days, and a few link tables such as a Project's members; never a Client, Project, Deliverable
   or task).
3. A page under `app/` starts without `requireUser(` or `requireProject(`.
4. A `'use server'` file has more exported actions than `actionUser(` calls.

## The Levels

Admin, Manager and Member (`lib/access.ts` holds the rule table, cell for cell). An Admin has everything, including
Settings. A Manager sees every Client and Project and works with money, but has no Settings except Templates. A Member
sees only the Projects they are on and never sees money. Tests for it: `tests/unit/access.test.ts` and the browser specs.

## Start over

Stop the desk, run `node scripts/local-pg.mjs reset ddesk`, delete the `.data/` folder, and start it again. A fresh demo
desk is made, with new passwords.
