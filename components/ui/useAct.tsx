'use client'
// The one way a client form or button calls a server action. The action answers a Result; a refusal lands in
// `error`, a success runs `then` and refreshes the page. Show the refusal with <ActError error={error} />.
//   const { pending, error, act } = useAct()
//   <button disabled={pending} onClick={() => act(() => archiveTask(id), () => close())}>Archive</button>
import { useCallback, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Result } from '@/lib/types'

export function useAct() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  const act = useCallback(
    <T,>(run: () => Promise<Result<T>>, then?: (data: T) => void) =>
      start(async () => {
        const r = await run()
        if (!r.ok) {
          setError(r.error)
          return
        }
        setError('')
        then?.(r.data)
        router.refresh()
      }),
    [router],
  )
  return { pending, error, act }
}

/** The refusal under a form or button; nothing when there is none. */
export function ActError({ error }: { error: string | null | undefined }) {
  if (!error) return null
  return <p className="small late" role="alert">{error}</p>
}
