import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { HOME_PAGES, LINE, PAGE_H, PAGE_W, PAGES, pagesVersion, watchPages, type Page } from '../pages/pages'
import { deleteArtwork, deletePhoto, loadPhoto, savedPages, savedPhotos } from '../storage/db'
import { ask, toast } from './feedback'
import { Icon } from './Icons'
import { PhotoSetup } from './PhotoSetup'
import { Avatar } from './Avatar'
import { InstallCard } from './InstallCard'
import { Hero } from './Hero'
import { ModeMenu } from './ModeMenu'
import { MODES, type Mode } from './Start'

interface Props {
  mode: Mode
  onOpen: (id: string) => void
  onMode: (mode: Mode) => void
  onShare: (id: string) => void // paint this one together
  onJoin: (code: string) => void
}

const LEVELS = ['Any level', 'Easy', 'Medium', 'Hard']

// The line art of a page, as a small picture.
export const Art = ({ page, className }: { page: Page; className: string }) => page.image ? (
  <img src={page.image} alt="" crossOrigin="anonymous" loading="lazy" className={`${className} aspect-[5/7] object-contain`} />
) : (
  <svg viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} aria-hidden="true" className={className} fill="none" stroke="#111" strokeWidth={LINE * 1.5} strokeLinejoin="round">
    {page.paths.map((d, i) => <path key={i} d={d} />)}
  </svg>
)

