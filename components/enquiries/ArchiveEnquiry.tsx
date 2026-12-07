'use client'
// "Archive enquiry" and "Restore enquiry": one quiet button and, under it, the library's refusal as it is
// ("Archive the project instead." for a Won one). The page stays where it is.
//   <ArchiveEnquiry id={e.id} archived={!!e.archived_at} />
import { ActError, useAct } from '@/components/ui/useAct'
import { archiveEnquiry, restoreEnquiry } from '@/app/enquiries/actions'

export function ArchiveEnquiry({ id, archived }: { id: string; archived: boolean }) {
  const { pending, error, act } = useAct()
  return (
    <>
      <button className="btn sm quiet" type="button" disabled={pending} onClick={() => act(() => (archived ? restoreEnquiry(id) : archiveEnquiry(id)))}>
        {archived ? 'Restore enquiry' : 'Archive enquiry'}
      </button>
      <ActError error={error} />
    </>
  )
}
