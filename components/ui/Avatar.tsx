// A person's initials in a circle ('KS'). Its name is the person's full name; when the name is written right beside
// it, pass `beside` so a screen reader does not say it twice. `small` is the 24 px one on task cards.
//   <span className="row" style={{ gap: 8 }}><Avatar name={t.assignee_name} beside small /><span>{t.assignee_name}</span></span>
import { initials } from '@/lib/format'
import s from './ui.module.css'

export function Avatar({ name, beside = false, small = false }: { name: string; beside?: boolean; small?: boolean }) {
  const cls = small ? `avatar ${s.avatarSmall}` : 'avatar'
  if (beside) return <span className={cls} title={name} aria-hidden="true">{initials(name)}</span>
  return <span className={cls} title={name} role="img" aria-label={name}>{initials(name)}</span>
}
