# Settled decisions

Agreed on 7 December 2026 by going through the brief question by question. The brief is in `docs/brief/`. Terms are defined in `GLOSSARY.md`. Decisions that were hard to reverse also have a record in `docs/adr/`. Numbers are the question numbers from that session. Where a decision changes what the brief says, the brief's section is named.

## Scope

- **1. Plan depth.** Phase 1 is planned task by task. Phases 2 and 3 are outlines. The Phase 1 data model already carries what later phases need: the shared marker, the audit log and file versions.
- **7. Left out of the first release.** Time tracking, leave management and performance reporting. Tasks keep an optional estimated-effort field. Workload is each person's open tasks and due dates, not hours.
- **8. Clean start.** There are fewer than about 30 clients, entered by hand. No import tool.

## People and access

- **2. Levels.** Admin, Manager and Member. Client becomes the fourth Level when the client portal arrives. Creative, Marketing and Development are Departments: labels that grant no access, and one person may carry several. Fewer than 15 internal users. (Changes brief section 3.)
- **14. Who sees what.** Managers see every client and project. Members see only the projects they are on and never see money. Admin alone has settings, users and company-wide figures. A freelancer brought in for one job is a Member on that one project.
- **26. Who can change what.** Admins and Managers create clients, enquiries, projects and templates. Members change their own tasks and the deliverables they work on.

## Domain model

- **5. An enquiry comes before a project.** Enquiry stages: New, Discovery, Proposal sent, then Won or Lost. Won creates the Project, which starts at Onboarding. Lost enquiries stay on the client record. (Changes brief section 6.)
- **6. One client per project.** Any number of Contacts. An outside party who needs access is a Contact on that Project. (Changes brief section 5.3. See ADR 0002.)
- **3. One workstream per category.** Stage, tasks and milestones belong to the Workstream. Project progress is a roll-up. (See ADR 0001.)
- **9. Stage and status are different things.** Stage belongs to a Workstream. Project status is Active, Paused, Completed or Cancelled. Delayed is worked out from a missed date. Blocked is a flag on a Workstream, with a reason.
- **10. Review belongs to the deliverable.** States: Not started, In progress, Internal review, With client, Changes requested, Approved, Delivered. Phase 1 sets the state by hand. Phase 2 hangs versions, comments and approvals on the same record. (See ADR 0003.)
- **11. Templates for all seven categories.** Each has a stage list, starter tasks and typical deliverables, drafted for correction. A Workstream copies its Template when created. After that a Manager can add, rename, reorder or skip stages on that Workstream. Admins and Managers edit Templates in Settings, and edits affect new Workstreams only.
- **4 and 12. Retainers.** A Retainer is a kind of Workstream, so one Project can mix Fixed-scope and Retainer work. A Cycle is one calendar month with its own tasks and Deliverables. The next Cycle's tasks appear five days before the month starts. A Manager can pause or end a Retainer.
- **25. Revision rounds.** Each Deliverable carries an agreed number of client Revision rounds, two by default. Each "Changes requested" from the Client uses one. Internal review does not count. Going past the agreed number flags the Deliverable as Out of scope.
- **26. Small defaults.**
  - Task states: To do, In progress, In review, Done. Priorities: Low, Normal, High, Urgent.
  - Subtasks go one level deep. A task can be "blocked by" other tasks, with no automatic rescheduling.
  - A Milestone is a dated checkpoint on a Workstream.
  - Client status is worked out, never typed: Prospect, Active, Past.
  - Nothing is deleted, only archived.
  - The audit log records changes to stage, status, deliverable state, assignment, dates and value.
  - Search covers clients, projects and tasks.
  - The Phase 1 calendar is read-only: task, milestone and deliverable dates. Meetings and Google Calendar sync are not in Phase 1.
  - Responsive web only, no phone app. English, rupees, India time.

## Files, visibility and messages

- **13. Working files are links.** They stay in Figma, Drive or Adobe. The platform stores only Review files and Finals. Phase 1 takes links only; uploads arrive with review in Phase 2. (Changes brief section 5.6.)
- **23. Internal by default.** Everything is internal until deliberately Shared. Each Deliverable has a Team thread and a Client thread. Clients comment only on Deliverables under review and on Updates. No open chat. (Answers the brief's open item 3. See ADR 0005.)
- **22. Email from Phase 1.** Invite, password reset, task assigned, and a morning digest of due and overdue tasks, alongside in-app notices. No WhatsApp.

## Money

- **15. One money figure in Phase 1.** An Enquiry carries an Expected value. When it is Won, that becomes the Project's Agreed value, visible to Admins and Managers.
- **24. Invoices and proposals are recorded, not generated.** Phase 3 records number, amount, raise date, due date, paid date and a PDF or link. The accounting tool stays the source of tax invoices. (Answers the brief's open item 5.)

## Platform

- **16. Stand alone.** Its own app, login and client list, started from a copy of Studios Desk's generic foundation. Login is email and password with invite links. (Answers the brief's open item 1. See ADR 0004.)
- **17. Its own Supabase project, in Mumbai.** Not a second schema inside the Studios Desk project. The paused project named "Sthyra Digital" stays untouched. Confirm the free allowance before creating anything.
- **18. Where the code lives.** `~/Desktop/Sthyra Studios/sthyra-digital-desk`, as its own git repository.
- **19. Look, and mock-ups first.** Studios Desk's visual system with its own default theme and wordmark. Eight Phase 1 screens are drawn as mock-ups and approved before they are built: dashboard, clients, client page, enquiries, projects, project page with workstreams, tasks, team.
- **20. Cost.** Start on free plans. Move Supabase to Pro when the client portal opens. Free has no daily backups, pauses after a week idle and caps files at 50 MB.
- **21. Command Center.** Not connected. Digital Desk is the one place for Digital's clients, projects and money.

## Settled at the start of the build

Accepted on 7 December 2026, when Aasish started the build on the plan's recommended answers.

- **27. "A month" marker on the money figure.** The one figure on an Enquiry and on a Project carries a tick that says it is for a month. On a Project that mixes Fixed-scope and Retainer work, the Manager chooses which way the figure reads. Totals are shown as two sums, one-time and a month, and are never added together. (Adds to decision 15.)
- **28. Company-wide figures.** Any sum across Clients or Projects. Only an Admin sees them. A Manager sees each Enquiry's and each Project's own value. (Adds to decision 14.)
- **29. What a Member may do.** Create a task for themselves on a Project they are on, change and comment on their own tasks, add Working-file links, and move a Deliverable they work on as far as Internal review. Only an Admin or Manager assigns tasks to others, sends a Deliverable to the Client, or marks it Approved or Delivered. A Member sees their Project's Contacts but not the Client page, its notes or its Enquiries. (Adds to decision 26.)
- **30. No "New project" button.** A Project is created only by winning an Enquiry. Work already running is entered as an Enquiry and marked Won.
- **31. Working days.** Monday to Friday, with no holiday list. Template tasks are due a number of working days into their Stage.
- **32. Supabase plan.** Start on Free and check the limit of two active projects before creating anything. If it refuses, move the organisation to Pro then. (Adds to decision 20.)

## Inputs still owed by Aasish

These are not decisions. The build needs them at the point named.

- Corrections to the seven drafted Templates. On 7 December 2026 he said to build without stopping, so the draft is seeded as it stood that day. Corrections are made afterwards, in Settings or in `docs/templates.md`.
- Corrections to the eight mock-ups. On the same instruction the screens are built from the mock-ups as drawn that day. Corrections are applied afterwards.
- A mail account for sending, at deploy time.
- Go-ahead to create the Supabase project and the Vercel project, at deploy time.
