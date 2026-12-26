import { ask, toast } from '../ui/feedback'
import type { Session, Status } from './session'

interface Props {
  session: Session
  status: Status
  onClose: () => void
}

/** Link and people; the host also gets the controls. */
export function RoomPanel({ session, status, onClose }: Props) {
  const invite = async () => {
    const url = window.location.href
    try {
      if (window.matchMedia('(pointer: coarse)').matches && navigator.share) return await navigator.share({ url })
      await navigator.clipboard.writeText(url)
      toast('Link copied')
    } catch (error) {
      if ((error as Error).name !== 'AbortError') toast('Could not copy. Copy the address from the browser bar.')
    }
  }
  const button = 'h-10 rounded-full bg-neutral-100 px-4 text-sm font-medium'

  return (
    <div className="absolute right-2 top-2 flex max-h-[90%] w-64 flex-col gap-2 overflow-y-auto rounded-2xl bg-white p-3 shadow-lg">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Room</h2>
        <button className={button} aria-label="Close panel" onClick={onClose}>✕</button>
      </div>
      <button className={button} onClick={invite}>Copy link</button>
      <ul className="text-sm">
        {status.people.map((person) => (
          <li key={person.userId} className="flex h-10 items-center justify-between gap-2">
            <span className="truncate">
              {person.name}
              {person.userId === status.me && ' (you)'}
              {person.host && ' · host'}
            </span>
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
