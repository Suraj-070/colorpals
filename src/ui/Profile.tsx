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
  const [tab, setTab] = useState<'Gallery' | 'In progress' | 'Photos' | 'Notebook'>('Gallery')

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
      <button aria-label={`Open ${label}`} className="flex aspect-[4/5] w-full flex-col overflow-hidden card lift p-2" onClick={() => onOpen(id)}>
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
      <h2 className="sr-only">{title}</h2>
      {tiles.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">{tiles}</div> : <p className="card p-8 text-center text-sm text-neutral-500">{empty}</p>}
    </section>
  )

  const me = savedAccount()
  const name = me?.name || me?.id.split('@')[0] || 'Guest artist'
  const stats = [['Finished', works.filter(isFinished).length], ['In progress', paintings.length], ['Photos', photos.length]] as const
  const counts = { Gallery: works.filter(isFinished).length, 'In progress': paintings.length, Photos: photos.length, Notebook: undefined }

  return (
    <main className="fixed inset-0 overflow-y-auto bg-neutral-100 pb-12">
      <div className="mx-auto max-w-4xl space-y-5 px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <header className="flex items-center gap-3">
          <button aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-xl border border-neutral-200 bg-white" onClick={onBack}>
            <Icon name="back" />
          </button>
          <h1 className="text-2xl font-bold">Profile</h1>
        </header>

        <section className="card overflow-hidden">
          {/* A band of paint strokes, one for each colour of the brand. */}
          <svg viewBox="0 0 400 90" preserveAspectRatio="none" aria-hidden="true" className="h-28 w-full bg-neutral-900" fill="none" strokeLinecap="round" strokeWidth="17">
            <path d="M-20 70C60 20 110 90 190 45" stroke="#ff5d73" />
            <path d="M40 100C120 40 200 100 270 40" stroke="#ffb23f" />
            <path d="M150 105C220 55 280 80 340 20" stroke="#3ecf8e" />
            <path d="M230 30C290 60 330 30 420 55" stroke="#3da9fc" />
            <path d="M-20 20C50 0 100 40 170 -5" stroke="#8b6cff" />
          </svg>
          <div className="px-5 pb-5">
            <div className="-mt-11 flex items-end justify-between gap-3">
              <span className="rounded-full bg-white p-1.5">
                <Avatar className="h-20 w-20 text-3xl" />
              </span>
              <AccountButton />
            </div>
            <h2 className="mt-2 truncate text-2xl font-bold">{name}</h2>
            <p className="text-sm text-neutral-500">{account ? 'Your gallery is saved to this account.' : 'Sign in to keep your gallery in the cloud.'}</p>
            <dl className="mt-4 flex gap-8">
              {stats.map(([label, value]) => (
                <div key={label}>
                  <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
                  <dt className="text-xs text-neutral-500">{label}</dt>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <div role="tablist" className="sticky top-2 z-10 grid grid-cols-4 gap-1 rounded-2xl border border-neutral-200 bg-white/90 p-1 backdrop-blur">
          {(Object.keys(counts) as (typeof tab)[]).map((label) => (
            <button key={label} role="tab" aria-selected={tab === label} className={`h-10 truncate rounded-xl px-1 text-[0.8125rem] font-semibold ${tab === label ? 'bg-neutral-900 text-white' : 'text-neutral-600 hover:bg-neutral-100'}`} onClick={() => setTab(label)}>
              {label}
            </button>
          ))}
        </div>

        {!pages ? (
          <Spinner label="Loading your work…" />
        ) : (
          <>
            <div hidden={tab !== 'Gallery'}>
              <Gallery onOpen={onOpen} onLoad={setWorks} />
            </div>
            {tab === 'In progress' && section('In progress', 'Unfinished pages show up here.', paintings.map((p) => tile(p.id, p.title, false, <Art page={p} className="h-full w-full" />)))}
            {tab === 'Photos' && section('My photos', 'Photos you turn into pages show up here.', photos.map((p, i) => tile(p.id, `Photo ${photos.length - i}`, true, <img src={p.url} alt="" className="h-full w-full object-cover" />)))}
            {tab === 'Notebook' && (
              <button className="card lift flex w-full items-center gap-4 p-5 text-left" onClick={() => onOpen('notebook')}>
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#c4f0da]"><Icon name="book" className="h-6 w-6" /></span>
                <span>
                  <span className="block font-semibold">Open notebook</span>
                  <span className="text-sm text-neutral-500">{notes ? 'Your notes and journal' : 'Nothing written yet'}</span>
                </span>
              </button>
            )}
          </>
        )}
      </div>
    </main>
  )
}
