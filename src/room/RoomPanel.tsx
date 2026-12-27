import { useEffect, useRef, useState } from 'react'
import { ask, toast } from '../ui/feedback'
import type { Person, Reaction, Session, Status } from './session'

interface Props {
  session: Session
  status: Status
  onClose: () => void
  followed?: string
  onFollow?: (userId: string | undefined) => void // paintings only
}

const COLORS = ['#e11d48', '#ea580c', '#059669', '#0284c7', '#7c3aed', '#c026d3']
const colorOf = (id: string) => COLORS[[...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % COLORS.length]

const Face = ({ person }: { person: Person }) => (
  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ring-2 ring-white" style={{ background: colorOf(person.userId) }}>
    {person.name[0]?.toUpperCase()}
  </span>
)

/** Who is here, always on screen. Says when someone comes or goes. */
export function Presence({ status, onOpen }: { status: Status; onOpen: () => void }) {
  const before = useRef<Person[]>(null)
  useEffect(() => {
    if (!status.online) return
    const was = before.current
    before.current = status.people
    if (!was?.length) return
    const missing = (from: Person[], list: Person[]) => from.find((p) => !list.some((q) => q.userId === p.userId))
    const came = missing(status.people, was)
    const went = missing(was, status.people)
    if (came) toast(`${came.name} joined`)
    else if (went) toast(`${went.name} left`)
  }, [status.people, status.online])

  return (
    <button className="absolute left-2 top-2 flex items-center -space-x-2 rounded-full" aria-label={`${status.people.length} in the room`} onClick={onOpen}>
      {status.people.map((person) => (
        <Face key={person.userId} person={person} />
      ))}
    </button>
  )
}

/** The code and link to invite with, and who is here; the host also gets the controls. */
export function RoomPanel({ session, status, onClose, followed, onFollow }: Props) {
  const url = `${window.location.origin}/?room=${session.id}`
  const short = session.id.length === 6
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(done)
    } catch {
      toast('Could not copy. Copy the address from the browser bar.')
    }
  }
  const share = async () => {
    if (!navigator.share) return copy(url, 'Link copied')
    try {
      await navigator.share({ title: 'ColorPals', text: short ? `Colour with me! Room code: ${session.id}` : 'Colour with me!', url })
    } catch (error) {
      if ((error as Error).name !== 'AbortError') copy(url, 'Link copied')
    }
  }
  const button = 'h-10 shrink-0 rounded-full bg-neutral-100 px-4 text-sm font-medium'

  return (
    <div className="absolute right-2 top-2 z-10 flex max-h-[90%] w-72 flex-col gap-2 overflow-y-auto rounded-2xl bg-white p-3 shadow-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Invite friends</h2>
        <button className={button} aria-label="Close panel" onClick={onClose}>✕</button>
      </div>
      {short && (
        <button className="shrink-0 rounded-2xl bg-neutral-100 py-3" aria-label={`Copy room code ${session.id}`} onClick={() => copy(session.id, 'Code copied')}>
          <span className="block font-mono text-3xl font-bold tracking-[0.25em]">{session.id}</span>
          <span className="text-xs text-neutral-500">Tap to copy the code</span>
        </button>
      )}
      <button className={`${button} !bg-neutral-900 text-white`} onClick={share}>Share invite</button>
      <button className={button} onClick={() => copy(url, 'Link copied')}>Copy link</button>
      <h3 className="pt-1 text-sm text-neutral-500">{status.people.length} of 6 here</h3>
      <ul className="text-sm">
        {status.people.map((person) => (
          <li key={person.userId} className="flex h-11 items-center gap-2">
            <Face person={person} />
            <span className="min-w-0 flex-1 truncate">
              {person.name}
              {person.userId === status.me && ' (you)'}
              {person.host && ' · host'}
            </span>
            {onFollow && person.userId !== status.me && (
              <button className="font-medium text-sky-700" onClick={() => onFollow(followed === person.userId ? undefined : person.userId)}>
                {followed === person.userId ? 'Stop' : 'Follow'}
              </button>
            )}
            {status.host && person.userId !== status.me && (
              <button className="text-red-600" onClick={async () => (await ask(`Remove ${person.name}?`, 'Remove')) && session.kick(person.userId)}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {status.host && (
        <>
          <button className={button} disabled={!status.online} onClick={() => session.lock(!status.locked)}>
            {status.locked ? 'Unlock painting' : 'Lock painting'}
          </button>
          <button className={`${button} text-red-600`} disabled={!status.online} onClick={async () => (await ask('Close the room for everyone?', 'Close room')) && session.end()}>
            Close room
          </button>
        </>
      )}
    </div>
  )
}

/** Cheer a friend on: the emoji floats up on everyone's screen. */
export function Reactions({ session }: { session: Session }) {
  const [shown, setShown] = useState<(Reaction & { key: number; left: number })[]>([])
  useEffect(
    () =>
      session.onReact((r) => {
        const key = performance.now()
        setShown((list) => [...list.slice(-11), { ...r, key, left: 10 + Math.random() * 70 }])
        setTimeout(() => setShown((list) => list.filter((x) => x.key !== key)), 2200)
      }),
    [session],
  )
  return (
    <>
      <div aria-live="polite" className="pointer-events-none absolute inset-0 overflow-hidden">
        {shown.map((r) => (
          <span key={r.key} className="float-up absolute bottom-16 flex flex-col items-center text-4xl" style={{ left: `${r.left}%` }}>
            {r.emoji}
            <span className="rounded-full bg-black/60 px-2 text-xs text-white">{r.name}</span>
          </span>
        ))}
      </div>
      <div className="absolute bottom-2 right-2 flex gap-1 rounded-full bg-white/90 p-1 shadow">
        {['❤️', '⭐', '👏', '🎨'].map((emoji) => (
          <button key={emoji} aria-label={`React ${emoji}`} className="h-9 w-9 rounded-full text-lg active:scale-125" onClick={() => session.react(emoji)}>
            {emoji}
          </button>
        ))}
      </div>
    </>
  )
}
