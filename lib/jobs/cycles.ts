// The nightly job that makes each Retainer's next Cycle (docs/decisions.md 4 and 12): next month's tasks appear five
// days before the month starts. For every unarchived, running Retainer on an unarchived Active Project that has Cycles:
//   (1) no Cycle for the month of `on` → make it (catches up after a missed night);
//   (2) the first day of next month is CYCLE_LEAD_DAYS (5) days away or fewer → make next month's: from
//       nextCycleMadeOn(on), the day the Project page shows.
// A month at or before the latest Cycle is never made (a Retainer that starts later is left alone). Each Workstream
// runs in its own tx(), so one that fails is rolled back whole and the rest still run. Running twice makes nothing new:
// the Cycle row is the claim (lib/retainers.ts writeCycle).
import { all, get, tx } from '@/lib/db'
import { daysBetween, today } from '@/lib/format'
import { CYCLE_LEAD_DAYS, nextMonth, writeCycle, type MadeCycle } from '@/lib/retainers'
import { monthOf } from '@/lib/workstreams'

export async function makeDueCycles(on: string = today()): Promise<{ made: number }> {
  const due = await all<{ id: string }>(
    `SELECT w.id FROM workstreams w JOIN projects p ON p.id = w.project_id
      WHERE w.kind = 'retainer' AND w.retainer_status = 'running' AND w.archived_at IS NULL
        AND p.status = 'active' AND p.archived_at IS NULL
        AND EXISTS (SELECT 1 FROM cycles c WHERE c.workstream_id = w.id)
      ORDER BY w.created_at, w.id`,
  )
  const current = monthOf(on)
  const next = nextMonth(current)
  const soon = daysBetween(on, `${next}-01`) <= CYCLE_LEAD_DAYS
  let made = 0
  for (const w of due) {
    try {
      const cycles = await tx(async () => {
        // Waits for a pause or an end in flight, then looks again.
        const still = await get<{ id: string }>("SELECT id FROM workstreams WHERE id = ? AND retainer_status = 'running' FOR UPDATE", w.id)
        if (!still) return []
        const out: MadeCycle[] = []
        let latest = (await get<{ month: string | null }>('SELECT max(month) AS month FROM cycles WHERE workstream_id = ?', w.id))?.month ?? null
        if (!latest) return out
        for (const month of soon ? [current, next] : [current]) {
          if (month <= latest) continue
          const c = await writeCycle(w.id, month, 'job')
          if (c) out.push(c)
          latest = month
        }
        return out
      })
      made += cycles.length
      for (const c of cycles) await c.tell()
    } catch (e) {
      console.error(`makeDueCycles: workstream ${w.id} failed`, e)
    }
  }
  return { made }
}
