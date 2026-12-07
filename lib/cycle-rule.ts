// A Retainer's current Cycle: the one rule, in the forms the reads need. On day `on` it is the Retainer's Cycle for the
// month of `on`; when it has none for that month, its latest Cycle (highest month); none when it has no Cycle. The
// nightly job makes next month's Cycle CYCLE_LEAD_DAYS before the month starts (lib/jobs/cycles.ts), so "the latest" is
// not "the current" in the last days of a month: this month's work is still the current Cycle until the month turns.
// Imports nothing from lib/: lib/projects.ts, lib/workstreams.ts and lib/dashboard.ts all use it.
//   all(`SELECT ... FROM cycles c WHERE c.workstream_id = ? ORDER BY ${CURRENT_CYCLE_ORDER} LIMIT 1`, id, cycleMonthOf(on))
//   const c = currentCycleOf(cycles, on)       the same rule over rows already loaded

/** The month a day falls in, 'YYYY-MM': the month whose Cycle is current on that day, when it has one. */
export const cycleMonthOf = (on: string): string => on.slice(0, 7)

/** `ORDER BY` text for `cycles c` rows, used with `LIMIT 1`: the first row is the current Cycle. Its one `?` is
 * `cycleMonthOf(on)`. */
export const CURRENT_CYCLE_ORDER = '(c.month = ?) DESC, c.month DESC'

/** The current Cycle among one Retainer's Cycles, in any order; null when there are none. */
export function currentCycleOf<T extends { month: string }>(cycles: readonly T[], on: string): T | null {
  const month = cycleMonthOf(on)
  let pick: T | null = null
  for (const c of cycles) {
    if (c.month === month) return c
    if (!pick || c.month > pick.month) pick = c
  }
  return pick
}
