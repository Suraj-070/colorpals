import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import { PaintCanvas } from './canvas/PaintCanvas'
import { NotebookScreen } from './note/NotebookScreen'
import { findPage, pagesVersion, watchPages, type Sheet } from './pages/pages'
import { RoomScreen } from './room/RoomScreen'
import { createRoom } from './room/session'
import { loadArtwork, loadNotebook, loadPhoto } from './storage/db'
import { ask, Feedback, Spinner, toast } from './ui/feedback'
import { Library } from './ui/Library'
import { Profile } from './ui/Profile'
import { Start, type Mode } from './ui/Start'

const read = (key: string) => {
  try {
    return localStorage.getItem(`colorpals.${key}`)
  } catch {
    return null
  }
}
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(`colorpals.${key}`, value)
  } catch {
    // private mode: keep it for this visit only
  }
}

const AdminScreen = lazy(() => import('./admin/AdminScreen'))

export function App() {
  return (
    <>
      {window.location.pathname === '/admin' ? (
        <Suspense fallback={<Spinner label="Opening admin…" />}>
          <AdminScreen />
        </Suspense>
      ) : (
        <Screens />
      )}
      <Feedback />
    </>
  )
}

// New codes are six letters and can be typed in any case. Older links are longer.
function roomInAddress() {
  const room = new URLSearchParams(window.location.search).get('room')
  return room?.length === 6 ? room.toUpperCase() : room
}

function Screens() {
  useSyncExternalStore(watchPages, pagesVersion)
  const [mode, setMode] = useState(() => read('mode') as Mode | null)
  const [pageId, setPageId] = useState(() => read('page') ?? '')

  const pickMode = (next: Mode) => {
    write('mode', next)
    setMode(next)
  }
  // Screens go into history, so the phone's back button or swipe goes home instead of closing the app.
  const open = (id: string) => {
    write('page', id)
    setPageId(id)
    if (id) window.history[window.history.state?.page ? 'replaceState' : 'pushState']({ page: id }, '')
    else if (window.history.state?.page) window.history.back()
  }
  useEffect(() => {
    const saved = read('page')
    if (saved && !window.history.state?.page) window.history.pushState({ page: saved }, '')
    const back = () => {
      const id: string = window.history.state?.page ?? ''
      write('page', id)
      setPageId(id)
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  const [roomId, setRoomId] = useState(roomInAddress)
  // A room gets its own history entry, so the back button leaves it.
  const goTo = (room: string | null) => {
    if (room) window.history.pushState({ ...window.history.state, room: true }, '', `?room=${room}`)
    else if (window.history.state?.room) return window.history.back()
    else window.history.replaceState(window.history.state, '', window.location.pathname)
    setRoomId(room)
  }
  useEffect(() => {
    const moved = () => setRoomId(roomInAddress())
    window.addEventListener('popstate', moved)
    return () => window.removeEventListener('popstate', moved)
  }, [])
  const [sharing, setSharing] = useState(false)
  const share = async (id = pageId) => {
    try {
      let picture
      if (id.startsWith('photo-')) {
        if (!(await ask('Share this photo? Everyone with the link will see it.', 'Share'))) return
        const saved = await loadPhoto(id)
        if (!saved) return
        picture = {
          photo: await saved.photo?.arrayBuffer(),
          outline: await saved.outline?.arrayBuffer(),
          width: saved.width,
          height: saved.height,
        }
      }
      // What is already painted comes along.
      const saved = await loadArtwork(id).catch(() => undefined)
      let art
      if (saved) {
        const cleared = saved.strokes.map((s) => s.tool).lastIndexOf('clear')
        art = {
          paint: cleared < 0 ? await saved.base?.arrayBuffer() : undefined,
          back: cleared < 0 ? await saved.back?.arrayBuffer() : undefined,
          strokes: saved.strokes.slice(cleared + 1),
        }
      }
      setSharing(true)
      goTo(await createRoom(id, picture, art))
    } catch (error) {
      toast((error as Error).message)
    } finally {
      setSharing(false)
    }
  }
  const shareNotebook = async () => {
    if (!(await ask('Write together? Friends who join will see everything in your notebook.', 'Start'))) return
    setSharing(true)
    try {
      const mine = await loadNotebook()
      // Older notes did not record their paper: they are on the one in use.
      const inks = mine?.inks.map((ink) => ({ ...ink, paper: ink.paper ?? mine.paper ?? 'blank' }))
      goTo(await createRoom('notebook', undefined, mine && { strokes: [], inks, paper: mine.paper }))
    } catch (error) {
      toast((error as Error).message)
    } finally {
      setSharing(false)
    }
  }
  const [photo, setPhoto] = useState<Sheet>()
  const isPhoto = pageId.startsWith('photo-')
  useEffect(() => {
    if (!isPhoto) return
    let stale = false
    loadPhoto(pageId).then(
      (saved) => !stale && (saved ? setPhoto({ id: pageId, paths: [], ...saved }) : open('')),
      () => !stale && open(''),
    )
    return () => {
      stale = true
    }
  }, [pageId, isPhoto])

  // An invited friend goes straight to the room, without choosing a mode first.
  if (roomId) return <RoomScreen key={roomId} roomId={roomId} mode={mode || 'artist'} onLeave={() => goTo(null)} onMode={pickMode} />
  if (!mode) return <Start onPick={pickMode} />
  if (pageId === 'profile') return <Profile onBack={() => open('')} onOpen={open} />
  if (pageId === 'notebook') return <NotebookScreen onBack={() => open('')} onShare={shareNotebook} />
  const page = isPhoto ? (photo?.id === pageId ? photo : undefined) : findPage(pageId)
  if (!page && isPhoto)
    return (
      <main className="fixed inset-0 flex items-center justify-center bg-neutral-100">
        <Spinner label="Opening your photo…" />
      </main>
    )
  const busy = sharing && (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-white/80">
      <Spinner label="Creating your room…" />
    </div>
  )
  if (!page)
    return (
      <>
        <Library mode={mode} onOpen={open} onMode={pickMode} onShare={share} onJoin={goTo} />
        {busy}
      </>
    )
  return (
    <>
      <PaintCanvas page={page} mode={mode} onBack={() => open('')} onMode={pickMode} onShare={() => share()} />
      {busy}
    </>
  )
}
