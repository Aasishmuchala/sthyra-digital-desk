'use client'
// "Archive project" for a live Project: a quiet text button that first asks in place (as archiving a Workstream asks),
// then "Yes, archive it" or "Keep it". For an archived Project: "Restore project", with no question. The library's
// refusal shows under it as it is. The page stays where it is and redraws as archived or live.
//   <ArchiveProject projectId={p.id} archived={!!p.archived_at} />
import { useState } from 'react'
import { ActError, useAct } from '@/components/ui/useAct'
import { archiveProject, restoreProject } from '@/app/projects/actions'

export function ArchiveProject({ projectId, archived }: { projectId: string; archived: boolean }) {
  const { pending, error, act } = useAct()
  const [sure, setSure] = useState(false)
  if (archived) {
    return (
      <>
        <button className="btn sm quiet" type="button" disabled={pending} onClick={() => act(() => restoreProject(projectId))}>Restore project</button>
        <ActError error={error} />
      </>
    )
  }
  return (
    <>
      {sure ? (
        <>
          <p className="small">It leaves the Projects list, the calendar and everyone&apos;s tasks. Nothing is deleted: &ldquo;Show archived&rdquo; on the Projects page brings it back.</p>
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button type="button" className="btn sm" disabled={pending} onClick={() => act(() => archiveProject(projectId), () => setSure(false))}>Yes, archive it</button>
            <button type="button" className="textbtn" onClick={() => setSure(false)}>Keep it</button>
          </div>
        </>
      ) : (
        <button type="button" className="textbtn" onClick={() => setSure(true)}>Archive project</button>
      )}
      <ActError error={error} />
    </>
  )
}
