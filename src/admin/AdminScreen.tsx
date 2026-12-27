import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { savedAccount, watchAccount } from '../account/api'
import { AccountButton } from '../ui/AccountButton'
import { ask, Spinner, toast } from '../ui/feedback'
import { Icon } from '../ui/Icons'
import { Logo } from '../ui/Logo'
import { admin, type Overview, type Room, type User } from './api'
import { Pages } from './Pages'

const TABS = ['Overview', 'Users', 'Rooms', 'Pages'] as const
const ICONS = { Overview: 'home', Users: 'people', Rooms: 'share', Pages: 'grid' } as const
const ABOUT = { Overview: 'How the site is doing', Users: 'Accounts, sign-outs and removals', Rooms: 'Who is painting together right now', Pages: 'The colouring pages everyone sees' }
export const card = 'card p-5'
export const pill = 'btn btn-soft !min-h-10 !px-4'
export const field = 'field'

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
  const numbers = [
    ['Users', data.users, 'people', 'bg-[#d9d2ff]'],
    ['New this week', data.newUsers, 'check', 'bg-[#c4f0da]'],
    ['Open rooms', data.rooms, 'share', 'bg-[#c9e4ff]'],
    ['Painting now', data.painting, 'brush', 'bg-[#ffd9a0]'],
  ] as const
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {numbers.map(([label, value, icon, tint]) => (
          <div key={label} className={card}>
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tint}`}><Icon name={icon} /></span>
            <dd className="mt-4 font-display text-4xl font-bold tabular-nums">{value}</dd>
            <dt className="text-sm text-neutral-500">{label}</dt>
          </div>
        ))}
      </dl>
      <div className={card}>
        <h2 className="text-lg font-bold">System</h2>
        <ul className="mt-2 divide-y divide-neutral-100">
          {Object.entries(data.system).map(([name, on]) => (
            <li key={name} className="flex items-center justify-between py-3 text-sm font-medium capitalize">
              {name}
              <span className={`rounded-full px-3 py-1 text-xs font-semibold normal-case ${on ? 'bg-emerald-100 text-emerald-800' : 'bg-neutral-100 text-neutral-500'}`}>{on ? 'Set up' : 'Not set up'}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

const Row = ({ title, about, children }: { title: string; about: string; children: ReactNode }) => (
  <div className="card flex flex-wrap items-center gap-3 p-4">
    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft font-display text-lg font-bold uppercase text-accent">{title[0]}</span>
    <div className="min-w-0 flex-1 basis-40">
      <p className="truncate font-semibold">{title}</p>
      <p className="text-sm text-neutral-500">{about}</p>
    </div>
    <div className="ml-auto flex gap-2">{children}</div>
  </div>
)

function Users() {
  const [q, setQ] = useState('')
  const { data, error, load } = useLoad<{ users: User[] }>(`/users?q=${encodeURIComponent(q)}`)
  const me = savedAccount()?.id
  return (
    <div className="space-y-3">
      <input type="search" aria-label="Search by email" placeholder="Search by email" className={field} value={q} onChange={(e) => setQ(e.target.value)} />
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
      <button className={pill + ' !bg-white ring-1 ring-neutral-200'} onClick={load}>Refresh</button>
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
    <main className="fixed inset-0 flex flex-col bg-neutral-100 md:flex-row">
      <aside className="flex shrink-0 flex-col gap-3 bg-neutral-900 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white md:w-60 md:p-4">
        <div className="flex items-center justify-between px-1">
          <h1 className="flex items-center gap-2" aria-label="ColorPals admin">
            <Logo />
            <span className="rounded-md bg-white/15 px-2 py-0.5 text-xs font-semibold tracking-normal">Admin</span>
          </h1>
          <a href="/" className="text-sm text-neutral-300 underline md:hidden">View site</a>
        </div>
        {allowed && (
          <nav className="grid grid-cols-4 gap-1 md:mt-4 md:grid-cols-1">
            {TABS.map((name) => (
              <button key={name} aria-pressed={tab === name} className={`flex flex-col items-center gap-1 rounded-xl py-2 text-xs font-semibold md:flex-row md:gap-3 md:px-3 md:py-2.5 md:text-sm ${tab === name ? 'bg-white text-neutral-900' : 'text-neutral-300 hover:bg-white/10'}`} onClick={() => setTab(name)}>
                <Icon name={ICONS[name]} />
                {name}
              </button>
            ))}
          </nav>
        )}
        <a href="/" className="mt-auto hidden px-3 text-sm text-neutral-300 underline md:block">View site</a>
      </aside>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-5 md:px-8">
        <div className="mx-auto max-w-5xl space-y-5">
          <header className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-3xl font-bold">{allowed ? tab : 'Sign in'}</h2>
              <p className="text-sm text-neutral-500">{allowed ? ABOUT[tab] : 'Only admin accounts can open this page'}</p>
            </div>
            <AccountButton />
          </header>
          {!signedIn ? (
            <p className={card}>Sign in with the admin Google account.</p>
          ) : !allowed ? (
            <Waiting error={access?.token === signedIn ? access.error : ''} />
          ) : tab === 'Overview' ? <Summary /> : tab === 'Users' ? <Users /> : tab === 'Rooms' ? <Rooms /> : <Pages />}
        </div>
      </div>
    </main>
  )
}
