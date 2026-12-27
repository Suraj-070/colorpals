import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { savedAccount, watchAccount } from '../account/api'
import { PAGES } from '../pages/pages'
import { deleteArtwork, deletePhoto, loadNotebook, loadPhoto, savedPages, savedPhotos, type Work } from '../storage/db'
import { isFinished } from '../storage/works'
import { AccountButton } from './AccountButton'
import { Avatar } from './Avatar'
import { ask, Spinner, toast } from './feedback'
import { Gallery } from './Gallery'
import { Icon } from './Icons'
import { Art } from './Library'

interface Photo {
  id: string
  url: string
}

/** Your account and everything saved on this device, in one place. */
export function Profile({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string) => void }) {
  const account = useSyncExternalStore(watchAccount, () => savedAccount()?.id ?? '')
  const [pages, setPages] = useState<string[]>()
  const [photos, setPhotos] = useState<Photo[]>([])
  const [notes, setNotes] = useState(0)
  const [works, setWorks] = useState<Work[]>([])

  useEffect(() => {
    let urls: string[] = []
    let stale = false
    const load = async () => {
      const [keys, ids, notebook] = await Promise.all([savedPages(), savedPhotos(), loadNotebook()])
      const found = await Promise.all(ids.reverse().map(async (id) => ({ id, saved: await loadPhoto(id) })))
      if (stale) return
      const list = found.flatMap(({ id, saved }) => (saved ? [{ id, url: URL.createObjectURL((saved.photo ?? saved.outline)!) }] : []))
      urls = list.map((p) => p.url)
      setPhotos(list)
      setNotes(notebook?.inks.length ?? 0)
      setPages(keys)
    }
    load().catch(() => {
      setPages([])
      toast('Could not read your saved work.')
    })
    return () => {
      stale = true
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  const done = new Set(works.filter(isFinished).map((w) => w.pageId))
  const paintings = PAGES.filter((p) => pages?.includes(p.id) && !done.has(p.id))

  const remove = async (id: string, photo: boolean) => {
    const question = photo ? 'Delete this photo and its painting? This cannot be undone.' : 'Delete this painting? This cannot be undone.'
    if (!(await ask(question, 'Delete'))) return
    try {
      await (photo ? deletePhoto(id) : deleteArtwork(id))
    } catch {
      return toast('Could not delete. Please try again.')
    }
    if (photo) setPhotos((list) => list.filter((p) => p.id !== id))
    else setPages((list) => list?.filter((page) => page !== id))
    toast('Deleted')
  }

  const tile = (id: string, label: string, photo: boolean, picture: ReactNode) => (
    <div key={id} className="relative">
      <button aria-label={`Open ${label}`} className="flex aspect-[4/5] w-full flex-col overflow-hidden rounded-3xl bg-white p-2 shadow-sm hover:shadow-md" onClick={() => onOpen(id)}>
        <span className="min-h-0 w-full flex-1 overflow-hidden rounded-2xl">{picture}</span>
        <span className="block w-full truncate pt-2 text-sm font-medium">{label}</span>
      </button>
      <button aria-label={`Delete ${label}`} title="Delete" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-neutral-700 shadow" onClick={() => remove(id, photo)}>
        <Icon name="clear" />
      </button>
    </div>
  )

  const section = (title: string, empty: string, tiles: ReactNode[]) => (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {tiles.length ? <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{tiles}</div> : <p className="rounded-3xl bg-white p-5 text-sm text-neutral-500">{empty}</p>}
    </section>
  )

  return (
    <main className="fixed inset-0 overflow-y-auto bg-neutral-100 px-5 pb-12 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="mx-auto max-w-4xl space-y-8">
        <header className="flex items-center gap-3">
          <button aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm" onClick={onBack}>
            <Icon name="back" />
          </button>
          <h1 className="text-2xl font-semibold">Profile</h1>
        </header>

        <section className="flex items-center justify-between gap-4 rounded-3xl bg-white p-5 shadow-sm">
          <Avatar className="h-14 w-14 text-xl" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Account</h2>
            <p className="text-sm text-neutral-500">{account ? 'Your gallery is saved to this account.' : 'Sign in to keep your gallery in the cloud.'}</p>
          </div>
          <div className="shrink-0">
            <AccountButton />
          </div>
        </section>

        {!pages ? (
          <Spinner label="Loading your work…" />
        ) : (
          <>
            <Gallery onOpen={onOpen} onLoad={setWorks} />
            {section('In progress', 'Unfinished pages show up here.', paintings.map((p) => tile(p.id, p.title, false, <Art page={p} className="h-full w-full" />)))}
            {section('My photos', 'Photos you turn into pages show up here.', photos.map((p, i) => tile(p.id, `Photo ${photos.length - i}`, true, <img src={p.url} alt="" className="h-full w-full object-cover" />)))}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Notebook</h2>
              <button className="w-full rounded-3xl bg-emerald-100 p-5 text-left shadow-sm hover:shadow-md" onClick={() => onOpen('notebook')}>
                <span className="block font-semibold">Open notebook</span>
                <span className="text-sm text-neutral-600">{notes ? 'Your notes and journal' : 'Nothing written yet'}</span>
              </button>
            </section>
          </>
        )}
      </div>
    </main>
  )
}
