---
status: accepted
---

# Review state lives on the deliverable, not on the workstream

The brief's workflow lists Internal Review, Client Review, Revisions and Approved as stages of the whole project. One Workstream produces several Deliverables that are reviewed and approved separately, so we decided that each Deliverable carries its own state (Not started, In progress, Internal review, With client, Changes requested, Approved, Delivered) and that a Workstream's Stages describe only the work itself.

## Consequences

- Phase 1 sets the Deliverable state by hand. Phase 2 attaches versions, comments and approvals to the same record, so nothing is migrated.
- "Awaiting client approval" on the dashboard is a count of Deliverables in the state With client, not a count of projects in a stage.
