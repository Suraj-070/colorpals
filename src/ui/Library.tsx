import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { HOME_PAGES, LINE, PAGE_H, PAGE_W, PAGES, pagesVersion, watchPages, type Page } from '../pages/pages'
import { deleteArtwork, deletePhoto, loadPhoto, savedPages, savedPhotos } from '../storage/db'
import { ask, toast } from './feedback'
import { Icon } from './Icons'
import { PhotoSetup } from './PhotoSetup'
import { Avatar } from './Avatar'
import { InstallCard } from './InstallCard'
import { Hero } from './Hero'
import { Logo } from './Logo'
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
        <button className="card lift p-3 text-left" onClick={() => pick(page.id)}>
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

  const action = 'card lift flex items-center gap-4 p-4 text-left'
  const badge = 'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-neutral-900'
  const about = 'block text-sm text-neutral-500'
  const chip = 'h-9 shrink-0 rounded-full px-4 text-sm font-medium'
  return (
    <main className="fixed inset-0 overflow-y-auto bg-neutral-100 pb-10">
      <header className="sticky top-0 z-10 border-b border-neutral-200/70 bg-neutral-100/85 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <h1 aria-label="ColorPals">
            <Logo />
          </h1>
          <div className="flex items-center gap-2">
            <ModeMenu mode={mode} className="h-10 whitespace-nowrap rounded-xl border border-neutral-200 bg-white px-4 text-sm font-semibold" onPick={onMode}>
              {MODES.find((m) => m.id === mode)?.name}<span className="max-sm:hidden"> mode, change</span><span aria-hidden="true" className="sm:hidden"> ▾</span>
            </ModeMenu>
            <button aria-label="Profile" title="Profile" className="rounded-full ring-2 ring-white" onClick={() => onOpen('profile')}>
              <Avatar className="h-10 w-10" />
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-5xl space-y-9 px-4 pt-4">
        <Hero onStart={toPages} />
        <InstallCard />

        {started.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-xl font-bold">Continue painting</h2>
            <div className="flex gap-3 overflow-x-auto pb-1">
              {started.map((page) => (
                <div key={page.id} className="relative w-44 shrink-0">
                  <button className="card lift w-full p-3 text-left" onClick={() => pick(page.id)}>
                    <Art page={page} className="w-full" />
                    <span className="mt-2 block font-medium">{page.title}</span>
                  </button>
                  {bin(`Delete ${page.title} painting`, () => remove(page.id, false))}
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <label className={`${action} cursor-pointer`}>
            <span className={`${badge} bg-[#ffd9a0]`}><Icon name="camera" className="h-6 w-6" /></span>
            <span>
              <span className="block font-semibold">Turn a photo into a page</span>
              <span className={about}>Pick a picture and colour its lines</span>
            </span>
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
            className={action}
            aria-pressed={together}
            onClick={() => {
              setTogether(true)
              toPages()
            }}
          >
            <span className={`${badge} bg-[#c9e4ff]`}><Icon name="people" className="h-6 w-6" /></span>
            <span>
              <span className="block font-semibold">Colour together</span>
              <span className={about}>Choose a picture, then send the code or link</span>
            </span>
          </button>
          <button className={action} onClick={() => onOpen('notebook')}>
            <span className={`${badge} bg-[#c4f0da]`}><Icon name="book" className="h-6 w-6" /></span>
            <span>
              <span className="block font-semibold">Notebook</span>
              <span className={about}>Write, journal and doodle</span>
            </span>
          </button>
          <form
            className="card flex flex-wrap items-center gap-2 p-4 sm:col-span-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (code.length === 6) onJoin(code)
            }}
          >
            <label htmlFor="room-code" className="mr-auto w-full font-semibold sm:w-auto">Got a room code?</label>
            <input
              id="room-code"
              value={code}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder="ABC234"
              className="field min-w-0 flex-1 text-center font-mono text-lg tracking-widest sm:!w-40 sm:flex-none"
              // A pasted invite link works too.
              onChange={(e) => setCode((/room=([\w-]+)/.exec(e.target.value)?.[1] ?? e.target.value).replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6))}
            />
            <button className="btn btn-primary" disabled={code.length !== 6}>Join</button>
          </form>
        </div>

        {photos.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-xl font-bold">My photos</h2>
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
          <h2 className="text-xl font-bold">Categories</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {categories.map((name) => {
              const pages = HOME_PAGES.filter((p) => p.category === name)
              return (
                <button
                  key={name}
                  aria-pressed={category === name}
                  className={`card lift flex items-center gap-3 p-2 text-left ${category === name ? '!bg-neutral-900 text-white' : ''}`}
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
            <p role="status" className="flex items-center justify-between gap-3 rounded-2xl bg-accent-soft p-3 text-sm font-medium">
              Tap a picture to colour together.
              <button className="h-9 rounded-full bg-white px-4" onClick={() => setTogether(false)}>Cancel</button>
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold">{category === 'All' ? 'All pages' : category}</h2>
            {category !== 'All' && <button className="h-9 rounded-full bg-white px-4 text-sm" onClick={() => setCategory('All')}>Show all</button>}
          </div>
          <input type="search" aria-label="Search pages" placeholder="Search pages" value={search} onChange={(e) => setSearch(e.target.value)} className="field" />
          <div className="flex gap-2 overflow-x-auto p-0.5">
            {LEVELS.map((name) => (
              <button key={name} aria-pressed={level === name} className={`${chip} ${level === name ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-700 ring-1 ring-neutral-200'}`} onClick={() => setLevel(name)}>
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
