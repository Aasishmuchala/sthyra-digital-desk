import Link from 'next/link'
import { requireUser } from '@/lib/guard'
import { listTemplates } from '@/lib/templates'
import { CATEGORIES_LABEL } from '@/lib/domain'
import { DeskBar } from '@/components/shell/Bars'
import { KindChip } from '@/components/ui/Chips'

// Templates (Admin and Manager): the seven Categories, each with its kind and what its Template holds, linking to
// the page that edits it. A Manager reaches it from the bar's "Templates"; an Admin from Settings.
export default async function TemplatesPage() {
  const user = await requireUser('admin', 'manager')
  const admin = user.level === 'admin'
  const list = await listTemplates(user)

  return (
    <>
      <DeskBar user={user} current={admin ? 'settings' : 'templates'} />
      <main className="wrap">
        <p className="eyebrow">
          {admin ? <Link href="/settings">Settings</Link> : 'Settings'} · Templates
        </p>
        <h1 className="h1">Templates</h1>
        <p className="lead">The Stages, tasks, Deliverables and Milestones a new Workstream starts with, one Template for each Category.</p>
        <p className="small" style={{ marginTop: 12 }}>Changes affect new workstreams only.</p>

        <section className="panel" style={{ marginTop: 32 }} aria-labelledby="categories">
          <div className="panel-head">
            <h2 className="h2" id="categories">Categories</h2>
            <span className="small">{list.length} Templates</span>
          </div>
          <div className="scroll">
            <table className="tbl" style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Stages</th>
                  <th scope="col">Tasks</th>
                  <th scope="col">Deliverables</th>
                  <th scope="col">Milestones</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.category}>
                    <td><b><Link href={`/settings/templates/${t.category}`}>{CATEGORIES_LABEL[t.category]}</Link></b></td>
                    <td><KindChip kind={t.default_kind} /></td>
                    <td className="num">{t.stages}</td>
                    <td className="num">{t.tasks}</td>
                    <td className="num">{t.deliverables}</td>
                    <td className="num">{t.milestones}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  )
}
