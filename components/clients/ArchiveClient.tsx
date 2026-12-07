'use client'
// "Archive client" and "Restore client": one quiet button and, under it, the library's refusal as it is
// ("Finish or cancel its projects first.").
//   <ArchiveClient id={c.id} archived={!!c.archived_at} />
import { ActError, useAct } from '@/components/ui/useAct'
import { archiveClient, restoreClient } from '@/app/clients/actions'

export function ArchiveClient({ id, archived }: { id: string; archived: boolean }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <button className="btn sm quiet" type="button" disabled={pending} onClick={() => act(() => (archived ? restoreClient(id) : archiveClient(id)))}>
        {archived ? 'Restore client' : 'Archive client'}
      </button>
      <ActError error={error} />
    </>
  )
}
