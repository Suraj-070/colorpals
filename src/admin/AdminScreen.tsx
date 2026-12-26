import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { savedAccount, watchAccount } from '../account/api'
import { AccountButton } from '../ui/AccountButton'
import { ask, Spinner, toast } from '../ui/feedback'
import { admin, type Overview, type Room, type User } from './api'
import { Pages } from './Pages'

const TABS = ['Overview', 'Users', 'Rooms', 'Pages'] as const
export const card = 'rounded-3xl bg-white p-5 shadow-sm'
export const pill = 'h-10 rounded-full bg-neutral-100 px-4 text-sm font-medium'
export const field = 'h-11 w-full select-text rounded-xl bg-neutral-100 px-4'

/** Asks first if there is a question, then does the work and says how it went. */
export async function act(work: () => Promise<unknown>, done: string, question?: string, yes = 'Delete') {
  if (question && !(await ask(question, yes))) return false
  try {
    await work()
    toast(done)
    return true
  } catch (error) {
    toast((error as Error).message)
    return false
  }
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const load = useCallback(() => {
    admin<T>(path).then(
      (found) => {
        setData(found)
        setError('')
      },
      (problem: Error) => setError(problem.message),
    )
  }, [path])
  useEffect(load, [load])
  return { data, error, load }
}

const Waiting = ({ error }: { error: string }) => (error ? <p role="alert" className={`${card} text-red-700`}>{error}</p> : <Spinner label="Loading…" />)

function Summary() {
  const { data, error } = useLoad<Overview>('/overview')
  if (!data) return <Waiting error={error} />
  const numbers = [['Users', data.users], ['New this week', data.newUsers], ['Open rooms', data.rooms], ['Painting now', data.painting]] as const
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {numbers.map(([label, value]) => (
          <div key={label} className={card}>
            <p className="text-3xl font-bold">{value}</p>
            <p className="text-sm text-neutral-500">{label}</p>
          </div>
        ))}
      </div>
      <div className={`${card} space-y-2`}>
        <h2 className="font-semibold">System</h2>
        {Object.entries(data.system).map(([name, on]) => (
          <p key={name} className="flex justify-between text-sm">
            {name}
            <span className={on ? 'text-emerald-600' : 'text-neutral-400'}>{on ? '● Set up' : '○ Not set up'}</span>
          </p>
        ))}
      </div>
    </div>
  )
}

const Row = ({ title, about, children }: { title: string; about: string; children: ReactNode }) => (
  <div className={`${card} flex flex-wrap items-center gap-3`}>
    <div className="min-w-0 flex-1 basis-48">
      <p className="truncate font-medium">{title}</p>
      <p className="text-sm text-neutral-500">{about}</p>
    </div>
    <div className="flex gap-2">{children}</div>
  </div>
)

function Users() {
  const [q, setQ] = useState('')
  const { data, error, load } = useLoad<{ users: User[] }>(`/users?q=${encodeURIComponent(q)}`)
  const me = savedAccount()?.id
  return (
    <div className="space-y-3">
      <input type="search" aria-label="Search by email" placeholder="Search by email" className={`${field} bg-white`} value={q} onChange={(e) => setQ(e.target.value)} />
      {!data ? (
        <Waiting error={error} />
      ) : (
        data.users.map((u) => (
          <Row key={u.id} title={u.id} about={`${u.signIn} · joined ${new Date(u.created).toLocaleDateString()}`}>
            <button className={pill} onClick={() => act(() => admin('/users/signout', 'POST', { id: u.id }), 'Signed out everywhere', `Sign ${u.id} out of every device?`, 'Sign out')}>Sign out</button>
            {u.id !== me && (
              <button className={`${pill} text-red-700`} onClick={async () => (await act(() => admin('/users', 'DELETE', { id: u.id }), 'Account deleted', `Delete the account ${u.id}? This cannot be undone.`)) && load()}>Delete</button>
            )}
          </Row>
        ))
      )}
      {data && !data.users.length && <p className={`${card} text-neutral-500`}>No users found.</p>}
      {data?.users.length === 50 && <p className="text-center text-sm text-neutral-500">Newest 50 shown. Search to find others.</p>}
    </div>
  )
}

function Rooms() {
  const { data, error, load } = useLoad<{ rooms: Room[] }>('/rooms')
  if (!data) return <Waiting error={error} />
  const after = async (done: Promise<boolean>) => (await done) && load()
  return (
    <div className="space-y-3">
      <button className={`${pill} bg-white`} onClick={load}>Refresh</button>
      {data.rooms.map((r) => (
        <Row
          key={r.id}
          title={`${r.pageId.startsWith('photo-') || r.photo ? 'Shared photo' : r.pageId} · ${r.people.length ? r.people.join(', ') : 'empty'}`}
          about={`${r.marks} marks${r.locked ? ' · locked' : ''}${r.active ? ` · active ${new Date(r.active).toLocaleTimeString()}` : ''}`}
        >
          <button className={pill} onClick={() => after(act(() => admin('/rooms/lock', 'POST', { id: r.id, locked: !r.locked }), r.locked ? 'Unlocked' : 'Locked'))}>{r.locked ? 'Unlock' : 'Lock'}</button>
          <button className={`${pill} text-red-700`} onClick={() => after(act(() => admin('/rooms', 'DELETE', { id: r.id }), 'Room closed', `Close this room?${r.photo ? ' Its shared photo is deleted too.' : ''} This cannot be undone.`, 'Close room'))}>Close</button>
        </Row>
      ))}
      {!data.rooms.length && <p className={`${card} text-neutral-500`}>No open rooms.</p>}
    </div>
  )
}

export default function AdminScreen() {
  const signedIn = useSyncExternalStore(watchAccount, () => savedAccount()?.token ?? '')
  const [tab, setTab] = useState<(typeof TABS)[number]>('Overview')
  const [access, setAccess] = useState<{ token: string; error: string }>()
  useEffect(() => {
    if (!signedIn) return
    admin('/overview').then(
      () => setAccess({ token: signedIn, error: '' }),
      (problem: Error) => setAccess({ token: signedIn, error: problem.message }),
    )
  }, [signedIn])
  const allowed = access?.token === signedIn && !access.error

  return (
    <main className="fixed inset-0 overflow-y-auto bg-neutral-100 px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="mx-auto max-w-4xl space-y-4">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">ColorPals admin</h1>
          <div className="flex items-center gap-2">
            <a href="/" className="text-sm underline">View site</a>
            <AccountButton />
          </div>
        </header>
        {!signedIn ? (
          <p className={card}>Sign in with the admin Google account.</p>
        ) : !allowed ? (
          <Waiting error={access?.token === signedIn ? access.error : ''} />
        ) : (
          <>
            <nav className="flex gap-2 overflow-x-auto">
              {TABS.map((name) => (
                <button key={name} aria-pressed={tab === name} className={`h-10 shrink-0 rounded-full px-5 text-sm font-medium ${tab === name ? 'bg-neutral-900 text-white' : 'bg-white'}`} onClick={() => setTab(name)}>{name}</button>
              ))}
            </nav>
            {tab === 'Overview' ? <Summary /> : tab === 'Users' ? <Users /> : tab === 'Rooms' ? <Rooms /> : <Pages />}
          </>
        )}
      </div>
    </main>
  )
}
