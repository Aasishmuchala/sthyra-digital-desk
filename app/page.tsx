import { redirect } from 'next/navigation'
import { currentUser, mustChange, noPeopleYet } from '@/lib/auth'
import { homeFor } from '@/lib/guard'

export default async function Home() {
  const user = await currentUser()
  if (user) redirect((await mustChange(user)) ? '/account?first=1' : homeFor(user.level))
  redirect((await noPeopleYet()) ? '/setup' : '/sign-in')
}
