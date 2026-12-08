# Putting the Digital Desk on the internet (Supabase + Vercel)

This is a guide for later. Nothing in it has been done: the Desk runs only on this Mac until you say go, and no
database, project or address described below exists yet. Each step that follows waits for your go-ahead, because some of
them use up an allowance or cost money.

The Desk will live in two rented services:

- **Supabase** will keep the **database** (every Client, Enquiry, Project, Deliverable and task) in a new Supabase
  project in Mumbai (`ap-south-1`, shown as "South Asia (Mumbai)"). Phase 1 takes only links to Working files, so there
  will be no storage bucket until Phase 2 brings uploads.
- **Vercel** will run the **app** itself in a new Vercel project, in Mumbai (`bom1`; `vercel.json` already asks for it),
  at an address with the padlock (HTTPS).

Words used below:

- **Environment variable**: one setting, a name and a value. The app reads them when it starts. `.env.example` explains
  every one, with a plain line above it.
- **Connection string**: one long line that tells the app where the database is and its password.
- **Secret**: a long random password only the app knows. You will make one by typing `openssl rand -hex 32` in Terminal
  and copying what it prints.

Never type a password or a secret into a document, a chat or the repository. Keep them in a password manager or in a
file whose name starts with `.env`: git ignores such files. Keep a private note as you go; you will copy several values
from one place to another.

---

## A. Supabase: the database

1. **Check the allowance.** On Supabase's Free plan an organisation may have two active projects; paused ones do not
   count. Open the organisation, look at how many are active and paused, and press **New project**: if it shows a limit
   warning, stop and decide whether to move to Pro first. Creating the project uses up the allowance, which is why this
   waits for your go-ahead. Never touch a project that already holds another app's data.
2. **Create the project.** **New project**, a name such as `sthyra-digital-desk`, **Generate a password** for the
   database (copy it into your note), **Region**: **South Asia (Mumbai)**, then **Create new project**. Wait a minute or
   two until it says it is ready. It is a new Supabase project of its own, not a second area inside another app's.
3. **Make a private area and a login for the app.** The Desk's tables will not go in Supabase's public area (which
   Supabase's own data service can serve). They will go in a private area named `ddesk`, and the app will sign in as its
   own login, `ddesk_app`, which can work only in that area. You will run a short set of statements once, in the
   project's **SQL Editor**, that does four things: makes the login with a password you generate, makes the area `ddesk`
   owned by it, sets that area first in the login's search order, and switches on the `citext` extension beforehand (the
   Desk needs it). The statements will be written and proved on this Mac first, against a scratch database, before they
   are run on Supabase.
4. **Copy the connection string.** At the top of the project, **Connect**, then **Connection string**, then
   **Transaction pooler** (port **6543**). Copy the line and put the `ddesk_app` login and its password into it. This is
   `DATABASE_URL`. Do not use the "Direct connection": Vercel needs the pooler.

The Desk makes its own tables the first time it starts, inside `ddesk`. You do not need to touch Supabase's table editor.

**The Free plan's limits.** A 500 MB database, no daily backups, and the project is paused after a week without use. The
nightly job touches the database every day, which may keep it awake; if Supabase pauses it anyway, that is the cue to
move the organisation to **Pro**. Pro costs $25 a month for the organisation and includes $10 of compute credit, enough for
one small project. A second project costs its own compute, about $10 a month. Decision 20 says to move to Pro when the
client portal opens; do it earlier if the Desk holds data you cannot afford to lose, because Free has no backups.

---

## B. Vercel: the app

You will deploy from this folder with the Vercel command-line tool, so no GitHub repository is needed.

1. **Create the project.** In your Vercel team (pass the team with `--scope`), make a new Vercel project for the Desk,
   with Next.js as its kind. Leave the build settings as they are.
