// The line a list shows when it has nothing in it, in plain words ('No open tasks.', 'No enquiries at this Stage.').
//   {rows.length === 0 && <Empty>No open tasks.</Empty>}
import type { ReactNode } from 'react'
import s from './ui.module.css'

export function Empty({ children }: { children: ReactNode }) {
  return <p className={`small ${s.empty}`}>{children}</p>
}
