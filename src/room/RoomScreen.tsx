import { useEffect, useRef, useState } from 'react'
import { savedAccount } from '../account/api'
import { PaintCanvas } from '../canvas/PaintCanvas'
import { NotebookScreen } from '../note/NotebookScreen'
import { findPage, refreshPages, type Sheet } from '../pages/pages'
import { Spinner } from '../ui/feedback'
import type { Mode } from '../ui/Start'
import { createSession, type Session } from './session'

interface Props {
  roomId: string
  mode: Mode
  onLeave: () => void
  onMode: (mode: Mode) => void
}

export function RoomScreen({ roomId, mode, onLeave, onMode }: Props) {
  const saved = `colorpals.name.${roomId}` // per tab, so a refresh rejoins
  // Signed in with Google: we know your name. An email address is only suggested, since others see it.
  const [account] = useState(savedAccount)
  const [name, setName] = useState(() => {
    const known = account?.name?.slice(0, 16)
    try {
      return sessionStorage.getItem(saved) ?? known ?? localStorage.getItem('colorpals.nickname') ?? account?.id.split('@')[0].slice(0, 16) ?? ''
    } catch {
      return known ?? ''
    }
  })
  const [remembered] = useState(() => {
    try {
      // A name they have joined with before counts too, so they are asked only once.
      return !!account?.name || !!sessionStorage.getItem(saved) || !!localStorage.getItem('colorpals.nickname')
    } catch {
      return !!account?.name
    }
  })
  const rejoined = useRef(false)
  const [joined, setJoined] = useState<{ session: Session; page: Sheet }>()
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState('')
  useEffect(() => () => session?.close(), [session])

  const join = async () => {
    const next = createSession(roomId, name.trim())
    setSession(next)
    setError('')
    try {
      const { pageId, picture, paint, back } = await next.peek()
      if (!picture && !findPage(pageId)) await refreshPages() // perhaps added just now
      const blob = (data: ArrayBuffer | undefined, type: string) => data && new Blob([data], { type })
      const page: Sheet | undefined = picture
        ? { id: pageId, paths: [], width: picture.width, height: picture.height, photo: blob(picture.photo, 'image/jpeg'), outline: blob(picture.outline, 'image/png') }
        : pageId === 'notebook'
          ? { id: pageId, paths: [] }
          : findPage(pageId)
      if (!page) throw new Error('This page is not available.')
      try {
        sessionStorage.setItem(saved, name.trim())
        if (!account) localStorage.setItem('colorpals.nickname', name.trim())
      } catch {
        // private mode: ask again after a refresh
      }
      setJoined({ session: next, page: { ...page, paint: blob(paint, 'image/png'), paintBack: blob(back, 'image/png') } })
    } catch (failure) {
      next.close()
      setSession(undefined)
      setError((failure as Error).message)
    }
  }

  useEffect(() => {
    if (!remembered || rejoined.current) return
    rejoined.current = true
    join()
  }, [])

  if (joined?.page.id === 'notebook') return <NotebookScreen room={joined.session} onBack={onLeave} />
  if (joined) return <PaintCanvas page={joined.page} mode={mode} room={joined.session} onBack={onLeave} onMode={onMode} />

  if (remembered && !error)
    return (
      <main className="fixed inset-0 flex flex-col items-center justify-center gap-6 bg-neutral-100">
        <Spinner label="Joining the room…" />
        <button className="h-11 rounded-full bg-white px-5" onClick={onLeave}>Back to pages</button>
      </main>
    )

  return (
    <main className="fixed inset-0 flex items-center justify-center bg-neutral-100 p-6">
      <form
        className="flex w-full max-w-xs flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          join()
        }}
      >
        <h1 className="text-2xl font-semibold">Join the room</h1>
        {roomId.length === 6 && <p className="font-mono text-xl tracking-[0.3em]">{roomId}</p>}
        <input autoFocus maxLength={16} aria-label="Nickname" placeholder="Nickname" value={name} onChange={(e) => setName(e.target.value)} className="h-11 select-text rounded-xl bg-white px-4" />
        <button className="h-11 rounded-full bg-neutral-900 font-medium text-white disabled:opacity-35" disabled={!name.trim() || !!session}>
          {session ? 'Joining…' : 'Join'}
        </button>
        <button type="button" className="h-11 rounded-full bg-white" onClick={onLeave}>Back to pages</button>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </form>
    </main>
  )
}