export function Library({ mode, onOpen, onMode, onShare, onJoin }: Props) {
  const [saved, setSaved] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [level, setLevel] = useState(LEVELS[0])
  const [together, setTogether] = useState(false) // choosing a picture to share
  const [code, setCode] = useState('')
  const all = useRef<HTMLElement>(null)
  const toPages = () => all.current?.scrollIntoView({ behavior: 'smooth' })
  const pick = (id: string) => (together ? onShare(id) : onOpen(id))
  const [photos, setPhotos] = useState<{ id: string; url: string }[]>([])
  const [file, setFile] = useState<File>()
  useSyncExternalStore(watchPages, pagesVersion) // redraw when the admin's pages arrive
  useEffect(() => {
    savedPages().then(setSaved, () => {})
  }, [])
  useEffect(() => {
    let urls: string[] = []
    let stale = false
    savedPhotos()
      .then(async (ids) => {
        const found = await Promise.all(ids.reverse().map(async (id) => ({ id, saved: await loadPhoto(id) })))
        if (stale) return
        const list = found.flatMap(({ id, saved }) => (saved ? [{ id, url: URL.createObjectURL((saved.photo ?? saved.outline)!) }] : []))
        urls = list.map((p) => p.url)
        setPhotos(list)
      })
      .catch(() => {})
    return () => {
      stale = true
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  const categories = [...new Set(HOME_PAGES.map((p) => p.category))]
  const shown = HOME_PAGES.filter(
    (p) => (category === 'All' || p.category === category) && (level === LEVELS[0] || p.level === level) && p.title.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const started = PAGES.filter((p) => saved.includes(p.id))

  const remove = async (id: string, photo: boolean) => {
    const question = photo ? 'Delete this photo and its painting? This cannot be undone.' : 'Delete this painting? This cannot be undone.'
    if (!(await ask(question, 'Delete'))) return
    try {
      await (photo ? deletePhoto(id) : deleteArtwork(id))
    } catch {
      return toast('Could not delete. Please try again.')
    }
    setSaved((list) => list.filter((page) => page !== id))
    if (photo) setPhotos((list) => list.filter((p) => p.id !== id))
    toast('Deleted')
  }
  const bin = (label: string, onClick: () => void) => (
    <button aria-label={label} title={label} className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-neutral-700 shadow" onClick={onClick}>
      <Icon name="clear" />
    </button>
  )

  const grid = (pages: Page[], removable = false) => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {pages.map((page) => (
        <div key={page.id} className="relative grid">
        <button className="rounded-2xl bg-white p-3 shadow-sm hover:shadow-md" onClick={() => pick(page.id)}>
          <Art page={page} className="w-full" />
          <span className="mt-2 block font-medium">{page.title}</span>
          <span className="text-sm text-neutral-500">{page.level}</span>
        </button>
        {removable && bin(`Delete ${page.title} painting`, () => remove(page.id, false))}
        </div>
      ))}
    </div>
  )

  if (file) return <PhotoSetup file={file} onCancel={() => setFile(undefined)} onDone={onOpen} />

  const card = 'flex min-h-24 flex-col justify-center rounded-2xl p-4 text-left shadow-sm hover:shadow-md'
  const about = 'text-sm text-neutral-600'
  return (
    <main className="fixed inset-0 overflow-y-auto bg-neutral-100 px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight" aria-label="ColorPals">
            {[...'ColorPals'].map((letter, i) => (
              <span key={i} aria-hidden="true" className={['text-rose-500', 'text-orange-500', 'text-amber-500', 'text-emerald-500', 'text-sky-500', 'text-violet-500'][i % 6]}>{letter}</span>
            ))}
          </h1>
          <div className="flex gap-2">
            <button aria-label="Profile" title="Profile" className="rounded-full shadow-sm" onClick={() => onOpen('profile')}>
              <Avatar className="h-10 w-10" />
            </button>
            <ModeMenu mode={mode} className="h-10 whitespace-nowrap rounded-full bg-white px-4 text-sm shadow-sm" onPick={onMode}>
              {MODES.find((m) => m.id === mode)?.name}<span className="max-sm:hidden"> mode, change</span><span aria-hidden="true" className="sm:hidden"> ▾</span>
            </ModeMenu>
          </div>
        </header>

        <Hero onStart={toPages} />
        <InstallCard />

        {started.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Continue painting</h2>
            <div className="flex gap-3 overflow-x-auto pb-1">
              {started.map((page) => (
                <div key={page.id} className="relative w-44 shrink-0">
                  <button className="w-full rounded-2xl bg-white p-3 shadow-sm hover:shadow-md" onClick={() => pick(page.id)}>
                    <Art page={page} className="w-full" />
                    <span className="mt-2 block font-medium">{page.title}</span>
                  </button>
                  {bin(`Delete ${page.title} painting`, () => remove(page.id, false))}
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className={`${card} col-span-2 row-span-2 min-h-52 cursor-pointer bg-gradient-to-br from-amber-200 to-rose-200`}>
            <span aria-hidden="true" className="mb-auto text-5xl">📷</span>
            <span className="text-xl font-semibold">Turn a photo into a page</span>
            <span className={about}>Pick a picture and colour its lines</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          <button
            className={`${card} col-span-2 bg-gradient-to-br from-sky-200 to-violet-200`}
            aria-pressed={together}
            onClick={() => {
              setTogether(true)
              toPages()
            }}
          >
            <span className="font-semibold">🤝 Colour together</span>
            <span className={about}>Choose a picture, then send the code or link</span>
          </button>
          <form
            className="col-span-2 flex flex-wrap items-center gap-2 rounded-2xl bg-white p-4 shadow-sm sm:col-span-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (code.length === 6) onJoin(code)
            }}
          >
            <label htmlFor="room-code" className="mr-auto font-semibold">Got a room code?</label>
            <input
              id="room-code"
              value={code}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="ABC234"
              className="h-11 w-36 rounded-full border border-neutral-300 px-4 text-center font-mono text-lg tracking-widest"
              // A pasted invite link works too.
              onChange={(e) => setCode((/room=([\w-]+)/.exec(e.target.value)?.[1] ?? e.target.value).replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6))}
            />
            <button className="h-11 rounded-full bg-neutral-900 px-5 font-medium text-white disabled:opacity-40" disabled={code.length !== 6}>Join</button>
          </form>
          <button className={`${card} col-span-2 bg-gradient-to-br from-emerald-200 to-teal-100`} onClick={() => onOpen('notebook')}>
            <span className="font-semibold">📓 Notebook</span>
            <span className={about}>Write, journal and doodle</span>
          </button>
        </div>

        {photos.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">My photos</h2>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {photos.map(({ id, url }) => (
                <div key={id} className="relative">
                  <button aria-label="Open photo" className="aspect-square w-full overflow-hidden rounded-2xl bg-white shadow-sm hover:shadow-md" onClick={() => pick(id)}>
                    <img src={url} alt="" className="h-full w-full object-cover" />
                  </button>
                  {bin('Delete photo', () => remove(id, true))}
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Categories</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {categories.map((name) => {
              const pages = HOME_PAGES.filter((p) => p.category === name)
              return (
                <button
                  key={name}
                  aria-pressed={category === name}
                  className={`flex items-center gap-3 rounded-2xl p-2 text-left shadow-sm hover:shadow-md ${category === name ? 'bg-neutral-900 text-white' : 'bg-white'}`}
                  onClick={() => {
                    setCategory(category === name ? 'All' : name)
                    if (category !== name) toPages()
                  }}
                >
                  <span className="rounded-xl bg-white p-1">
                    <Art page={pages[0]} className="h-14 w-10" />
                  </span>
                  <span>
                    <span className="block font-medium">{name}</span>
                    <span className="text-sm opacity-60">{pages.length === 1 ? '1 page' : `${pages.length} pages`}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <section ref={all} className="scroll-mt-4 space-y-3">
          {together && (
            <p role="status" className="flex items-center justify-between gap-3 rounded-2xl bg-sky-100 p-3 text-sm font-medium">
              Tap a picture to colour together.
              <button className="h-9 rounded-full bg-white px-4" onClick={() => setTogether(false)}>Cancel</button>
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{category === 'All' ? 'All pages' : category}</h2>
            {category !== 'All' && <button className="h-9 rounded-full bg-white px-4 text-sm" onClick={() => setCategory('All')}>Show all</button>}
          </div>
          <input type="search" aria-label="Search pages" placeholder="Search pages" value={search} onChange={(e) => setSearch(e.target.value)} className="h-11 w-full select-text rounded-xl bg-white px-4" />
          <div className="flex gap-2 overflow-x-auto">
            {LEVELS.map((name) => (
              <button key={name} aria-pressed={level === name} className={`h-9 shrink-0 rounded-full px-4 text-sm ${level === name ? 'bg-neutral-900 text-white' : 'bg-white'}`} onClick={() => setLevel(name)}>
                {name}
              </button>
            ))}
          </div>
          {shown.length ? grid(shown) : <p className="text-neutral-500">No pages match. Try another word or level.</p>}
        </section>

        <footer className="text-center text-sm text-neutral-500">Designed and built by Suraj</footer>
      </div>
    </main>
  )
}
