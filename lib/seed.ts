// The demo desk (DESK_DEMO=1): made once, on a new database, inside lib/schema.ts's locked transaction.
// A stub until T6 writes the demo world; it adds nothing.
import type postgres from 'postgres'

export async function seed(sql: postgres.TransactionSql): Promise<void> {
  void sql
}
