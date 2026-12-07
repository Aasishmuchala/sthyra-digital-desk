// A row of filter links with counts ('All · 13', 'Active · 7') under a small label, as on the Clients page. Each is a
// real link (the filter lives in the address), and the one in force carries aria-current="page".
//   <FilterTabs label="Client status" tabs={[{ label: 'All', href: '/clients', count: 13, current: !sp.status }, …]} />
import s from './ui.module.css'

export type Tab = { label: string; href: string; count?: number | null; current?: boolean }

export function FilterTabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  return (
    <div className="field">
      <span className="lbl" aria-hidden="true">{label}</span>
      <nav className={`row ${s.tabs}`} aria-label={label} style={{ gap: 8 }}>
        {tabs.map((t) => (
          <a key={`${t.href} ${t.label}`}className="btn sm" href={t.href} aria-current={t.current ? 'page' : undefined}>
            {t.count === null || t.count === undefined ? t.label : `${t.label} · ${t.count}`}
          </a>
        ))}
      </nav>
    </div>
  )
}