2. **Add the environment variables** (project, **Settings**, **Environment Variables**), for Production:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the line from A4 |
   | `DESK_PUBLIC_URL` | the address you choose (by default the project's own address ending in `vercel.app`) |
   | `DESK_SETUP_CODE` | a secret of at least 12 characters: `openssl rand -hex 12` |
   | `CRON_SECRET` | a long secret: `openssl rand -hex 32` |

   Email settings can wait (part D). No storage settings are needed in Phase 1. **Never add `DESK_DEMO` or
   `DESK_INSECURE_COOKIES`** here: they fill the Desk with a made-up studio and allow sign-in over plain http.
3. **Deploy** with `vercel deploy --prod` from this folder. The app will run in Mumbai, next to the database; check under
   **Settings**, **Functions**, **Function Region**.
4. **Set the address.** If you chose your own, add it under **Settings**, **Domains**; Vercel shows one DNS record to add
   where that domain is managed. Then make sure `DESK_PUBLIC_URL` matches it and **deploy again**: settings take effect
   only on a deploy. `DESK_PUBLIC_URL` is used in the links in emails and so that forms are accepted only from your own
   site.

**The timed jobs.** `vercel.json` sets three Cron Jobs (Vercel calls a page of the Desk on a timetable; see the project,
**Settings**, **Cron Jobs**):

| Job | Page | When | What it does |
|---|---|---|---|
| Nightly tidy-up | `/api/health/nightly` | every day, 3:00 am India time | clears old sign-ins and used one-time links, trims the activity log, scrubs old links from stored emails, tries the outbox, and makes each Retainer's next Cycle when its month is five days away or has come |
| Email run | `/api/health/flush` | every five minutes | sends email waiting in the outbox (a backstop: each action that queues email also sends it right after) |
| Morning round | `/api/health/morning` | every day, 8:00 am India time | sends each person their morning email and notice of tasks due today and overdue |

Vercel's free **Hobby** plan allows only once-a-day jobs and refuses to deploy the five-minute one. On Hobby, delete the
line with `/api/health/flush` from `vercel.json` and deploy again: the nightly and morning jobs are daily and stay.
Email still goes out right after each action; you lose only the retry of what failed (the nightly job retries it too).

Each job answers 404 to anyone without the secret. You will check: opening `/api/health/nightly` in a browser shows only
`{"error":"Not found."}` (a 404 answer with nothing else in it), and the same request with the header
`Authorization: Bearer <your CRON_SECRET>` answers 200 with the jobs it ran and their counts.

---

## C. First visit

1. Open `<your address>/api/health`. It should say `{"ok":true}`.
2. Open `<your address>/setup`. Type the **setup code** (`DESK_SETUP_CODE`), your name, email and a password. You are the
   first Admin.
3. Add your team from Settings and your Clients from inside the Desk. The real Desk starts empty: no demo studio.
4. Open `/sign-in` in a private window to check that signing in works for you, and open a few pages at once to check that
   none of them hangs (a fault the sister app once had; the Desk's database settings guard against it).
5. The next morning, in Vercel, **Settings**, **Cron Jobs**: the nightly and the morning job show a run.

---

## D. Email (can be added later)

Without email the Desk still works: notices show inside it, and the emails it would send wait in the outbox (Settings,
then Outbox) until an email service is added. You will need a sending account first; none is chosen yet.

1. Sign up with an email-sending service (Amazon SES, Postmark, Brevo or Zoho ZeptoMail, for instance).
2. Verify the sending domain with it (it gives you DNS records to add where the domain is managed).
3. It gives you SMTP details. In Vercel, **Settings**, **Environment Variables**, add either `SMTP_URL`
   (`smtps://user:password@smtp.example.com:465`), or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASS`; and
   `MAIL_FROM` (`Sthyra Digital <the sending address>`).
4. **Deploy again.** In Settings, Outbox, send one held email again, and invite one test person from Team. The invite
   should arrive with a link on your address, and nothing in the Outbox should read "failed".

---

## E. Backups

- On **Free** there are none. Until you move to Pro, treat the database as one you can lose: do not enter real Clients
  you cannot re-enter.
- On **Pro**, Supabase makes a backup every day and keeps the last seven. To download one: your project, **Database**,
  **Backups**, **Scheduled backups**, **Download**. Do this once a month and keep the file somewhere safe: it holds
  Client details, so not a shared folder. To go back: the same page, **Restore**. The Desk is unavailable for a few
  minutes, and anything done after that backup is lost.
- Nothing is deleted in the Desk, only archived, so a mistake in the Desk is usually undone with "Restore" inside it.

---

## F. Every week (five minutes)

1. Open `<your address>/api/health`. It should say `{"ok":true}`.
2. Supabase, **Organization**, **Usage**: look at the database size against the plan (500 MB on Free).
3. Supabase, **Database**, **Backups** (on Pro): the newest backup is from last night.
4. Vercel, the project, **Logs**: no run of red errors. **Settings**, **Cron Jobs**: the jobs ran.
5. In the Desk: **Settings**, **Outbox** (nothing stuck) and **Settings**, **Activity** (nothing strange).

---

## G. If the site is down

1. Open `<your address>/api/health`.
   - `{"ok":false}`: the app runs but cannot reach the database. Go to step 3.
   - No answer or a Vercel error page: go to step 2.
2. Check vercel-status.com. If Vercel is fine, open the project, **Deployments**. If the newest one failed or broke the
   site, open the last one that worked, **Promote** (or **Instant Rollback**). The site is back in seconds.
3. Check status.supabase.com. If Supabase is fine, open your project: is it **paused** or **restricted** (a banner at the
   top)? On Free, a project paused for being idle is brought back with **Restore project**; if that keeps happening, move
   to Pro. Pay any open invoice under **Billing**. Did someone change the password of `ddesk_app`? Then put the new
   password into the connection string (A4), update `DATABASE_URL` in Vercel, and deploy again.
4. People cannot sign in but `/api/health` is fine: check that `DESK_PUBLIC_URL` is your real address and that
   `DESK_INSECURE_COOKIES` is not set.
5. Still down: send the person who helps you the time it started and a screenshot of Vercel, **Logs**.

---

## Appendix: if you ever leave Vercel

The app runs on any machine with Node 24: `npm ci && npm run build && npm start` (it listens on port 4210), with the same
environment variables, plus a timer that calls `/api/health/nightly` and `/api/health/morning` once a day and
`/api/health/flush` every few minutes with the header `x-desk-cron: <DESK_CRON_SECRET>` (or
`Authorization: Bearer <CRON_SECRET>`).
