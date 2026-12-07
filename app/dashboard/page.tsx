import { requireUser } from '@/lib/guard'
import { DeskBar } from '@/components/shell/Bars'

// A placeholder: T25 replaces it with the real Dashboard.
export default async function DashboardPage() {
  const user = await requireUser()
  return (
    <>
      <DeskBar user={user} current="dashboard" />
      <main className="wrap">
        <h1 className="h1">Dashboard</h1>
      </main>
    </>
  )
}
