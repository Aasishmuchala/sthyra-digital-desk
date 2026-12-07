---
status: accepted
---

# Digital Desk is its own app and database, started from a copy of Studios Desk's foundation

The brief (sections 8 and 12) suggests the two desks could share login, permissions, client records, notifications and file access. Studios Desk has no column that separates one business from another (users, settings and the activity log are global), it is live, and more than half of its code is specific to visualisation work. We decided that Digital Desk is a separate app with its own login, client list, Supabase project and Vercel project, and that it starts from a copy of Studios Desk's generic code: login and sessions, security, the database layer and migration runner, uploads, notices and the email outbox, the audit log, people settings and themes.

## Considered options

- **One app, two businesses.** Rejected because it needs a business column on every table and in every query of a live tool.
- **A second schema inside Studios Desk's Supabase project.** It works (Studios Desk's staging does this) and costs nothing extra. Rejected because a Digital Desk migration or connection spike could reach the Studios database, and both desks would share one storage quota.
- **A shared library package.** Rejected for now because two apps do not justify the packaging work.

## Consequences

- A fix to copied code is made in both desks by hand.
- A client who buys from both businesses exists in both desks, and a person who uses both has two logins.
- The Command Center is not connected. If it goes live, it reads from Digital Desk and holds no second copy.
