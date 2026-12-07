// Changes to the data model after the base schema (lib/schema.ts), in order. Each runs exactly once, inside the
// same locked transaction as the start-up check, and is recorded by name in the `migrations` table.
// To add one: write lib/migrations/NNN-name.ts exporting `export const sql = \`...\``, import it here, add it below.
// Never edit or reorder one that has shipped; write a new one instead.

export type Migration = { name: string; sql: string }

export const migrations: Migration[] = []
