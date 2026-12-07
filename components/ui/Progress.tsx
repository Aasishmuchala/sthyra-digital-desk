// A filled bar for 'done of total' (the stylesheet's .bar-track and .bar-fill), with the same words for a screen
// reader ('8 of 11', or `label`). `tone`: 'gold' only for what the Client approved, 'risk' only for lateness.
//   <Progress done={p.approved} total={p.deliverables} tone="gold" />
//   <Progress done={w.open} total={most} label={`${w.open} open tasks`} />   // a workload bar, scaled to the busiest
export function Progress({ done, total, tone, label }: { done: number; total: number; tone?: 'gold' | 'risk'; label?: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0
  return (
    <span className="bar-track" style={{ position: 'relative' }}>
      <span className={tone ? `bar-fill ${tone}` : 'bar-fill'} style={{ width: `${pct}%` }} />
      <span className="sr">{label ?? `${done} of ${total}`}</span>
    </span>
  )
}
