// One money figure as the screens show it: '₹7,50,000', '₹2,10,000 a month', or nothing at all. Every amount on a
// screen goes through here, from a Value that lib/money.ts answered (a Member's pages get none, so draw nothing).
//   <td className="num"><Money value={values[p.id]} /></td>
// For a two-part sum (Sums), draw each part: <Money value={{ amount: sums.oneTime, monthly: false }} />.
import type { Value } from '@/lib/money'
import { money } from '@/lib/format'

export function Money({ value }: { value: Value | null | undefined }) {
  if (!value || value.amount === null || value.amount === undefined) return null
  return <>{money(value.amount, value.monthly)}</>
}
